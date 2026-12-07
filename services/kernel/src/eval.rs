//! 预警表现层的确定性评估（`eval.prediction` / `eval.paired_ci`）。
//!
//! 设计约束：
//! - **零 LLM、同输入同输出**：所有指标由本模块纯函数计算；
//! - **walk-forward**：评估日 i 只用 `cfsi[..=i]` 做分位标定，标签取
//!   `cfsi[i+1..=i+h]` 的未来观测，不偷看未来；
//! - **缺失即缺失**：正样本为 0、样本量不足等情形返回 `null` 并在 `note` 说明，
//!   绝不伪造 0 或 100% 命中。

use crate::error::{KernelError, Result};
use crate::horizons;
use crate::numeric::{quantile, r_n};
use crate::pit::SeriesCatalog;
use crate::workspace::Workspace;
use crate::{cfsi, signal};
use chrono::{Datelike, NaiveDate};
use serde_json::{json, Map, Value};

/// 默认评估日数量（最近 N 个交易日）。
const DEFAULT_EVAL_DAYS: usize = 120;
/// 默认 bootstrap 重抽样次数。
const DEFAULT_BOOTSTRAP: usize = 1000;
/// 预警阈值：概率高于该值视为「发出预警」，仅用于事件级提前期。
const ALERT_THRESHOLD: f64 = 0.5;
/// ECE 分箱数。
const ECE_BINS: usize = 10;

fn opt(v: Option<f64>) -> Value {
    v.and_then(|x| r_n(x, 6)).map(Value::from).unwrap_or(Value::Null)
}

fn parse_horizons(params: &Value) -> Result<Vec<usize>> {
    let Some(arr) = params.get("horizons") else {
        return Ok(horizons::HORIZONS.to_vec());
    };
    let list = arr
        .as_array()
        .ok_or_else(|| KernelError::invalid_params("horizons 必须是数组"))?;
    let mut out = Vec::new();
    for item in list {
        let h = item
            .as_u64()
            .ok_or_else(|| KernelError::invalid_params("horizons 元素必须是正整数"))?
            as usize;
        if !horizons::HORIZONS.contains(&h) {
            return Err(KernelError::invalid_params(format!(
                "不支持的期限 {h}；仅支持 {:?}",
                horizons::HORIZONS
            )));
        }
        out.push(h);
    }
    if out.is_empty() {
        return Err(KernelError::invalid_params("horizons 不能为空"));
    }
    out.sort_unstable();
    out.dedup();
    Ok(out)
}

fn day_of(raw: &str) -> Option<NaiveDate> {
    let s = &raw[..10.min(raw.len())];
    NaiveDate::parse_from_str(s, "%Y-%m-%d").ok()
}

/// 平均精度（AP，等价于 PR-AUC 的阶梯估计）。
fn pr_auc(probs: &[f64], labels: &[bool]) -> Option<f64> {
    let positives = labels.iter().filter(|&&y| y).count();
    if positives == 0 || positives == labels.len() {
        return None;
    }
    let mut order: Vec<usize> = (0..probs.len()).collect();
    order.sort_by(|&a, &b| {
        probs[b]
            .partial_cmp(&probs[a])
            .unwrap_or(std::cmp::Ordering::Equal)
            .then(a.cmp(&b))
    });
    let mut tp = 0usize;
    let mut ap = 0.0f64;
    for (rank, &idx) in order.iter().enumerate() {
        if labels[idx] {
            tp += 1;
            ap += tp as f64 / (rank + 1) as f64;
        }
    }
    Some(ap / positives as f64)
}

/// 前 10% 召回率。
fn top10_recall(probs: &[f64], labels: &[bool]) -> Option<f64> {
    let positives = labels.iter().filter(|&&y| y).count();
    if positives == 0 {
        return None;
    }
    let k = ((probs.len() as f64) * 0.1).ceil().max(1.0) as usize;
    let k = k.min(probs.len());
    let mut order: Vec<usize> = (0..probs.len()).collect();
    order.sort_by(|&a, &b| {
        probs[b]
            .partial_cmp(&probs[a])
            .unwrap_or(std::cmp::Ordering::Equal)
            .then(a.cmp(&b))
    });
    let hit = order.iter().take(k).filter(|&&i| labels[i]).count();
    Some(hit as f64 / positives as f64)
}

