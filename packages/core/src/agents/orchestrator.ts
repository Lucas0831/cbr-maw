import crypto from 'node:crypto';
import path from 'node:path';
import type {
  AblationFlags,
  Claim,
  DecisionCard,
  EvidenceItem,
  HarnessFingerprint,
  RiskLevel,
  RoleId,
  RoleRiskCard,
  RoleStreamEvent,
  RunEvent,
  StageSnapshot,
  SubjectAction,
} from '@cbr-maw/contracts';
import { JsonlCheckpointSaver } from '../harness/jsonl-checkpointer.js';
import type { DecisionPort } from '../llm/decision-port.js';
import type { SlotRouter } from '../llm/slot-router.js';
import { loadRegistry, type PromptRegistry } from '../prompts/registry.js';
import type { SidecarSupervisor } from '../sidecar/supervisor.js';
import { PermissionGate, type RolePolicy } from './gate/permission-gate.js';
import { runStageMemory, runStageMi } from './mi-memory-stages.js';
import { type PaperGraphHost, type PaperRunState, runPaperGraph } from './paper-graph.js';
import {
  ACTION_ZH,
  deriveRiskLevel,
  runStageR2,
  runStageR3,
  runStageR4,
  runStageR5,
} from './r2-r5-stages.js';

export interface OrchestratorDeps {
  kernel: SidecarSupervisor;
  router: SlotRouter;
  rolesConfig: { roles: Record<string, RolePolicy>; orchestration: Record<string, number> };
  promptsDir: string;
  dataHome: string;
  /** 可选：JEV 统一决策层，用于 R3 冲突精细化分类；缺省走确定性规则。 */
  decisionPort?: DecisionPort;
  /** 可选：可复现指纹（由服务端计算注入）；缺省则卡片不带指纹。 */
  fingerprint?: HarnessFingerprint;
  /** 可选：轨迹录制器，记录 R0 LLM 调用以便离线重放。 */
  trajectory?: import('../evaluation/trajectory.js').TrajectoryRecorder;
}

export interface RunInvestigationInput {
  asOf: string;
  campaignId?: string;
  flags: AblationFlags;
  onEvent?: (ev: RunEvent) => void;
  /** 阶段快照：每阶段结束时推送，供画布增量渲染。 */
  onSnapshot?: (snap: StageSnapshot) => void;
  /** R0 角色思考增量（仅自然语言字段）。 */
  onRoleStream?: (ev: RoleStreamEvent) => void;
  /** 停止信号：在阶段边界与流式回调中检查。 */
  abortSignal?: AbortSignal;
  /**
   * 断点续跑线程 ID。仅当调用方显式传入时才启用 JSONL Checkpointer；
   * 普通研判不落检查点，避免无意义地累积线程文件。
   */
  threadId?: string;
}

/** 研判被显式停止：已产出的阶段快照保留，不生成决策卡。 */
export class InvestigationStoppedError extends Error {
  constructor(message = '研判已停止') {
    super(message);
    this.name = 'InvestigationStoppedError';
  }
}

const ROLE_ORDER: Array<'regulator' | 'institution' | 'investor'> = ['regulator', 'institution', 'investor'];

const DEFAULT_ACTIONS: Record<'regulator' | 'institution' | 'investor', SubjectAction> = {
  regulator: 'Watch',
  institution: 'Hedge',
  investor: 'Hold',
};

/**
 * 论文与风控轨道编排器。
 *
 * R0–R5 由 LangGraph `StateGraph` 驱动；本类实现图节点（`stageMi` … `stageR5`），
 * `run()` 直接驱动图执行。
 */
export class InvestigationOrchestrator implements PaperGraphHost {
  private readonly gate: PermissionGate;
  private readonly registry: PromptRegistry;
  private paperCheckpointer: JsonlCheckpointSaver | null = null;

  constructor(private readonly deps: OrchestratorDeps) {
    this.gate = new PermissionGate(deps.rolesConfig.roles);
    this.registry = loadRegistry(deps.promptsDir);
  }

  /** 惰性创建：只有显式请求断点续跑时才加载/创建检查点目录。 */
  private getPaperCheckpointer(): JsonlCheckpointSaver {
    this.paperCheckpointer ??= new JsonlCheckpointSaver({
      dir: path.join(this.deps.dataHome, 'agent', 'checkpoints', 'paper'),
    });
    return this.paperCheckpointer;
  }

