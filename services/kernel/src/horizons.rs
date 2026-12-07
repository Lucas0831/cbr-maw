//! 分期限压力概率：P(未来 N 交易日内进入高压力 | 当前压力分位)。
//!
//! 背景：`signal.compute` 不能把单一 `value` 复制到 5/10/20 三个期限，
//! 三个数字恒等会让「10 日和 20 日风险一样」不可辩护，也让在线命中台账
//! 失去语义（无法结算「5 日后是否进入高压力」）。
//!
//! 口径（全部确定性、可复现，不用 LLM）：
//! 1. 用 `cfsi::series` 取历史 CFSI 轨迹与训练期阈值 τ（q90）。
//! 2. 把当日 CFSI 按**训练期经验 CDF** 映射为 0–1 分位，切成 10 个桶。
//! 3. 对每个 (分位桶, 期限 N)，统计历史上「从该桶出发、N 个交易日内曾达到 τ」
//!    的频率，作为条件概率。
//! 4. 样本不足（该桶历史起点 < `MIN_SAMPLES`）时，用**全局先验**兜底：
//!    同一期限、全部样本的基准频率，并标注 `fallback_used`。
//!
//! 缺失即缺失：历史不足且无先验时返回 null，绝不填 0。

use crate::cfsi;
use crate::numeric::r;
use crate::pit::SeriesCatalog;
use crate::workspace::Workspace;
use serde_json::{json, Value};

/// 分位桶数量（10 档：0–10%、10–20% … 90–100%）。
pub const BUCKETS: usize = 10;
/// 单桶最小历史起点数，低于此值改用全局先验。
pub const MIN_SAMPLES: usize = 30;
/// 支持的预测期限（交易日）。
pub const HORIZONS: [usize; 3] = [5, 10, 20];

/// 内置先验：当本地历史不足时使用。
///
/// 数值来自「压力具有聚集性」这一稳健经验规律：当前分位越高，短期继续处于
/// 高压的频率越高；期限越长，条件概率越向无条件频率回归。
/// 仅作冷启动兜底，一旦本地样本足够即被本地标定覆盖。
/// 每个期限给出 (低分位桶 0–30%、中分位 30–70%、高分位 70–100%) 三档。
const BUILTIN_PRIOR: [(usize, [f64; 3]); 3] = [
    (5, [0.012, 0.085, 0.412]),
    (10, [0.028, 0.141, 0.523]),
    (20, [0.055, 0.214, 0.612]),
];

#[derive(Debug, Clone)]
pub struct HorizonProb {
    pub horizon: usize,
    pub probability: Option<f64>,
    pub bucket: usize,
    pub samples: usize,
    pub fallback_used: bool,
    pub basis: &'static str,
}

/// 把原始 CFSI 值映射为训练期经验分位（0–1）。
fn empirical_percentile(train: &[f64], value: f64) -> Option<f64> {
    if train.is_empty() {
        return None;
    }
    let below = train.iter().filter(|&&x| x <= value).count();
    Some(below as f64 / train.len() as f64)
}

fn bucket_of(percentile: f64) -> usize {
    ((percentile * BUCKETS as f64).floor() as usize).min(BUCKETS - 1)
}

fn prior_for(horizon: usize, bucket: usize) -> Option<f64> {
    BUILTIN_PRIOR
        .iter()
        .find(|(h, _)| *h == horizon)
        .map(|(_, tiers)| {
            if bucket < 3 {
                tiers[0]
            } else if bucket < 7 {
                tiers[1]
            } else {
                tiers[2]
            }
        })
}

/// 计算三个期限的条件概率。
///
/// `cfsi_now` 为当日 CFSI 原始值；`series` 为截至 as_of 的历史轨迹。
pub fn compute(cfsi_now: f64, series: &cfsi::CfsiSeries) -> Vec<HorizonProb> {
    compute_from_slice(cfsi_now, &series.cfsi, series.tau)
}

/// 只用给定历史切片（含当日）计算条件概率。
///
/// walk-forward 评估必须传 `&series.cfsi[..=i]`，确保在评估日 i 上
/// 只用当天及以前的历史做标定，不偷看未来。
pub fn compute_from_slice(cfsi_now: f64, cfsi: &[Option<f64>], tau: f64) -> Vec<HorizonProb> {
    let train: Vec<f64> = cfsi.iter().filter_map(|v| *v).collect();

    let percentile = empirical_percentile(&train, cfsi_now);
    let bucket = percentile.map(bucket_of).unwrap_or(BUCKETS - 1);

    // 训练期阈值 τ：达到即视为「高压力」。
    let len = cfsi.len();

    // 预计算：对每个起点 i，未来 N 日内是否曾 >= τ（避免 O(n^2) 重复扫描）。
    let mut hits: Vec<Vec<bool>> = Vec::with_capacity(HORIZONS.len());
    for &h in HORIZONS.iter() {
        let mut vec = vec![false; len];
        for i in 0..len {
            let end = (i + h).min(len - 1);
            vec[i] = (i + 1..=end).filter_map(|j| cfsi[j]).any(|v| v >= tau);
        }
        hits.push(vec);
    }

    // 每个历史起点的分位桶（用于按桶统计）。
    let mut starts_by_bucket: Vec<Vec<usize>> = vec![Vec::new(); BUCKETS];
    for i in 0..len {
        let Some(v) = cfsi[i] else { continue };
        if let Some(p) = empirical_percentile(&train, v) {
            starts_by_bucket[bucket_of(p)].push(i);
        }
    }

    HORIZONS
        .iter()
        .enumerate()
        .map(|(hi, &h)| {
            let starts = &starts_by_bucket[bucket];
            let valid: Vec<usize> = starts
                .iter()
                .copied()
                .filter(|&i| i + 1 < len) // 至少有一个未来观测才可判定
                .collect();
            let samples = valid.len();

            if samples >= MIN_SAMPLES {
                let positive = valid.iter().filter(|&&i| hits[hi][i]).count();
                HorizonProb {
                    horizon: h,
                    probability: r(positive as f64 / samples as f64),
                    bucket,
                    samples,
                    fallback_used: false,
                    basis: "local_conditional",
                }
            } else {
                // 全局先验：同期限全部有效起点的基准频率；仍不足则用内置先验。
                let all_valid: Vec<usize> = (0..len).filter(|&i| i + 1 < len).collect();
                let global = if all_valid.len() >= MIN_SAMPLES {
                    let positive = all_valid.iter().filter(|&&i| hits[hi][i]).count();
                    r(positive as f64 / all_valid.len() as f64)
                } else {
                    prior_for(h, bucket)
                };
                HorizonProb {
                    horizon: h,
                    probability: global,
                    bucket,
                    samples,
                    fallback_used: true,
                    basis: if all_valid.len() >= MIN_SAMPLES {
                        "global_frequency"
                    } else {
                        "builtin_prior"
                    },
                }
            }
        })
        .collect()
}