fn brier(probs: &[f64], labels: &[bool]) -> Option<f64> {
    if probs.is_empty() {
        return None;
    }
    let s: f64 = probs
        .iter()
        .zip(labels)
        .map(|(&p, &y)| (p - if y { 1.0 } else { 0.0 }).powi(2))
        .sum();
    Some(s / probs.len() as f64)
}

/// 期望校准误差（10 个等宽概率箱）。
fn ece(probs: &[f64], labels: &[bool]) -> Option<f64> {
    if probs.is_empty() {
        return None;
    }
    let mut count = [0usize; ECE_BINS];
    let mut sum_p = [0.0f64; ECE_BINS];
    let mut sum_y = [0.0f64; ECE_BINS];
    for (&p, &y) in probs.iter().zip(labels) {
        let b = ((p * ECE_BINS as f64).floor() as usize).min(ECE_BINS - 1);
        count[b] += 1;
        sum_p[b] += p;
        sum_y[b] += if y { 1.0 } else { 0.0 };
    }
    let n = probs.len() as f64;
    let mut total = 0.0;
    for b in 0..ECE_BINS {
        if count[b] == 0 {
            continue;
        }
        let conf = sum_p[b] / count[b] as f64;
        let acc = sum_y[b] / count[b] as f64;
        total += (count[b] as f64 / n) * (acc - conf).abs();
    }
    Some(total)
}

/// 事件级提前期：对每段连续正样本，找窗口内最近一次 `p >= 0.5` 的预警日，
/// 返回两者相差的自然日数；没有预警的事件不计入。
fn lead_time(probs: &[f64], labels: &[bool], days: &[i64], horizon: usize) -> Option<f64> {
    let mut leads = Vec::new();
    let mut i = 0usize;
    while i < labels.len() {
        if !labels[i] {
            i += 1;
            continue;
        }
        let start = i;
        while i < labels.len() && labels[i] {
            i += 1;
        }
        let from = start.saturating_sub(horizon);
        if let Some(j) = (from..start).rev().find(|&j| probs[j] >= ALERT_THRESHOLD) {
            leads.push((days[start] - days[j]).abs() as f64);
        }
    }
    if leads.is_empty() {
        None
    } else {
        Some(leads.iter().sum::<f64>() / leads.len() as f64)
    }
}

fn metric_block(
    horizon: usize,
    probs: &[f64],
    labels: &[bool],
    days: &[i64],
) -> Value {
    let n = probs.len();
    let positives = labels.iter().filter(|&&y| y).count();
    let note = if n == 0 {
        Some("没有可用评估日".to_string())
    } else if positives == 0 {
        Some(format!("窗口内正样本为 0，PR-AUC/召回不可计算（n={n}）"))
    } else if positives == n {
        Some(format!("窗口内全部为正样本，PR-AUC 不可计算（n={n}）"))
    } else if n < 30 {
        Some(format!("样本量 n={n} < 30，指标区间不稳定，仅供方向参考"))
    } else {
        None
    };
    json!({
        "horizon": horizon,
        "n": n,
        "positives": positives,
        "prevalence": if n > 0 { opt(Some(positives as f64 / n as f64)) } else { Value::Null },
        "pr_auc": opt(pr_auc(probs, labels)),
        "top10_recall": opt(top10_recall(probs, labels)),
        "brier": opt(brier(probs, labels)),
        "ece": opt(ece(probs, labels)),
        "lead_time_days": opt(lead_time(probs, labels, days, horizon)),
        "note": note,
    })
}