  /** 角色模板变量：全部来自 roles.json，占位符在组合时强制渲染。 */
  private roleVars(policy: RolePolicy): Record<string, string> {
    const list = (v: unknown) => (Array.isArray(v) ? v.join('、') : String(v ?? ''));
    return {
      objective:
        String(policy.display_name ? `${policy.display_name}：` : '') + list(policy.tool_permissions),
      focus: Array.isArray((policy as unknown as { focus?: string[] }).focus)
        ? ((policy as unknown as { focus?: string[] }).focus as string[]).join('、')
        : '',
      info_permissions: list(policy.info_permissions),
      tool_permissions: list(policy.tool_permissions),
      thresholds: JSON.stringify(policy.thresholds ?? {}),
      decision_loss_weights: JSON.stringify(policy.decision_loss_weights ?? {}),
      forbidden_actions: '',
      output_style: '',
    };
  }

  private emit(
    onEvent: ((ev: RunEvent) => void) | undefined,
    runId: string,
    stage: RunEvent['stage'],
    kind: RunEvent['kind'],
    message: string,
    role?: RoleId,
    detail?: Record<string, unknown>,
  ) {
    onEvent?.({
      ts: new Date().toISOString(),
      run_id: runId,
      stage,
      kind,
      message,
      role,
      detail,
    });
  }

  /** 阶段快照：只带该阶段已确定的产物，缺省字段不补默认值。 */
  private emitSnapshot(
    state: PaperRunState,
    stage: StageSnapshot['stage'],
    extra: Partial<Omit<StageSnapshot, 'run_id' | 'stage' | 'ts'>> = {},
  ): void {
    state.onSnapshot?.({
      run_id: state.runId,
      stage,
      ts: new Date().toISOString(),
      status: 'done',
      ...extra,
    });
  }

  private assertNotAborted(state: PaperRunState): void {
    if (state.abortSignal?.aborted) throw new InvestigationStoppedError();
  }

  async run(input: RunInvestigationInput): Promise<DecisionCard> {
    // 论文轨道由 R0–R5 StateGraph 驱动；编排器只提供阶段节点。
    if (!input.threadId) return runPaperGraph(this, input);
    return runPaperGraph(this, input, {
      checkpointer: this.getPaperCheckpointer(),
      threadId: input.threadId,
    });
  }

  /** MI 节点：外环感知与时点锁定。 */
  async stageMi(state: PaperRunState): Promise<PaperRunState> {
    return runStageMi({ ...this.stageContext(), kernel: this.deps.kernel }, state);
  }

  /** 记忆召回节点（MI / LLR / HLR，强 PIT `available_at <= as_of`）。 */
  async stageMemory(state: PaperRunState): Promise<PaperRunState> {
    return runStageMemory({ ...this.stageContext(), kernel: this.deps.kernel }, state);
  }

  /** R0 节点：三主体并行取证并形成初始风险卡。 */
  async stageR0(state: PaperRunState): Promise<PaperRunState> {
    const { runId, onEvent, mode } = state;
    this.assertNotAborted(state);
    this.emit(onEvent, runId, 'R0', 'stage_start', `启动 R0 独立分析（模式：${mode}，三主体并行）`);

    const baseEvidence = [...state.evidencePool.values()];
    // 三主体并行取证；合并按 ROLE_ORDER 固定顺序，保证证据池与卡片顺序确定。
    const results = await Promise.all(ROLE_ORDER.map((role) => this.runR0Role(state, role, baseEvidence)));

    const evidencePool = new Map(state.evidencePool);
    let permissionViolations = state.permissionViolations;
    const roleCards: RoleRiskCard[] = [];
    for (const result of results) {
      permissionViolations += result.permissionViolations;
      for (const item of result.evidence) evidencePool.set(item.evidence_id, item);
      roleCards.push(result.card);
    }

    this.assertNotAborted(state);
    this.emit(onEvent, runId, 'R0', 'stage_end', '三主体独立风险卡已生成');
    this.emitSnapshot(state, 'R0', {
      role_cards: roleCards,
      summary: `三主体并行完成，共 ${roleCards.reduce((n, c) => n + c.claims.length, 0)} 条主张`,
    });
    return { ...state, roleCards, evidencePool, permissionViolations };
  }

