export interface MoeExpertOutput {
  expert_id: 'authority_quality' | 'sensory_sentiment' | 'real_activity' | 'cross_modal_divergence';
  display_name: string;
  theory_basis: 'SRISK' | 'MES' | 'CoVaR' | 'ΔCoVaR';
  raw_score: number | null;
  softmax_weight: number;
  finding: string;
  missing: boolean;
}

/**
 * FR-04：四专家提示层 MoE（SRISK / MES / CoVaR / ΔCoVaR）+ Softmax 门控加权。
 * 缺席模态自动剔除后重新归一化，绝不以 0 替代。
 */
export function evaluateMoeExperts(signals: {
  authorityScore: number | null;
  sentimentScore: number | null;
  activityScore: number | null;
  divergenceScore: number | null;
}): { experts: MoeExpertOutput[]; weighted_score: number | null } {
  const specs: Array<{
    id: MoeExpertOutput['expert_id'];
    name: string;
    theory: MoeExpertOutput['theory_basis'];
    score: number | null;
    priorLogit: number;
    finding: string;
  }> = [
    {
      id: 'authority_quality',
      name: '权威质量专家',
      theory: 'SRISK',
      score: signals.authorityScore,
      priorLogit: 1.2,
      finding: '评估政策文件与权威来源的资本充足率及伪信息风险',
    },
    {
      id: 'sensory_sentiment',
      name: '感官情绪专家',
      theory: 'MES',
      score: signals.sentimentScore,
      priorLogit: 0.9,
      finding: '监测跨模态情绪温差与极端恐慌/亢奋一致性',
    },
    {
      id: 'real_activity',
      name: '实体活跃专家',
      theory: 'CoVaR',
      score: signals.activityScore,
      priorLogit: 0.8,
      finding: '识别情绪高涨但实体经济活跃度走弱的虚假繁荣',
    },
    {
      id: 'cross_modal_divergence',
      name: '跨模态背离专家',
      theory: 'ΔCoVaR',
      score: signals.divergenceScore,
      priorLogit: 1.0,
      finding: '捕捉模态间信号冲突与跨境市场溢出背离',
    },
  ];

  const active = specs.filter((s) => s.score !== null && !Number.isNaN(s.score));
  const expSum = active.reduce((acc, s) => acc + Math.exp(s.priorLogit), 0);

  const experts: MoeExpertOutput[] = specs.map((s) => {
    const missing = s.score === null || Number.isNaN(s.score);
    const weight = missing || expSum === 0 ? 0 : Number((Math.exp(s.priorLogit) / expSum).toFixed(4));
    return {
      expert_id: s.id,
      display_name: s.name,
      theory_basis: s.theory,
      raw_score: s.score,
      softmax_weight: weight,
      finding: missing ? '对应模态今日缺失，已从门控权重中剔除' : s.finding,
      missing,
    };
  });

  if (active.length === 0) return { experts, weighted_score: null };
  const weighted = experts.reduce((sum, e) => sum + (e.raw_score ?? 0) * e.softmax_weight, 0);
  return { experts, weighted_score: Number(weighted.toFixed(4)) };
}