/// `eval.prediction` 入口。
pub fn prediction(ws: &Workspace, catalog: &SeriesCatalog, params: &Value) -> Result<Value> {
    let horizon_list = parse_horizons(params)?;

    // 纯输入模式：直接给概率与标签，便于契约样例与单元测试复现。
    if let Some(probs_obj) = params.get("probabilities") {
        return pure_prediction(params, probs_obj, &horizon_list);
    }

    // 历史模式：从工作区 walk-forward 构造概率与标签。
    let as_of = params
        .get("as_of")
        .and_then(|v| v.as_str())
        .ok_or_else(|| {
            KernelError::invalid_params("缺省 probabilities 时必须提供 as_of").with_detail(json!({
                "reason": "历史模式需要 as_of 以确定可用观测上限",
                "field": "as_of",
            }))
        })?;

    let series = cfsi::series(ws, as_of, catalog)?;
    let n_rows = series.calendar.len();
    let max_h = *horizon_list.iter().max().unwrap_or(&20);
    if n_rows <= max_h {
        return Err(KernelError::data_missing(
            "CFSI 历史行数不足一个预测期限，无法构造评估样本",
        )
        .with_detail(json!({"reason": "历史不足", "rows": n_rows, "max_horizon": max_h})));
    }

    // 评估日集合：请求显式给出则按前缀匹配；否则取最近 N 个可判定的交易日。
    let requested: Option<Vec<String>> = params
        .get("eval_dates")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(|s| s[..10.min(s.len())].to_string()))
                .collect()
        });
    let upper = n_rows - max_h; // 需要完整未来窗口
    let mut indices: Vec<usize> = Vec::new();
    let mut skipped = 0usize;
    match requested {
        Some(dates) => {
            for d in dates {
                match series
                    .calendar
                    .iter()
                    .position(|c| c[..10.min(c.len())] == d)
                {
                    Some(i) if i < upper => indices.push(i),
                    _ => skipped += 1,
                }
            }
        }
        None => {
            let max_days = params
                .get("max_eval_days")
                .and_then(|v| v.as_u64())
                .map(|v| v as usize)
                .unwrap_or(DEFAULT_EVAL_DAYS)
                .max(1);
            let start = upper.saturating_sub(max_days);
            indices.extend(start..upper);
        }
    }
    indices.sort_unstable();
    indices.dedup();

    // 每个期限收集 (prob, label, day_ordinal)。
    let mut per_h: Vec<(Vec<f64>, Vec<bool>, Vec<i64>)> = horizon_list
        .iter()
        .map(|_| (Vec::new(), Vec::new(), Vec::new()))
        .collect();
    let mut used_dates: Vec<String> = Vec::new();
    let mut fallback_by_h = vec![0usize; horizon_list.len()];

    for &i in &indices {
        let Some(now) = series.cfsi[i] else {
            skipped += 1;
            continue;
        };
        // walk-forward：只用当天及以前的历史标定。
        let probs = horizons::compute_from_slice(now, &series.cfsi[..=i], series.tau);
        let day = day_of(&series.calendar[i]).map(|d| d.num_days_from_ce() as i64);
        let Some(day) = day else {
            skipped += 1;
            continue;
        };
        let mut row_ok = true;
        for (hi, &h) in horizon_list.iter().enumerate() {
            let prob = probs
                .iter()
                .find(|p| p.horizon == h)
                .and_then(|p| p.probability);
            let Some(prob) = prob else {
                row_ok = false;
                continue;
            };
            // 标签：未来 h 个交易日内是否曾达到 tau（真实未来，仅用于评估）。
            let end = (i + h).min(n_rows - 1);
            let positive = (i + 1..=end)
                .filter_map(|j| series.cfsi[j])
                .any(|v| v >= series.tau);
            per_h[hi].0.push(prob);
            per_h[hi].1.push(positive);
            per_h[hi].2.push(day);
            if probs
                .iter()
                .find(|p| p.horizon == h)
                .map(|p| p.fallback_used)
                .unwrap_or(false)
            {
                fallback_by_h[hi] += 1;
            }
        }
        if row_ok {
            used_dates.push(series.calendar[i][..10.min(series.calendar[i].len())].to_string());
        }
    }

    let mut horizons_json = Map::new();
    let mut notes: Vec<String> = Vec::new();
    for (hi, &h) in horizon_list.iter().enumerate() {
        let (probs, labels, days) = &per_h[hi];
        let mut block = metric_block(h, probs, labels, days);
        if fallback_by_h[hi] > 0 {
            notes.push(format!(
                "期限 {h}: {}/{} 个评估日使用全局先验/内置先验（本地历史不足）",
                fallback_by_h[hi],
                probs.len()
            ));
            if let Value::Object(map) = &mut block {
                map.insert(
                    "fallback_days".to_string(),
                    json!(fallback_by_h[hi]),
                );
            }
        }
        horizons_json.insert(h.to_string(), block);
    }

    Ok(json!({
        "method": "walk_forward",
        "model_version": signal::MODEL_VERSION,
        "label_rule": "cfsi >= tau within horizon",
        "label_threshold": r_n(series.tau, 6),
        "as_of": as_of,
        "eval_dates": used_dates,
        "n_used": used_dates.len(),
        "n_skipped": skipped,
        "horizons": horizons_json,
        "limitations": notes,
    }))
}

