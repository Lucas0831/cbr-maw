//! CFSI 滚动算子、子指标构建与 PCA 合成数学内核。

use crate::numeric::{mean, std_ddof1};
use std::collections::BTreeMap;

/// 一条序列对齐到交易日历后的取值（`None` = 当日无观测，不是 0）。
pub(super) type Column = Vec<Option<f64>>;

pub(super) struct Frame {
    pub(super) calendar: Vec<String>,
    pub(super) columns: BTreeMap<String, Column>,
}

impl Frame {
    pub(super) fn get(&self, series_id: &str) -> Option<&Column> {
        self.columns.get(series_id)
    }
}

// --------------------------------------------------------------------------- //
// pandas 等价滚动算子
// --------------------------------------------------------------------------- //
pub(super) fn pct_change(col: &Column, periods: usize) -> Column {
    (0..col.len())
        .map(|i| {
            if i < periods {
                return None;
            }
            match (col[i], col[i - periods]) {
                (Some(cur), Some(prev)) => Some(cur / prev - 1.0),
                _ => None,
            }
        })
        .collect()
}

fn safe_diff(col: &Column, periods: usize) -> Column {
    (0..col.len())
        .map(|i| {
            if i < periods {
                return None;
            }
            match (col[i], col[i - periods]) {
                (Some(cur), Some(prev)) => Some(cur - prev),
                _ => None,
            }
        })
        .collect()
}

fn window_values(col: &Column, end: usize, window: usize) -> Vec<f64> {
    let start = (end + 1).saturating_sub(window);
    col[start..=end].iter().filter_map(|v| *v).collect()
}

/// pandas `rolling(window, min_periods).std()`（ddof=1）。
///
/// 必须用 pandas 的 Welford 单遍算法（`roll_var` in `_libs/window/aggregations.pyx`），
/// 而不是「先求均值再求离差平方和」：两者差 ~1 ulp，足以让滚动经验分位里
/// 恰好并列的两天翻到不等号另一侧。
pub(super) fn rolling_std(col: &Column, window: usize, min_periods: usize) -> Column {
    (0..col.len())
        .map(|i| {
            let start = (i + 1).saturating_sub(window);
            let mut nobs = 0usize;
            let mut prev_mean = 0.0f64;
            let mut prev_ssq = 0.0f64;
            for value in col[start..=i].iter().flatten() {
                nobs += 1;
                let delta = *value - prev_mean;
                prev_mean += delta / nobs as f64;
                prev_ssq += delta * (*value - prev_mean);
            }
            if nobs < min_periods.max(2) {
                None
            } else {
                Some((prev_ssq / (nobs - 1) as f64).sqrt())
            }
        })
        .collect()
}

fn rolling_max(col: &Column, window: usize, min_periods: usize) -> Column {
    (0..col.len())
        .map(|i| {
            let values = window_values(col, i, window);
            if values.len() < min_periods {
                None
            } else {
                Some(values.iter().copied().fold(f64::NEG_INFINITY, f64::max))
            }
        })
        .collect()
}

fn rolling_sum(col: &Column, window: usize, min_periods: usize) -> Column {
    (0..col.len())
        .map(|i| {
            let values = window_values(col, i, window);
            if values.len() < min_periods {
                None
            } else {
                Some(values.iter().sum())
            }
        })
        .collect()
}

/// pandas `clip(lower, upper)`：NaN 保留，±inf 被夹到边界。
pub(super) fn clip(col: &Column, lower: f64, upper: f64) -> Column {
    col.iter()
        .map(|v| {
            v.map(|x| {
                if x.is_nan() {
                    x
                } else {
                    x.max(lower).min(upper)
                }
            })
        })
        .map(|v| v.filter(|x| !x.is_nan()))
        .collect()
}

/// 参考实现 `_rolling_percentile`：`p_t = P(X_t >= X_s, s ∈ [t-w+1, t])`。
pub(super) fn rolling_percentile(col: &Column, window: usize, min_periods: usize) -> Column {
    let mut out: Column = vec![None; col.len()];
    for t in 0..col.len() {
        let Some(last) = col[t] else { continue };
        if !last.is_finite() {
            continue;
        }
        let start = (t + 1).saturating_sub(window);
        let valid: Vec<f64> = col[start..=t]
            .iter()
            .filter_map(|v| *v)
            .filter(|v| v.is_finite())
            .collect();
        if valid.len() < min_periods {
            continue;
        }
        let hits = valid.iter().filter(|v| **v <= last).count();
        out[t] = Some(hits as f64 / valid.len() as f64);
    }
    out
}

