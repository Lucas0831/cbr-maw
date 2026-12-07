//! Kernel RPC 记忆、工具与评估处理方法。

use crate::error::{KernelError, Result};
use crate::{canon, cfsi, features, kb, memory, pit, reflection, signal, tools, workspace::Workspace, Kernel};
use serde_json::{json, Value};

impl Kernel {
    fn memory(&mut self) -> Result<&memory::Memory> {
        self.memory.as_ref().ok_or_else(|| {
            KernelError::not_initialized("记忆库未打开：请先调用 initialize 并传入 workspace")
        })
    }

    pub(crate) fn memory_upsert(&mut self, params: &Value) -> Result<Value> {
        let rows_json = params
            .get("rows")
            .and_then(|v| v.as_array())
            .cloned()
            .ok_or_else(|| KernelError::invalid_params("缺少 rows"))?;
        let mut rows = Vec::with_capacity(rows_json.len());
        for item in rows_json.iter() {
            let get = |k: &str| {
                item.get(k)
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string()
            };
            let vector = item.get("vector").and_then(|v| v.as_array()).map(|arr| {
                arr.iter()
                    .filter_map(|x| x.as_f64().map(|f| f as f32))
                    .collect::<Vec<f32>>()
            });
            rows.push(memory::MemoryRow {
                id: get("id"),
                store: get("store"),
                as_of: get("as_of"),
                available_at: get("available_at"),
                subject: get("subject"),
                kind: get("kind"),
                text: get("text"),
                vector,
                payload: item.get("payload").cloned().unwrap_or(json!({})),
            });
        }
        let written = self.memory()?.upsert(&mut rows)?;
        let embedding_ready = self.memory()?.embedding_ready();
        // HLR 结算：写 LLR 时顺带回填「已走完 horizon 天」的已完成 horizon 的记录。
        // 结算失败不影响写入结果，但要如实返回，不能假装结算成功。
        let settled = self
            .settle_hlr()
            .unwrap_or_else(|err| json!({"settled": 0, "error": err.message}));
        Ok(json!({
            "written": written,
            "embedding_ready": embedding_ready,
            "hlr": settled,
        }))
    }

    /// 结算 HLR：把已成熟（事后窗口走完）的 LLR 记录复盘成 HLR。
    ///
    /// 判定口径与 `reflection::deep` 一致：事后窗口内 CFSI 峰值 ≥ 当日 τ 视为
    /// 「确实进入压力」。`available_at` 记为**结果可得日**（窗口末日），
    /// 保证 HLR 记录在历史时点回放时不会被提前读到。
    fn settle_hlr(&mut self) -> Result<Value> {
        const HORIZON: usize = 20;
        let today = chrono::Utc::now().format("%Y-%m-%d").to_string();
        // 先取记忆（可变借用），再取工作区（不可变借用），避免同一时刻两次借用 self。
        let pending = self.memory()?.list("llr", &today, 500)?;
        let ws = self.workspace()?;
        let calendar = reflection::trading_calendar(ws, &today)?;
        let mut settled = 0usize;
        let mut rows = Vec::new();
        for hit in pending {
            if hit.kind == "hlr_settled" {
                continue;
            }
            let Some(pos) = calendar.iter().position(|d| d == &hit.as_of) else {
                continue;
            };
            if pos + HORIZON >= calendar.len() {
                continue; // 标签未成熟
            }
            let window = &calendar[pos + 1..=pos + HORIZON];
            let Some(tau) = reflection::tau_on(ws, &hit.as_of)? else {
                continue; // τ 缺失：不猜
            };
            let Some(peak) = reflection::peak_between(ws, window)? else {
                continue;
            };
            let stressed = peak >= tau;
            let outcome_day = window.last().cloned().unwrap_or_else(|| hit.as_of.clone());
            let level = hit
                .payload
                .get("level")
                .and_then(|v| v.as_str())
                .unwrap_or("unknown");
            let alarmed = level == "high" || level == "critical";
            rows.push(memory::MemoryRow {
                id: format!("hlr:{}", hit.id),
                store: "hlr".to_string(),
                as_of: hit.as_of.clone(),
                available_at: format!("{outcome_day}T15:00:00Z"),
                subject: hit.subject.clone(),
                kind: "hlr_settled".to_string(),
                text: format!(
                    "在 {} 判定 {}（{}）；事后 {HORIZON} 个交易日 CFSI 峰值 {:.4}，τ {:.4}，{}。",
                    hit.as_of,
                    level,
                    if alarmed { "预警" } else { "未预警" },
                    peak,
                    tau,
                    if stressed {
                        "确实进入压力"
                    } else {
                        "未进入压力"
                    }
                ),
                vector: None,
                payload: json!({
                    "source_llr": hit.id,
                    "level": level,
                    "alarmed": alarmed,
                    "peak_after": peak,
                    "tau": tau,
                    "actually_stressed": stressed,
                    "outcome": match (alarmed, stressed) {
                        (true, true) => "hit",
                        (true, false) => "false_alarm",
                        (false, true) => "missed",
                        (false, false) => "true_negative",
                    },
                }),
            });
            settled += 1;
        }
        if !rows.is_empty() {
            self.memory()?.upsert(&mut rows)?;
        }
        Ok(json!({"settled": settled, "horizon": HORIZON}))
    }