fn pure_prediction(params: &Value, probs_obj: &Value, horizon_list: &[usize]) -> Result<Value> {
    let eval_dates: Vec<String> = params
        .get("eval_dates")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(|s| s[..10.min(s.len())].to_string()))
                .collect()
        })
        .ok_or_else(|| KernelError::invalid_params("缺乏 eval_dates，无法对齐概率与标签"))?;
    let labels_obj = params
        .get("labels")
        .ok_or_else(|| KernelError::invalid_params("缺乏 labels"))?;
    let days: Vec<i64> = eval_dates
        .iter()
        .enumerate()
        .map(|(i, d)| {
            day_of(d)
                .map(|x| x.num_days_from_ce() as i64)
                .unwrap_or(i as i64)
        })
        .collect();

    let mut horizons_json = Map::new();
    for &h in horizon_list {
        let key = h.to_string();
        let probs: Vec<f64> = probs_obj
            .get(&key)
            .and_then(|v| v.as_array())
            .ok_or_else(|| KernelError::invalid_params(format!("probabilities 缺少期限 {h}")))?
            .iter()
            .filter_map(|v| v.as_f64())
            .collect();
        let labels: Vec<bool> = labels_obj
            .get(&key)
            .and_then(|v| v.as_array())
            .ok_or_else(|| KernelError::invalid_params(format!("labels 缺少期限 {h}")))?
            .iter()
            .map(|v| v.as_bool().or_else(|| v.as_i64().map(|x| x != 0)).unwrap_or(false))
            .collect();
        if probs.len() != labels.len() || probs.len() != eval_dates.len() {
            return Err(KernelError::invalid_params(format!(
                "期限 {h} 的概率/标签/评估日长度不一致：{}/{}/{}",
                probs.len(),
                labels.len(),
                eval_dates.len()
            )));
        }
        horizons_json.insert(
            key,
            metric_block(h, &probs, &labels, &days[..probs.len().min(days.len())]),
        );
    }

    Ok(json!({
        "method": "explicit_input",
        "model_version": "explicit",
        "label_rule": "caller_provided",
        "label_threshold": Value::Null,
        "as_of": params.get("as_of").cloned().unwrap_or(Value::Null),
        "eval_dates": eval_dates,
        "n_used": eval_dates.len(),
        "n_skipped": 0,
        "horizons": horizons_json,
        "limitations": [],
    }))
}

struct Rng(u64);

impl Rng {
    fn next_u64(&mut self) -> u64 {
        // xorshift64*：确定性、无外部依赖。
        let mut x = self.0;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.0 = x;
        x.wrapping_mul(0x2545F4914F6CDD1D)
    }
}