  /** 单个主体的 R0 取证 + 结构化生成；数据缺失如实留空，不补默认值。 */
  private async runR0Role(
    state: PaperRunState,
    role: 'regulator' | 'institution' | 'investor',
    baseEvidence: EvidenceItem[],
  ): Promise<{ card: RoleRiskCard; evidence: EvidenceItem[]; permissionViolations: number }> {
    const { runId, asOf, onEvent, mode, flags, cfsiValue, cfsiPercentile } = state;
    const policy = this.deps.rolesConfig.roles[role] ?? this.deps.rolesConfig.roles.financing;
    const roleStarted = Date.now();
    const roleEvidence: EvidenceItem[] = [...baseEvidence];
    const rolePool = new Map(baseEvidence.map((item) => [item.evidence_id, item]));
    let toolCallsCount = 0;
    let permissionViolations = 0;

    if (!flags.weak_evidence) {
      // 可用工具集从 roles.json 的 tool_permissions 推导（权限单一真源），
      // 再按角色侧重排序取前 4 个。硬编码工具名会导致必然的越权拦截。
      const preferred: Record<string, string[]> = {
        regulator: [
          'risk_measure',
          'systemic_risk',
          'dimension_dispersion',
          'capital_flow',
          'scenario',
          'forecast',
        ],
        institution: ['risk_measure', 'funding_cost', 'capital_flow', 'scenario', 'forecast'],
        investor: [
          'risk_measure',
          'systemic_risk',
          'capital_linkage',
          'capital_flow',
          'scenario',
          'forecast',
        ],
      };
      const permitted = new Set(policy.tool_permissions ?? []);
      const toolsToRun = (preferred[role] ?? [])
        .filter((t) => permitted.has(t))
        .slice(0, 4)
        .concat(permitted.has('knowledge_search') ? ['knowledge_search'] : []);

      for (const toolName of toolsToRun) {
        this.assertNotAborted(state);
        const perm = this.gate.canInvokeTool(mode === 'single' ? 'single' : role, toolName);
        if (!perm.allowed) {
          permissionViolations++;
          this.emit(onEvent, runId, 'R0', 'permission_denied', perm.reason ?? '越权拦截', role);
          continue;
        }
        this.emit(onEvent, runId, 'R0', 'tool_call', `${policy.display_name} 调用 ${toolName}`, role, {
          tool: toolName,
        });
        try {
          const params =
            toolName === 'knowledge_search'
              ? { query: `跨境金融风险 ${policy.display_name}`, top_k: 3, as_of: asOf }
              : { as_of: asOf };
          const inv = await this.deps.kernel.request<{
            evidence?: Omit<EvidenceItem, 'kind'> & {
              data?: {
                results?: Array<{
                  chunk_id: string;
                  text: string;
                  title?: string;
                  source_id?: string;
                  published_at?: string;
                  locator?: string;
                }>;
              };
            };
          }>('tools.invoke', {
            tool: toolName,
            params,
            idempotency_key: `${runId}_${role}_${toolName}`,
          });
          toolCallsCount++;
          // knowledge_search 把命中放在 evidence.data.results（不是顶层 hits）。
          // 若按 tool 证据处理，文本引用就永远进不了证据池，PRD 5.3 的引文溯源失效。
          const kbResults = inv?.evidence?.data?.results;
          if (toolName === 'knowledge_search' && Array.isArray(kbResults)) {
            for (const h of kbResults) {
              const kbId = h.chunk_id || `ev_kb_${crypto.randomBytes(3).toString('hex')}`;
              const item: EvidenceItem = {
                evidence_id: kbId,
                kind: 'kb',
                as_of: asOf,
                title: h.title ?? '知识库文献片段',
                source: h.source_id ?? 'knowledge_base',
                published_at: h.published_at ?? asOf,
                locator: h.locator ?? kbId,
                excerpt: h.text,
              };
              rolePool.set(kbId, item);
              roleEvidence.push(item);
            }
            continue;
          }
          if (inv?.evidence) {
            // 内核的 tools.invoke 证据不含 kind（契约里由编排层赋予语义），
            // 缺失会让 `e.kind === 'tool'` 判断失败，进而误判“无定量支撑”。
            const item: EvidenceItem = { ...inv.evidence, kind: 'tool' };
            rolePool.set(item.evidence_id, item);
            roleEvidence.push(item);
          }
        } catch {
          // 工具单次数据不足不阻断主体，记录在案
        }
      }
    }

    const rolePromptId = role === 'institution' ? 'r0_institution' : `r0_${role}`;
    const roleSystemPrompt = this.registry.compose(rolePromptId, this.roleVars(policy));
    const evidenceSummary = roleEvidence
      .map((e) =>
        e.kind === 'tool'
          ? `[${e.evidence_id}] 工具=${e.tool}, 数值=${e.value ?? 'N/A'} ${e.unit ?? ''}, as_of=${e.as_of}`
          : `[${e.evidence_id}] 来源=${e.source ?? e.kind}, 摘要=${(e.excerpt ?? e.title ?? '').slice(0, 120)}`,
      )
      .join('\n');

    const userPrompt = `分析时点 as_of: ${asOf}\nCFSI压力指数: ${cfsiValue ?? '缺失'}\n可用证据包:\n${evidenceSummary || '（当前无可用证据，请如实写入 limitations，不要编造数字）'}\n\n请严格按 JSON schema 输出你的研判结论，并给出 recommended_action。`;

    let llmOut: Record<string, unknown>;
    let tokensUsed = 0;
    const degraded = false;
    const degradedReason: string | undefined = undefined;

    try {
      const slot =
        role === 'regulator'
          ? 'long_context_causal'
          : role === 'institution'
            ? 'strict_tool_call'
            : 'multimodal_fast';
      const res = await this.deps.router.generateJsonStream({
        slot,
        system: roleSystemPrompt,
        user: userPrompt,
        abortSignal: state.abortSignal,
        onFieldDelta: ({ field, delta }) => {
          state.onRoleStream?.({
            run_id: runId,
            stage: 'R0',
            role,
            field,
            delta,
            ts: new Date().toISOString(),
          });
        },
      });
      // 轨迹留痕：按 (slot, system, user) 录制 LLM 输出，供离线重放。
      this.deps.trajectory?.record('llm', { slot, system: roleSystemPrompt, user: userPrompt }, res.json);
      llmOut = res.json;
      tokensUsed = res.promptTokens + res.completionTokens;
    } catch (err) {
      // 零 Mock 红线：缺失密钥/未授权直接向上抛出，引导用户去设置。
      throw err;
    }

    this.assertNotAborted(state);

    const rawClaims = Array.isArray(llmOut.claims) ? (llmOut.claims as Array<Record<string, unknown>>) : [];
    const acceptedClaims: Claim[] = [];
    let rejectedCount = 0;

    for (let i = 0; i < rawClaims.length; i++) {
      const rc = rawClaims[i];
      const evIds = Array.isArray(rc.evidence_ids) ? rc.evidence_ids.map(String) : [];
      const validIds = evIds.filter((id) => rolePool.has(id));
      if (validIds.length === 0) {
        rejectedCount++;
        this.emit(
          onEvent,
          runId,
          'R0',
          'claim_rejected',
          `${policy.display_name} 1 条无证据草稿主张被拒`,
          role,
        );
        continue;
      }

      const claimType =
        rc.claim_type === 'numeric' || rc.claim_type === 'text' ? rc.claim_type : 'directional';
      let finalVal = typeof rc.value === 'number' ? rc.value : null;
      let finalUnit = typeof rc.unit === 'string' ? rc.unit : null;

      // 工具重算数值强制覆盖
      if (claimType === 'numeric') {
        const toolEv = validIds
          .map((id) => rolePool.get(id))
          .find((e) => e?.kind === 'tool' && typeof e.value === 'number');
        if (!toolEv) {
          rejectedCount++;
          this.emit(
            onEvent,
            runId,
            'R0',
            'claim_rejected',
            `${policy.display_name} 数值主张未绑定工具证据，已拒绝`,
            role,
          );
          continue;
        }
        finalVal = toolEv.value ?? null;
        finalUnit = toolEv.unit ?? finalUnit;
      }

      acceptedClaims.push({
        claim_id: `${role}_c${i + 1}`,
        role,
        claim_type: claimType,
        subject: String(rc.subject ?? '风险指标'),
        text: String(rc.text ?? ''),
        value: finalVal,
        unit: finalUnit,
        direction: (rc.direction as Claim['direction']) ?? null,
        evidence_ids: validIds,
        // 置信度不由 LLM 自评：先占位，R2 结束后按「证据覆盖 + 语义核验」确定性推导。
        confidence: 0,
        status: 'verified',
      });
    }

    const allowedActions = policy.discrete_actions ?? [DEFAULT_ACTIONS[role]];
    const rawAction = String(llmOut.recommended_action ?? DEFAULT_ACTIONS[role]) as SubjectAction;
    const action = allowedActions.includes(rawAction) ? rawAction : DEFAULT_ACTIONS[role];

    const riskLevel = (
      ['low', 'medium', 'high', 'critical'].includes(String(llmOut.risk_level_assessment))
        ? llmOut.risk_level_assessment
        : deriveRiskLevel(cfsiPercentile)
    ) as RiskLevel;

    return {
      permissionViolations,
      evidence: roleEvidence.filter((item) => !baseEvidence.some((b) => b.evidence_id === item.evidence_id)),
      card: {
        role,
        display_name: policy.display_name,
        horizon_days: policy.horizon_days,
        risk_level: riskLevel,
        recommended_action: action,
        action_label_zh: ACTION_ZH[action] ?? action,
        action_rationale: String(llmOut.action_rationale ?? llmOut.headline ?? '基于当前时点可核验证据判定'),
        headline: String(llmOut.headline ?? `${policy.display_name}完成时点研判`),
        claims: acceptedClaims,
        draft_claims_total: rawClaims.length,
        draft_claims_rejected: rejectedCount,
        tool_calls_count: toolCallsCount,
        tokens_used: tokensUsed,
        latency_ms: Date.now() - roleStarted,
        degraded,
        degraded_reason: degradedReason,
      },
    };
  }