    pub(crate) fn memory_search(&mut self, params: &Value) -> Result<Value> {
        let as_of = crate::require_str(params, "as_of")?;
        let text = crate::require_str(params, "query")?;
        let store = params.get("store").and_then(|v| v.as_str());
        let subject = params.get("subject").and_then(|v| v.as_str());
        let kind = params.get("kind").and_then(|v| v.as_str());
        let top_k = params
            .get("top_k")
            .and_then(|v| v.as_i64())
            .unwrap_or(5)
            .clamp(1, 50) as usize;
        let mmr_lambda = params
            .get("mmr_lambda")
            .and_then(|v| v.as_f64())
            .unwrap_or(0.7) as f32;
        let req = memory::SearchRequest {
            store,
            as_of,
            text,
            subject,
            kind,
            top_k,
            mmr_lambda,
        };
        let (hits, mode) = self.memory()?.search(&req)?;
        Ok(json!({
            "mode": mode,
            "embedding_ready": self.memory()?.embedding_ready(),
            "hits": hits.into_iter().map(|hit| json!({
                "id": hit.id,
                "store": hit.store,
                "as_of": hit.as_of,
                "available_at": hit.available_at,
                "subject": hit.subject,
                "kind": hit.kind,
                "text": hit.text,
                "payload": hit.payload,
                "score": hit.score,
            })).collect::<Vec<_>>()
        }))
    }

    pub(crate) fn memory_stats(&mut self) -> Result<Value> {
        let mut stats = self.memory()?.stats()?;
        if let Some(err) = &self.embedding_error {
            if let Some(obj) = stats.as_object_mut() {
                obj.insert("embedding_error".into(), json!(err));
            }
        }
        Ok(stats)
    }

    pub(crate) fn features_build(&mut self, params: &Value) -> Result<Value> {
        let as_of = crate::require_str(params, "as_of")?;
        let series_ids: Vec<String> = params
            .get("series_ids")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|s| s.as_str().map(str::to_string))
                    .collect()
            })
            .unwrap_or_default();
        let catalog = self.catalog.clone();
        features::build(self.workspace()?, &catalog, &series_ids, as_of)
    }

    pub(crate) fn cfsi_compute(&mut self, params: &Value) -> Result<Value> {
        let as_of = crate::require_str(params, "as_of")?;
        let catalog = self.catalog.clone();
        let result = cfsi::compute(self.workspace()?, as_of, &catalog)?;
        features::persist_cfsi(self.workspace()?, as_of, &result)?;
        Ok(result)
    }

    pub(crate) fn signal_compute(&mut self, params: &Value) -> Result<Value> {
        let as_of = crate::require_str(params, "as_of")?;
        let catalog = self.catalog.clone();
        signal::compute(self.workspace()?, &catalog, as_of)
    }

    pub(crate) fn reflection_shallow(&mut self, params: &Value) -> Result<Value> {
        let as_of = crate::require_str(params, "as_of")?;
        let top_k = params.get("top_k").and_then(|v| v.as_u64()).unwrap_or(5) as usize;
        let horizon = params.get("horizon").and_then(|v| v.as_u64()).unwrap_or(20) as usize;
        reflection::shallow(self.workspace()?, as_of, top_k, horizon)
    }

    pub(crate) fn reflection_deep(&mut self, params: &Value) -> Result<Value> {
        let as_of = crate::require_str(params, "as_of")?;
        let lookback = params
            .get("lookback_days")
            .and_then(|v| v.as_u64())
            .unwrap_or(120) as usize;
        let horizon = params.get("horizon").and_then(|v| v.as_u64()).unwrap_or(20) as usize;
        reflection::deep(self.workspace()?, as_of, lookback, horizon)
    }

    pub(crate) fn tools_invoke(&mut self, params: &Value) -> Result<Value> {
        let tool = crate::require_str(params, "tool")?;
        let tool_params = params
            .get("params")
            .and_then(|v| v.as_object())
            .cloned()
            .unwrap_or_default();
        // as_of 必须显式传入：缺省时用当前时间会让历史回放/论文模式读到未来数据。
        let as_of = tool_params
            .get("as_of")
            .and_then(|v| v.as_str())
            .map(str::to_string)
            .or_else(|| {
                params
                    .get("as_of")
                    .and_then(|v| v.as_str())
                    .map(str::to_string)
            })
            .ok_or_else(|| {
                KernelError::invalid_params(
                    "tools.invoke 缺少 as_of：PIT 时点必须由调用方显式传入（params.as_of 或顶层 as_of）",
                )
            })?;

        let catalog = self.catalog.clone();
        let ws = self.workspace()?;
        let source = WorkspaceSource {
            ws,
            catalog: &catalog,
        };
        let result = tools::invoke(tool, &as_of, &tool_params, &source)?;
        Ok(json!({"evidence": result.evidence}))
    }

    pub fn shutdown_requested(&self) -> bool {
        self.shutdown_requested
    }
}

