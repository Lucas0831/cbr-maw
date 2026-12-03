/**
 * 工作空间是导航的第一等公民：路径、侧栏、命令面板共用这一份定义。
 *
 * 三段式 IA：
 * - 分析：态势（发现）→ 研判（裁决）→ 研究（复盘）
 * - 知识：资料库（来源、上传与记忆）
 * - 系统：诊断（运行时自检）→ 设置（偏好与策略）
 */
export const SPACES = [
  'ai',
  'situation',
  'investigation',
  'experiments',
  'library',
  'doctor',
  'settings',
] as const;

export type SpaceId = (typeof SPACES)[number];

export type SpaceGroupId = 'analysis' | 'knowledge' | 'system';

export interface SpaceMeta {
  id: SpaceId;
  label: string;
  hint: string;
  group: SpaceGroupId;
}

export const SPACE_META: Record<SpaceId, SpaceMeta> = {
  ai: { id: 'ai', label: 'AI 工作台', hint: '会话、记忆与工具轨迹', group: 'analysis' },
  situation: { id: 'situation', label: '态势', hint: '六维压力与异常发现', group: 'analysis' },
  investigation: { id: 'investigation', label: '研判', hint: '三主体协同与证据裁决', group: 'analysis' },
  experiments: { id: 'experiments', label: '研究', hint: '消融实验与历史回测', group: 'analysis' },
  library: { id: 'library', label: '资料库', hint: '来源体检、上传与记忆', group: 'knowledge' },
  doctor: { id: 'doctor', label: '诊断', hint: 'Agent 运行时与依赖自检', group: 'system' },
  settings: { id: 'settings', label: '设置', hint: '偏好、模型与数据策略', group: 'system' },
};

export const SPACE_GROUPS: ReadonlyArray<{ id: SpaceGroupId; label: string }> = [
  { id: 'analysis', label: '分析' },
  { id: 'knowledge', label: '知识' },
  { id: 'system', label: '系统' },
];

export function isSpace(value: string | undefined): value is SpaceId {
  return typeof value === 'string' && (SPACES as readonly string[]).includes(value);
}