/// numpy `quantile(linear)`，保留 ±inf（与 `dropna()` 后的 numpy 行为一致）。
pub(super) fn quantile_inclusive(values: &[f64], q: f64) -> Option<f64> {
    let mut sorted: Vec<f64> = values.iter().copied().filter(|v| !v.is_nan()).collect();
    if sorted.is_empty() {
        return None;
    }
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    if sorted.len() == 1 {
        return Some(sorted[0]);
    }
    let pos = (sorted.len() - 1) as f64 * q;
    let lo = pos.floor() as usize;
    let hi = pos.ceil() as usize;
    if lo == hi {
        return Some(sorted[lo]);
    }
    let frac = pos - lo as f64;
    Some(sorted[lo] + (sorted[hi] - sorted[lo]) * frac)
}

// --------------------------------------------------------------------------- //
// 维度子指标（方向统一：数值越大越紧张）
// --------------------------------------------------------------------------- //
/// 一个原始子指标：名称 + 所属维度 + 序列。
pub(super) struct Indicator {
    pub(super) name: &'static str,
    pub(super) dimension: &'static str,
    pub(super) values: Column,
}

fn add(
    indicator_list: &mut Vec<Indicator>,
    name: &'static str,
    dimension: &'static str,
    values: Column,
) {
    indicator_list.push(Indicator {
        name,
        dimension,
        values,
    });
}

pub(super) fn build_indicators(frame: &Frame) -> Vec<Indicator> {
    let mut out: Vec<Indicator> = Vec::new();
    if let Some(equity) = frame.get("market.cn_equity.csi300") {
        add(
            &mut out,
            "equity_ret_5d",
            "equity",
            negate(pct_change(equity, 5)),
        );
        add(
            &mut out,
            "equity_ret_20d",
            "equity",
            negate(pct_change(equity, 20)),
        );
        add(
            &mut out,
            "equity_vol_20d",
            "equity",
            rolling_vol(equity, 20),
        );
        add(
            &mut out,
            "equity_drawdown_20d",
            "equity",
            rolling_drawdown(equity, 20),
        );
    }
    if let Some(term) = frame.get("market.cn_bond.term_spread") {
        add(
            &mut out,
            "bond_term_spread_level",
            "bond",
            negate(term.clone()),
        );
        add(
            &mut out,
            "bond_term_spread_chg_20d",
            "bond",
            negate(safe_diff(term, 20)),
        );
    }
    if let Some(repo) = frame.get("market.cn_bond.repo_7d") {
        add(&mut out, "bond_repo_chg_20d", "bond", safe_diff(repo, 20));
    }
    if let Some(credit) = frame.get("rates.credit.aa_spread") {
        add(&mut out, "credit_spread_level", "credit", credit.clone());
        add(
            &mut out,
            "credit_spread_chg_20d",
            "credit",
            safe_diff(credit, 20),
        );
    }
    if let Some(usdcny) = frame.get("market.fx.usdcny") {
        add(&mut out, "fx_ret_20d", "fx", pct_change(usdcny, 20));
        add(&mut out, "fx_vol_20d", "fx", rolling_vol(usdcny, 20));
    }
    if let Some(gap) = frame.get("market.fx.cnh_cny_gap") {
        add(&mut out, "fx_cnh_cny_gap", "fx", gap.clone());
        add(&mut out, "fx_cnh_cny_gap_chg_20d", "fx", safe_diff(gap, 20));
    }
    if let Some(north) = frame.get("crossborder.flows.northbound_net") {
        add(
            &mut out,
            "crossborder_north_20d",
            "crossborder",
            negate(rolling_sum(north, 20, 10)),
        );
    }
    if let Some(south) = frame.get("crossborder.flows.southbound_net") {
        add(
            &mut out,
            "crossborder_south_20d",
            "crossborder",
            negate(rolling_sum(south, 20, 10)),
        );
    }
    if let Some(ah) = frame.get("crossborder.flows.ah_premium") {
        add(
            &mut out,
            "crossborder_ah_chg_20d",
            "crossborder",
            safe_diff(ah, 20),
        );
    }
    if let Some(hold) = frame.get("crossborder.holdings.northbound_hold") {
        add(
            &mut out,
            "crossborder_hold_ret_20d",
            "crossborder",
            negate(pct_change(hold, 20)),
        );
    }
    if let Some(vix) = frame.get("market.global.vix") {
        add(&mut out, "global_vix_level", "global", vix.clone());
        add(&mut out, "global_vix_chg_5d", "global", safe_diff(vix, 5));
    }
    if let Some(sp500) = frame.get("market.global.sp500") {
        add(
            &mut out,
            "global_sp_ret_20d",
            "global",
            negate(pct_change(sp500, 20)),
        );
    }
    if let Some(dxy) = frame.get("market.global.dxy") {
        add(
            &mut out,
            "global_dxy_ret_20d",
            "global",
            pct_change(dxy, 20),
        );
    }
    if let Some(cn_us) = frame.get("market.global.cn_us_spread") {
        add(
            &mut out,
            "global_cn_us_spread_chg_20d",
            "global",
            negate(safe_diff(cn_us, 20)),
        );
    }
    out
}