/// 把工作区包装成工具的数据源（PIT 过滤在 `Workspace::history` 内强制）。
struct WorkspaceSource<'a> {
    ws: &'a Workspace,
    catalog: &'a pit::SeriesCatalog,
}

impl tools::source::DataSource for WorkspaceSource<'_> {
    fn history(
        &self,
        series_id: &str,
        as_of: &str,
        lookback: Option<usize>,
    ) -> Vec<tools::source::ObsRow> {
        let end = pit::as_of_end_of_day(as_of);
        self.ws
            .history(series_id, &end, lookback)
            .unwrap_or_default()
    }

    fn risk_signal(&self, as_of: &str) -> Option<Value> {
        // 只读已入库的信号；不在此处临时计算（避免工具静默改库）
        let mut stmt = self
            .ws
            .conn
            .prepare(
                "SELECT as_of, signal_id, value, level, dims, missing_dims, limitations, model_version, label_version, evidence_id, horizons \
                 FROM signals WHERE as_of <= CAST(? AS DATE) ORDER BY as_of DESC LIMIT 1",
            )
            .ok()?;
        let mut rows = stmt
            .query(duckdb::params![&as_of[..10.min(as_of.len())]])
            .ok()?;
        let row = rows.next().ok()??;
        let day: chrono::NaiveDate = row.get(0).ok()?;
        let value: f64 = row.get(2).ok()?;
        // 分期限条件概率：优先读已持久化的 horizons（v4 起）。
        // 老库无该列/为空时如实返回 null，绝不复制单一 value 冒充三个期限。
        let horizons: Value = row
            .get::<usize, Option<String>>(10)
            .ok()
            .flatten()
            .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
            .unwrap_or_else(|| json!({"5": Value::Null, "10": Value::Null, "20": Value::Null}));
        Some(json!({
            "as_of": day.format("%Y-%m-%d").to_string(),
            "signal_id": row.get::<usize, String>(1).ok(),
            "model_version": row.get::<usize, String>(7).ok(),
            "horizons": horizons,
            "percentile": value,
            "level": row.get::<usize, String>(3).ok(),
            "drivers": [],
            "modality_contrib": {"numeric": 1.0, "text": 0.0},
            "label_version": row.get::<usize, String>(8).ok(),
            "evidence_id": row.get::<usize, String>(9).ok(),
        }))
    }

    fn cfsi_series(&self, as_of: &str) -> Option<cfsi::CfsiSeries> {
        cfsi::series(self.ws, as_of, self.catalog).ok()
    }

    fn daily_calendar(&self, as_of: &str) -> Option<Vec<String>> {
        cfsi::daily_calendar(self.ws, as_of, self.catalog).ok()
    }

    fn kb_search(
        &self,
        query: &str,
        as_of: &str,
        top_k: usize,
        tags: Option<&[String]>,
    ) -> Option<Vec<Value>> {
        let filters = tags.map(|tags| json!({"tags": tags}));
        kb::search(self.ws, query, as_of, top_k, filters.as_ref()).ok()
    }
}

/// `kernel.hash`：三种哈希种类。

pub(crate) fn kernel_hash(params: &Value) -> Result<Value> {
    let payload = params
        .get("payload")
        .ok_or_else(|| KernelError::invalid_params("缺少 payload"))?;
    let kind = crate::require_str(params, "kind")?;
    let hash = match kind {
        "inputs_hash" => {
            let tool = payload.get("tool").and_then(|v| v.as_str()).unwrap_or("");
            let version = payload
                .get("version")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let as_of = payload.get("as_of").and_then(|v| v.as_str()).unwrap_or("");
            let params = payload.get("params").cloned().unwrap_or(json!({}));
            canon::compute_inputs_hash(tool, version, as_of, &params)
        }
        "evidence_id" => {
            let tool = payload.get("tool").and_then(|v| v.as_str()).unwrap_or("");
            let version = payload
                .get("version")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let inputs_hash = payload
                .get("inputs_hash")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            canon::compute_evidence_id(tool, version, inputs_hash)
        }
        "evidence_hash" => canon::compute_evidence_hash(payload),
        other => {
            return Err(
                KernelError::invalid_params("参数不合法").with_detail(json!({
                    "reason": "kind 必须是 inputs_hash / evidence_id / evidence_hash",
                    "field": "kind",
                    "received": other,
                })),
            )
        }
    };
    Ok(json!({"hash": hash}))
}