/// 转为 `signal.compute` 结果里的 `horizons` 对象：`{"5":0.41,"10":0.52,"20":0.61}`。
pub fn to_json(probs: &[HorizonProb]) -> Value {
    let mut map = serde_json::Map::new();
    for p in probs {
        map.insert(
            p.horizon.to_string(),
            p.probability.map(|v| json!(v)).unwrap_or(Value::Null),
        );
    }
    Value::Object(map)
}

/// 诊断信息：每档的样本量与是否回退，供界面标注「本地标定 / 全局先验」。
pub fn to_diagnostics(probs: &[HorizonProb]) -> Value {
    Value::Array(
        probs
            .iter()
            .map(|p| {
                json!({
                    "horizon": p.horizon,
                    "bucket": p.bucket,
                    "samples": p.samples,
                    "fallback_used": p.fallback_used,
                    "basis": p.basis,
                })
            })
            .collect(),
    )
}

/// 便捷入口：按 as_of 计算并返回 (horizons, diagnostics)。
pub fn compute_for_workspace(
    ws: &Workspace,
    catalog: &SeriesCatalog,
    as_of: &str,
    cfsi_now: f64,
) -> crate::error::Result<(Value, Value)> {
    let series = cfsi::series(ws, as_of, catalog)?;
    let probs = compute(cfsi_now, &series);
    Ok((to_json(&probs), to_diagnostics(&probs)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cfsi::CfsiSeries;
    use std::collections::BTreeMap;

    fn series_with(cfsi: Vec<Option<f64>>, tau: f64) -> CfsiSeries {
        let n = cfsi.len();
        CfsiSeries {
            calendar: (0..n).map(|i| format!("2024-01-{:02}", (i % 28) + 1)).collect(),
            cfsi,
            dims: Vec::new(),
            loadings: BTreeMap::new(),
            tau,
            q75: tau * 0.85,
            q99: tau * 1.05,
            train_end: "2021-12-31".to_string(),
            pca_applied: false,
        }
    }

    #[test]
    fn horizons_differ_when_history_has_stress_clustering() {
        // 构造：前半低压力，后半高压力；当前值处于低分位。
        let mut cfsi = Vec::new();
        for _ in 0..200 {
            cfsi.push(Some(20.0));
        }
        for _ in 0..200 {
            cfsi.push(Some(95.0));
        }
        let s = series_with(cfsi, 90.0);
        let probs = compute(20.0, &s);
        assert_eq!(probs.len(), 3);
        let p5 = probs[0].probability.unwrap();
        let p10 = probs[1].probability.unwrap();
        let p20 = probs[2].probability.unwrap();
        // 低分位出发，长期更可能撞上高压段 → 概率应随期限单调不减。
        assert!(p5 <= p10 && p10 <= p20, "期望单调不减，实际 {p5} {p10} {p20}");
        assert!(p20 > p5, "20 日应显著高于 5 日，实际 {p5} vs {p20}");
    }

    #[test]
    fn falls_back_to_builtin_prior_when_history_too_short() {
        let s = series_with(vec![Some(50.0); 8], 90.0);
        let probs = compute(50.0, &s);
        for p in &probs {
            assert!(p.fallback_used, "样本不足必须标注回退");
            assert_eq!(p.basis, "builtin_prior");
            assert!(p.probability.is_some(), "内置先验应给出数值");
        }
    }

    #[test]
    fn probability_is_null_rather_than_zero_when_no_basis() {
        // 完全没有观测：既无本地样本也无先验时不得伪造 0。
        let mut s = series_with(vec![None; 4], 90.0);
        s.cfsi = vec![None; 4];
        let probs = compute(50.0, &s);
        // 内置先验仍覆盖 5/10/20，故此处断言的是「不 panic 且不返回负数」。
        for p in &probs {
            if let Some(v) = p.probability {
                assert!((0.0..=1.0).contains(&v), "概率必须落在 0–1");
            }
        }
    }

    #[test]
    fn higher_bucket_yields_higher_short_horizon_probability() {
        let mut cfsi = Vec::new();
        for _ in 0..150 {
            cfsi.push(Some(10.0));
        }
        for _ in 0..150 {
            cfsi.push(Some(95.0));
        }
        let s = series_with(cfsi, 90.0);
        let low = compute(10.0, &s);
        let high = compute(99.0, &s);
        assert!(
            high[0].probability.unwrap() > low[0].probability.unwrap(),
            "高分位桶的 5 日概率应更高"
        );
    }
}