fn negate(col: Column) -> Column {
    col.into_iter().map(|v| v.map(|x| -x)).collect()
}

fn rolling_vol(col: &Column, window: usize) -> Column {
    let returns = pct_change(col, 1);
    let std = rolling_std(&returns, window, 5usize.max(window / 4));
    std.into_iter()
        .map(|v| v.map(|x| x * 252.0_f64.sqrt()))
        .collect()
}

fn rolling_drawdown(col: &Column, window: usize) -> Column {
    let max = rolling_max(col, window, 5usize.max(window / 4));
    col.iter()
        .zip(max.iter())
        .map(|(value, peak)| match (value, peak) {
            (Some(v), Some(p)) if *p != 0.0 => Some((1.0 - v / p).max(0.0)),
            (Some(_), Some(_)) => Some(0.0),
            _ => None,
        })
        .collect()
}

/// 参考实现 `_dimension_percentile`：维度内子指标分位等权平均；有效子指标不足时 NaN。
pub(super) fn dimension_percentile(members: &[&Column], n_rows: usize) -> Column {
    let required = (members.len() as f64 * 0.5).ceil() as usize;
    let required = required.max(1);
    (0..n_rows)
        .map(|i| {
            let values: Vec<f64> = members.iter().filter_map(|col| col[i]).collect();
            if values.len() < required {
                None
            } else {
                Some(mean(&values))
            }
        })
        .collect()
}

// --------------------------------------------------------------------------- //
// 合成
// --------------------------------------------------------------------------- //
pub(super) struct Composition {
    pub(super) cfsi: Column,
    pub(super) dims: Vec<(String, Column)>,
    pub(super) loadings: BTreeMap<String, f64>,
    pub(super) pca_applied: bool,
}

pub(super) fn compose_cfsi_equal(dims: &[(String, Column)], n_rows: usize) -> Composition {
    let cols: Vec<&Column> = dims.iter().map(|(_, c)| c).collect();
    let cfsi = (0..n_rows)
        .map(|i| {
            let values: Vec<f64> = cols.iter().filter_map(|c| c[i]).collect();
            if values.len() >= 2 {
                Some(100.0 * mean(&values))
            } else {
                None
            }
        })
        .collect();
    let weight = 1.0 / dims.len() as f64;
    Composition {
        cfsi,
        dims: dims.to_vec(),
        loadings: dims
            .iter()
            .map(|(name, _)| (name.clone(), weight))
            .collect(),
        pca_applied: false,
    }
}

/// 训练期 PCA 第一主成分（载荷与标准化参数冻结）。
pub(super) fn compose_cfsi_pca(dims: &[(String, Column)], train_mask: &[bool], n_rows: usize) -> Composition {
    let k = dims.len();
    // train_valid = 训练期内所有维度都非 NaN 的行
    let train_rows: Vec<usize> = (0..n_rows)
        .filter(|i| train_mask[*i] && dims.iter().all(|(_, c)| c[*i].is_some()))
        .collect();
    if train_rows.len() < 30 || k < 2 {
        return compose_cfsi_equal(dims, n_rows);
    }
    let means: Vec<f64> = dims
        .iter()
        .map(|(_, c)| mean(&train_rows.iter().filter_map(|i| c[*i]).collect::<Vec<_>>()))
        .collect();
    let stds: Vec<f64> = dims
        .iter()
        .map(|(_, c)| {
            let values: Vec<f64> = train_rows.iter().filter_map(|i| c[*i]).collect();
            let s = std_ddof1(&values);
            if s == 0.0 || s.is_nan() {
                1.0
            } else {
                s
            }
        })
        .collect();

    // z = (dim - mean) / std，NaN → 0
    let z: Vec<Vec<f64>> = (0..n_rows)
        .map(|i| {
            (0..k)
                .map(|j| match dims[j].1[i] {
                    Some(v) => (v - means[j]) / stds[j],
                    None => 0.0,
                })
                .collect()
        })
        .collect();

    // 注意：SVD 的输入是「训练期全部行」（z 已把 NaN 填 0），
    // 不是「训练期内全维度都有效的行」——后者只用于估计均值/标准差。
    let mut train_z: Vec<Vec<f64>> = (0..n_rows)
        .filter(|i| train_mask[*i])
        .map(|i| z[i].clone())
        .collect();
    let mut col_means = vec![0.0; k];
    for row in &train_z {
        for j in 0..k {
            col_means[j] += row[j];
        }
    }
    for value in col_means.iter_mut() {
        *value /= train_z.len() as f64;
    }
    for row in train_z.iter_mut() {
        for j in 0..k {
            row[j] -= col_means[j];
        }
    }
    // 一侧 Jacobi SVD（Hestenes）：直接对训练矩阵做列正交化，
    // 精度与 LAPACK gesdd 同级（不像 AᵀA 那样平方条件数），
    // 否则近并列的得分会让经验 CDF 的排名错位一格。
    let Some(mut loading) = first_right_singular_vector(&train_z) else {
        return compose_cfsi_equal(dims, n_rows);
    };
    let equity_pos = dims
        .iter()
        .position(|(name, _)| name == "equity")
        .unwrap_or(0);
    if loading[equity_pos] < 0.0 {
        for value in loading.iter_mut() {
            *value = -*value;
        }
    }
    let loadings: BTreeMap<String, f64> = dims
        .iter()
        .enumerate()
        .map(|(i, (name, _))| (name.clone(), loading[i]))
        .collect();

    let score: Vec<f64> = z
        .iter()
        .map(|row| row.iter().zip(loading.iter()).map(|(a, b)| a * b).sum())
        .collect();
    let mut train_scores: Vec<f64> = (0..n_rows)
        .filter(|i| train_mask[*i])
        .map(|i| score[i])
        .collect();
    train_scores.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let cfsi: Column = (0..n_rows)
        .map(|i| {
            let available = dims.iter().filter(|(_, c)| c[i].is_some()).count();
            if available < 2 {
                return None;
            }
            let pos = train_scores.partition_point(|v| *v <= score[i]);
            Some((pos as f64 / train_scores.len() as f64).clamp(0.0, 1.0) * 100.0)
        })
        .collect();

    Composition {
        cfsi,
        dims: dims.to_vec(),
        loadings,
        pca_applied: true,
    }
}

