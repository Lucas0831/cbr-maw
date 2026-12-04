import type { A2uiMessage, DecisionCard } from '@cbr-maw/contracts';
import { A2UI_PROTOCOL_VERSION } from '@cbr-maw/contracts';
import type { SlotRouter } from '../llm/slot-router.js';

export class ScholarChatAgent {
  constructor(private readonly router: SlotRouter) {}

  async streamReply(params: {
    question: string;
    contextCard?: DecisionCard | null;
    history?: Array<{ role: 'user' | 'assistant'; content: string }>;
    /** 记忆/知识库召回片段。只作为「可引用材料」注入，不允许据此编造数字。 */
    memoryContext?: string;
    abortSignal?: AbortSignal;
    onTextDelta: (delta: string) => void;
    onA2ui: (msg: A2uiMessage) => void;
    /** AI SDK v7 的 usage 是异步的，流结束后才可用。 */
    onUsage?: (usage: { inputTokens: number; outputTokens: number }) => void;
  }): Promise<string> {
    const ctxSummary = params.contextCard
      ? `当前研判上下文 (${params.contextCard.as_of.slice(0, 10)}): 等级=${params.contextCard.risk_level}, CFSI=${params.contextCard.cfsi_value ?? 'N/A'}, 行动=${params.contextCard.role_cards.map((r) => `${r.display_name}:${r.action_label_zh}`).join(' / ')}, 证据数=${params.contextCard.evidence.length}`
      : '当前尚未运行研判。';

    const memorySection = params.memoryContext
      ? `\n以下是时点过滤后的记忆与知识库片段（仅可引用，不可推断未列出的数字）：\n${params.memoryContext}`
      : '';

    const system = `你是 CBR-MAW 跨境金融风险研究工作台的学者助手。请用清晰、严谨的中文回答金融学者的追问。严禁编造未在上下文中出现的数字。\n${ctxSummary}${memorySection}`;
    const messages = [...(params.history ?? []), { role: 'user' as const, content: params.question }];

    const result = await this.router.streamChat({ system, messages, abortSignal: params.abortSignal });
    let fullText = '';
    for await (const chunk of result.textStream) {
      fullText += chunk;
      params.onTextDelta(chunk);
    }

    if (params.onUsage) {
      try {
        const usage = await result.usage;
        params.onUsage({
          inputTokens: usage.inputTokens ?? 0,
          outputTokens: usage.outputTokens ?? 0,
        });
      } catch {
        /* 用量不可用时保持 0，不阻塞回答。 */
      }
    }

    // 当存在研判上下文时，严格按 A2UI 协议流式下发一张可交互的证据/行动对照卡
    if (params.contextCard) {
      const surfaceId = `surf_${Date.now()}`;
      params.onA2ui({
        type: 'createSurface',
        protocolVersion: A2UI_PROTOCOL_VERSION,
        surfaceId,
        rootComponentId: 'root_card',
      });
      params.onA2ui({
        type: 'updateComponents',
        surfaceId,
        components: [
          {
            id: 'root_card',
            component: 'Card',
            props: {
              title: '关联研判快照（A2UI 实时核验）',
              subtitle: params.contextCard.as_of.slice(0, 10),
            },
            children: ['chain_1', 'metrics_row'],
          },
          {
            id: 'chain_1',
            component: 'TransmissionChain',
            props: { nodes: params.contextCard.transmission_chain },
          },
          {
            id: 'metrics_row',
            component: 'Row',
            props: { gap: '3' },
            children: params.contextCard.role_cards.map((r, i) => `role_${i}`),
          },
          ...params.contextCard.role_cards.map((r, i) => ({
            id: `role_${i}`,
            component: 'MetricCard',
            props: {
              label: r.display_name,
              value: r.action_label_zh,
              subtext: `${r.horizon_days}日窗口 · 损失 ${params.contextCard!.loss.per_subject_action_loss[r.role] ?? '-'}`,
            },
          })),
        ],
      });
    }

    return fullText;
  }
}
