/**
 * 统一命令表。
 *
 * Cmd+K 命令面板与 Copilot 共用同一张表：每个命令带风险等级——
 * - `L0`：只读 / 导航 / 高亮，Copilot 可直接执行；
 * - `L1`：写本地数据（新建研判、触发本地重算）；
 * - `L2`：触发外部动作 / 不可逆操作，必须经 `ask_human` 审批卡。
 *
 * 表是纯数据 + 纯函数，UI 只负责渲染与调用，便于 lint 与单测校验
 * 「每个命令都有风险等级、没有漏登记」。
 */

export type CommandRisk = 'L0' | 'L1' | 'L2';

export type CommandGroup = '工作空间' | '动作';

export interface AppCommand {
  /** 稳定 ID，同时是 Copilot `ViewContext.actions` 引用的键。 */
  id: string;
  label: string;
  group: CommandGroup;
  risk: CommandRisk;
  /** 额外搜索关键词，便于中英文与别名命中。 */
  keywords?: string[];
  /** 是否在当前环境可用（缺省恒可用）。 */
  enabled?: boolean;
}

export interface CommandContext {
  spaces: Array<{ id: string; label: string; hint?: string }>;
}

/** 由空间列表 + 固定动作生成完整命令表。 */
export function buildCommandTable(ctx: CommandContext): AppCommand[] {
  const spaceCommands: AppCommand[] = ctx.spaces.map((s) => ({
    id: `ui.navigate.${s.id}`,
    label: `前往 ${s.label}`,
    group: '工作空间',
    risk: 'L0',
    keywords: [s.id, s.hint ?? ''].filter(Boolean),
  }));

  const actions: AppCommand[] = [
    {
      id: 'ui.new_investigation',
      label: '新建研判',
      group: '动作',
      risk: 'L1',
      keywords: ['investigation', '研判'],
    },
    { id: 'ui.open_ai', label: '打开工作台', group: '动作', risk: 'L0', keywords: ['ai', 'chat'] },
    {
      id: 'ui.restart_tutorial',
      label: '重置上手清单',
      group: '动作',
      risk: 'L0',
      keywords: ['guide', 'tutorial', 'checklist', '引导', '清单'],
    },
    {
      id: 'ui.open_welcome',
      label: '打开欢迎向导',
      group: '动作',
      risk: 'L0',
      keywords: ['welcome', 'wizard', 'setup', '欢迎', '向导'],
    },
    { id: 'ui.go_now', label: '回到现在', group: '动作', risk: 'L0', keywords: ['now', '实时', 'as_of'] },
    {
      id: 'ui.run_doctor',
      label: '运行诊断',
      group: '动作',
      risk: 'L0',
      keywords: ['doctor', '诊断', 'health'],
    },
    // 复核三动作：人直接点击即人工审批出口（写 review store + JSONL 审计）。
    // 注册为 L1 只为让 Copilot 知道它们存在；Copilot 触发一律走 ask_human。
    {
      id: 'ui.review_approve',
      label: '通过并归档研判',
      group: '动作',
      risk: 'L1',
      keywords: ['approve', 'review', '复核', '归档'],
    },
    {
      id: 'ui.review_reject',
      label: '驳回研判',
      group: '动作',
      risk: 'L1',
      keywords: ['reject', 'review', '驳回'],
    },
    {
      id: 'ui.request_evidence',
      label: '要求补证',
      group: '动作',
      risk: 'L1',
      keywords: ['evidence', '补证', 'recompute'],
    },
    {
      id: 'ui.replay_run',
      label: '回放研判',
      group: '动作',
      risk: 'L0',
      keywords: ['replay', '回放', 'run'],
    },
    {
      id: 'ui.export_brief',
      label: '导出审查简报',
      group: '动作',
      risk: 'L1',
      keywords: ['export', 'brief', '导出', '简报'],
    },
    // L2：会触发外部抓取/不可逆动作，需人工审批。
    {
      id: 'ui.trigger_collect',
      label: '触发数据采集',
      group: '动作',
      risk: 'L2',
      keywords: ['collect', '采集', 'fetch'],
    },
  ];

  return [...spaceCommands, ...actions];
}

/** 风险等级排序：L0 < L1 < L2，用于「高危操作置底/高亮」等展示策略。 */
export function riskRank(risk: CommandRisk): number {
  return risk === 'L0' ? 0 : risk === 'L1' ? 1 : 2;
}

/**
 * 命令是否需要 Copilot 先走 `ask_human` 审批。
 * 这是「L1/L2 由权限表静态触发、JEV 只能升级不能降级」的落地判定。
 */
export function requiresApproval(command: AppCommand): boolean {
  return command.risk === 'L1' || command.risk === 'L2';
}
