import type { DecisionCard } from '@cbr-maw/contracts';

export function exportDecisionBriefMarkdown(card: DecisionCard): string {
  const lines: string[] = [
    `# CBR-MAW 跨境金融风险协同研判简报`,
    ``,
    `- **研判编号**：\`${card.run_id}\``,
    `- **分析时点 (as_of)**：${card.as_of}`,
    `- **协作模式**：${card.mode}`,
    `- **综合风险等级**：**${card.risk_level.toUpperCase()}**（置信度 ${card.confidence}，定量校验：${card.quantitative_verified ? '已通过' : '未通过'}）`,
    `- **CFSI 压力指数**：${card.cfsi_value ?? '缺失'}（历史分位：${card.cfsi_percentile ?? '缺失'}）`,
    ``,
    `## 一、三主体离散行动与核心结论`,
    ``,
    `| 主体 | 预测窗口 | 风险等级 | 离散行动 | 行动损失 L_action | 核心标题 |`,
    `|---|---|---|---|---|---|`,
    ...card.role_cards.map(
      (r) =>
        `| ${r.display_name} | ${r.horizon_days} 日 | ${r.risk_level} | ${r.action_label_zh} (\`${r.recommended_action}\`) | ${card.loss.per_subject_action_loss[r.role] ?? '-'} | ${r.headline} |`,
    ),
    ``,
    `## 二、分歧识别与仲裁记录`,
    ``,
    ...(card.conflicts.length === 0
      ? ['本轮未检出跨主体冲突。']
      : card.conflicts.map(
          (c) => `- **[${c.kind}] ${c.topic}**（裁决方式：\`${c.resolved_by}\`）：${c.resolution_note}`,
        )),
    ``,
    `## 三、可溯源证据清单`,
    ``,
    ...card.evidence.map(
      (e) =>
        `- \`${e.evidence_id}\` [${e.kind}] ${e.tool ?? e.title ?? ''}：${e.value ?? e.excerpt?.slice(0, 80) ?? ''} (${e.as_of})`,
    ),
    ``,
    `## 四、系统限制与核验声明`,
    ``,
    ...card.limitations.map((l) => `- ${l}`),
    ``,
    `> 注：本简报仅供学术研究与风险监测参考，不构成投资建议或监管决定。`,
  ];
  return lines.join('\n');
}