/// 一侧 Jacobi SVD：返回矩阵第一右奇异向量（确定性，无随机初值）。
///
/// 算法：反复对列对做正交旋转（Hestenes），收敛后每列范数即奇异值，
/// 取最大范数列对应的旋转后右向量。
pub(super) fn first_right_singular_vector(matrix: &[Vec<f64>]) -> Option<Vec<f64>> {
    let rows = matrix.len();
    let cols = matrix.first().map(|r| r.len()).unwrap_or(0);
    if rows == 0 || cols == 0 {
        return None;
    }
    // 工作矩阵按列存储（一侧 Jacobi 的天然布局）
    let mut u: Vec<Vec<f64>> = (0..cols)
        .map(|c| (0..rows).map(|r| matrix[r][c]).collect())
        .collect();
    let mut v: Vec<Vec<f64>> = (0..cols)
        .map(|i| (0..cols).map(|j| if i == j { 1.0 } else { 0.0 }).collect())
        .collect();

    for _sweep in 0..60 {
        let mut rotated = false;
        for p in 0..cols {
            for q in (p + 1)..cols {
                let mut alpha = 0.0;
                let mut beta = 0.0;
                let mut gamma = 0.0;
                for r in 0..rows {
                    alpha += u[p][r] * u[p][r];
                    beta += u[q][r] * u[q][r];
                    gamma += u[p][r] * u[q][r];
                }
                if gamma.abs() <= 1e-18 * (alpha * beta).sqrt().max(1e-300) {
                    continue;
                }
                rotated = true;
                let zeta = (beta - alpha) / (2.0 * gamma);
                let t = if zeta >= 0.0 {
                    1.0 / (zeta + (1.0 + zeta * zeta).sqrt())
                } else {
                    -1.0 / (-zeta + (1.0 + zeta * zeta).sqrt())
                };
                let c = 1.0 / (1.0 + t * t).sqrt();
                let s = c * t;
                for r in 0..rows {
                    let up = u[p][r];
                    let uq = u[q][r];
                    u[p][r] = c * up - s * uq;
                    u[q][r] = s * up + c * uq;
                }
                for r in 0..cols {
                    let vp = v[p][r];
                    let vq = v[q][r];
                    v[p][r] = c * vp - s * vq;
                    v[q][r] = s * vp + c * vq;
                }
            }
        }
        if !rotated {
            break;
        }
    }

    let mut best = 0usize;
    let mut best_norm = -1.0;
    #[allow(clippy::needless_range_loop)] // 一侧 Jacobi：按列下标同时访问 u 与 v
    for c in 0..cols {
        let norm: f64 = u[c].iter().map(|x| x * x).sum::<f64>().sqrt();
        if norm > best_norm {
            best_norm = norm;
            best = c;
        }
    }
    if best_norm <= 0.0 {
        return None;
    }
    // v 的行是右奇异向量
    Some(v[best].clone())
}