  /** R1 节点：显式证据共享——把共享证据包固定下来，供 R2 交叉核验。 */
  async stageR1(state: PaperRunState): Promise<PaperRunState> {
    const { runId, onEvent } = state;
    this.assertNotAborted(state);
    this.emit(onEvent, runId, 'R1', 'stage_start', '汇总证据池，形成共享证据包');
    const sharedEvidence = [...state.evidencePool.values()];
    this.emit(onEvent, runId, 'R1', 'stage_end', `共享证据包 ${sharedEvidence.length} 条`);
    this.emitSnapshot(state, 'R1', {
      shared_evidence: sharedEvidence,
      summary: `共享证据包 ${sharedEvidence.length} 条`,
    });
    return { ...state, sharedEvidence };
  }

  private stageContext() {
    return {
      decisionPort: this.deps.decisionPort,
      rolesConfig: this.deps.rolesConfig,
      dataHome: this.deps.dataHome,
      fingerprint: this.deps.fingerprint,
      emit: this.emit.bind(this),
      emitSnapshot: this.emitSnapshot.bind(this),
      assertNotAborted: this.assertNotAborted.bind(this),
    };
  }

  /** R2 节点：双轨交叉验证（规则 + JEV 语义核验）与 claim 置信度推导。 */
  async stageR2(state: PaperRunState): Promise<PaperRunState> {
    return runStageR2(this.stageContext(), state);
  }

  /** R3 节点：分歧识别（确定性规则优先，注入决策层时由 JEV 精细化分类）。 */
  async stageR3(state: PaperRunState): Promise<PaperRunState> {
    return runStageR3(this.stageContext(), state);
  }

  /** R4 节点：冲突仲裁（仅 collaborative 模式触发主体离散行动修正）。 */
  async stageR4(state: PaperRunState): Promise<PaperRunState> {
    return runStageR4(this.stageContext(), state);
  }

  /** R5 节点：交付核验、FR-05 定量封顶与 FR-11 行动映射损失，产出决策卡。 */
  async stageR5(state: PaperRunState): Promise<PaperRunState> {
    return runStageR5(this.stageContext(), state);
  }
}