/// `eval.paired_ci`：配对样本均值差的 bootstrap 95% 区间。
pub fn paired_ci(params: &Value) -> Result<Value> {
    let a: Vec<f64> = parse_num_array(params, "a")?;
    let b: Vec<f64> = parse_num_array(params, "b")?;
    let n = a.len().min(b.len());
    if n == 0 {
        return Err(KernelError::invalid_params("配对样本为空"));
    }
    let n_bootstrap = params
        .get("n_bootstrap")
        .and_then(|v| v.as_u64())
        .map(|v| v as usize)
        .unwrap_or(DEFAULT_BOOTSTRAP)
        .clamp(100, 20_000);
    let seed = params
        .get("seed")
        .and_then(|v| v.as_u64())
        .unwrap_or(42);

    let diffs: Vec<f64> = (0..n).map(|i| a[i] - b[i]).collect();
    let estimate = diffs.iter().sum::<f64>() / n as f64;

    let (ci_low, ci_high) = if n < 2 {
        (None, None)
    } else {
        let mut rng = Rng(seed.max(1));
        let mut means = Vec::with_capacity(n_bootstrap);
        for _ in 0..n_bootstrap {
            let mut sum = 0.0;
            for _ in 0..n {
                let idx = (rng.next_u64() % n as u64) as usize;
                sum += diffs[idx];
            }
            means.push(sum / n as f64);
        }
        means.sort_by(|x, y| x.partial_cmp(y).unwrap_or(std::cmp::Ordering::Equal));
        let lo = quantile(&means, 0.025);
        let hi = quantile(&means, 0.975);
        (Some(lo), Some(hi))
    };

    let significant = match (ci_low, ci_high) {
        (Some(lo), Some(hi)) => Some(lo > 0.0 || hi < 0.0),
        _ => None,
    };
    let note = if n < 2 {
        Some("配对样本量 < 2，无法估计区间")
    } else if significant == Some(false) {
        Some("95% 区间跨零，未观察到显著差异")
    } else {
        None
    };

    Ok(json!({
        "statistic": "mean_diff",
        "estimate": opt(Some(estimate)),
        "ci_low": opt(ci_low),
        "ci_high": opt(ci_high),
        "n": n,
        "n_bootstrap": n_bootstrap,
        "seed": seed,
        "significant": significant,
        "note": note,
    }))
}

fn parse_num_array(params: &Value, key: &str) -> Result<Vec<f64>> {
    params
        .get(key)
        .and_then(|v| v.as_array())
        .ok_or_else(|| KernelError::invalid_params(format!("缺少数组 {key}")))?
        .iter()
        .map(|v| {
            v.as_f64()
                .ok_or_else(|| KernelError::invalid_params(format!("{key} 含非数值元素")))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pr_auc_is_one_for_perfect_ranking() {
        let probs = vec![0.9, 0.8, 0.2, 0.1];
        let labels = vec![true, true, false, false];
        assert!((pr_auc(&probs, &labels).unwrap() - 1.0).abs() < 1e-9);
    }

    #[test]
    fn pr_auc_is_null_without_positive_or_negative() {
        assert!(pr_auc(&[0.1, 0.2], &[false, false]).is_none());
        assert!(pr_auc(&[0.1, 0.2], &[true, true]).is_none());
    }

    #[test]
    fn brier_and_ece_zero_for_perfect_calibration() {
        let probs = vec![0.0, 1.0, 0.0, 1.0];
        let labels = vec![false, true, false, true];
        assert_eq!(brier(&probs, &labels).unwrap(), 0.0);
        assert_eq!(ece(&probs, &labels).unwrap(), 0.0);
    }

    #[test]
    fn top10_recall_respects_positive_count() {
        let probs = vec![0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1, 0.05];
        let labels = vec![true, false, false, false, false, false, false, false, false, true];
        // 前 10% = 1 个位置，命中 1/2。
        assert!((top10_recall(&probs, &labels).unwrap() - 0.5).abs() < 1e-9);
    }

    #[test]
    fn lead_time_averages_alert_to_episode_start() {
        // 第 2 天预警，第 3 天事件开始 → 提前 1 天。
        let probs = vec![0.1, 0.9, 0.9, 0.9, 0.1];
        let labels = vec![false, false, true, true, false];
        let days = vec![0, 1, 2, 3, 4];
        assert!((lead_time(&probs, &labels, &days, 5).unwrap() - 1.0).abs() < 1e-9);
    }

    #[test]
    fn paired_ci_is_deterministic_and_detects_positive_shift() {
        let a: Vec<f64> = (0..40).map(|i| 1.0 + (i as f64) * 0.01).collect();
        let b: Vec<f64> = (0..40).map(|i| (i as f64) * 0.01).collect();
        let out = paired_ci(&json!({"a": a, "b": b, "seed": 7})).unwrap();
        assert_eq!(out["estimate"], json!(1.0));
        assert_eq!(out["significant"], json!(true));
        let again = paired_ci(&json!({"a": a, "b": b, "seed": 7})).unwrap();
        assert_eq!(out, again, "同输入同输出");
    }

    #[test]
    fn paired_ci_crossing_zero_is_not_significant() {
        let a = vec![0.1, -0.1, 0.05, -0.05, 0.0];
        let b = vec![0.0, 0.0, 0.0, 0.0, 0.0];
        let out = paired_ci(&json!({"a": a, "b": b, "seed": 3})).unwrap();
        assert_eq!(out["significant"], json!(false));
        assert!(out["note"].as_str().unwrap().contains("未观察到显著差异"));
    }

    #[test]
    fn pure_prediction_rejects_misaligned_inputs() {
        let err = pure_prediction(
            &json!({
                "eval_dates": ["2024-01-01", "2024-01-02"],
                "labels": {"5": [0, 1]}
            }),
            &json!({"5": [0.2]}),
            &[5],
        )
        .unwrap_err();
        assert!(format!("{err}").contains("长度不一致") || format!("{err:?}").contains("长度不一致"));
    }
}

pub fn wilson_ci(params: &Value) -> Result<Value> {
    let k = params
        .get("k")
        .and_then(|v| v.as_u64())
        .ok_or_else(|| KernelError::invalid_params("k required"))? as f64;
    let n = params
        .get("n")
        .and_then(|v| v.as_u64())
        .ok_or_else(|| KernelError::invalid_params("n required"))? as f64;
    let z = params.get("z").and_then(|v| v.as_f64()).unwrap_or(1.96);
    if n <= 0.0 {
        return Ok(json!({ "estimate": 0.0, "ci_low": 0.0, "ci_high": 0.0, "n": 0, "k": 0 }));
    }
    let p = k / n;
    let z2 = z * z;
    let denom = 1.0 + z2 / n;
    let center = (p + z2 / (2.0 * n)) / denom;
    let half = (z / denom) * ((p * (1.0 - p) / n + z2 / (4.0 * n * n)).max(0.0)).sqrt();
    Ok(json!({
        "estimate": p,
        "ci_low": (center - half).max(0.0),
        "ci_high": (center + half).min(1.0),
        "n": n as u64,
        "k": k as u64,
    }))
}

pub fn mean_ci(params: &Value) -> Result<Value> {
    let arr = params
        .get("values")
        .and_then(|v| v.as_array())
        .ok_or_else(|| KernelError::invalid_params("values array required"))?;
    let vals: Vec<f64> = arr.iter().filter_map(|v| v.as_f64()).filter(|v| v.is_finite()).collect();
    let n = vals.len();
    if n == 0 {
        return Ok(json!({ "estimate": 0.0, "ci_low": 0.0, "ci_high": 0.0, "n": 0 }));
    }
    let nf = n as f64;
    let mean = vals.iter().sum::<f64>() / nf;
    if n == 1 {
        return Ok(json!({ "estimate": mean, "ci_low": mean, "ci_high": mean, "n": 1 }));
    }
    let z = params.get("z").and_then(|v| v.as_f64()).unwrap_or(1.96);
    let var = vals.iter().map(|v| (v - mean).powi(2)).sum::<f64>() / (nf - 1.0);
    let se = (var / nf).sqrt();
    Ok(json!({
        "estimate": mean,
        "ci_low": mean - z * se,
        "ci_high": mean + z * se,
        "n": n,
    }))
}
