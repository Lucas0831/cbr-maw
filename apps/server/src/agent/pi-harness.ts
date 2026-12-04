import fs from 'node:fs';
import path from 'node:path';
import type { AgentCitation, AgentToolTrace } from '@cbr-maw/contracts';

/**
 * Pi Agent 外壳。
 *
 * 说明：本项目的模型来自 OpenAI 兼容网关（DEEPSEEK_BASE_URL），该网关
 * 不解析 DeepSeek 原生工具调用标记，交给模型「自己调工具」会输出
 * `<｜｜DSML｜｜...>` 文本。因此这里由本地先做记忆/知识检索，再把证据
 * 交给 Pi 会话完成推理与流式输出；工具轨迹仍然真实上报。
 *
 * Pi 负责：系统提示、多轮会话、上下文压缩/重试、流式事件。
 * 不可用时由调用方回退到内置 ScholarChatAgent。
 */

interface KernelLike {
  request<T>(method: string, params: Record<string, unknown>, timeoutMs?: number): Promise<T>;
}

export interface PiRunHandlers {
  onDelta: (delta: string) => void | Promise<void>;
  onTool: (trace: AgentToolTrace) => void | Promise<void>;
}

export interface PiRunParams {
  sessionId: string;
  question: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  asOf?: string;
  contextNote?: string;
  contextCardSummary?: string;
  signal?: AbortSignal;
  handlers: PiRunHandlers;
}

export interface PiRunResult {
  text: string;
  tools: AgentToolTrace[];
  citations: AgentCitation[];
  tokens: number;
}

export class PiUnavailableError extends Error {}

const SYSTEM_PROMPT = `你是 CBR-MAW 跨境金融风险研究工作台的学者助手。用清晰、严谨的中文回答金融学者的追问。
规则：
1. 只能依据「检索材料」与「当前研判」回答；没有材料时明确说「未检索到」，不要补全常识性数字。
2. 引用时说明来自记忆还是知识库。
3. 结论优先给行动含义，再给证据；不要输出 HTML、JSON 或可执行代码。
4. 不读写文件、不访问网络。
5. 「当前上下文」里的页面事实是用户此刻正在看的内容；回答要接着这些事实说，不要复述整行，也不要编造未提供的数字。

## 结构化展示（可选）
当回答涉及 2 个以上指标、来源或可执行步骤时，可以在正文之后追加一个 openui-lang 代码块；纯文字更清楚时不要加。
格式：
\`\`\`openui-lang
root = Answer([section, sources], "可选标题")
section = Section("关键指标", [m1, m2])
m1 = Metric("CFSI", "64.2", "较上一交易日 +2.1")
m2 = Metric("覆盖", "5/6 维", "跨境资金缺失")
sources = Sources([{title: "跨境资金月报", kind: "kb"}])
\`\`\`
规则：
- 每行一条「名称 = 组件(参数...)」，参数按位置传递，children 用 [引用名]；root 必须是 Answer。
- 可用组件：Answer(children, title?)、Section(title, children, hint?)、Metric(label, value, note?)、Callout(tone: "info"|"warn"|"danger", title, body)、Bullets(items: string[])、Sources(items: {title, kind: "memory"|"kb"|"judgement", detail?})、Steps(items: {label, detail?})、Actions(items: {label, action: "sweep"|"intraday"|"reindex"|"open_situation"|"open_library"|"open_doctor", note?})。
- 正文仍要给出完整结论，代码块只是补充；不要把整段回答只塞进组件。
- 只有用户明确要求执行动作时才使用 Actions；不确定就不要放。`;

interface SessionEntry {
  session: any;
  handlers: PiRunHandlers | null;
  text: string;
  tokens: number;
  turns: number;
  error: string | null;
}

export class PiHarness {
  private readonly dataHome: string;
  private readonly kernel: KernelLike;
  private readonly getApiKey: () => Promise<string | null>;
  private readonly desiredModel: string;
  private module: any = null;
  private ready = false;
  private initError: string | null = null;
  private readonly sessions = new Map<string, SessionEntry>();

  constructor(opts: {
    dataHome: string;
    kernel: KernelLike;
    getApiKey: () => Promise<string | null>;
    model?: string;
  }) {
    this.dataHome = opts.dataHome;
    this.kernel = opts.kernel;
    this.getApiKey = opts.getApiKey;
    this.desiredModel = opts.model ?? 'deepseek-chat';
  }

  /** 运行态探针，Doctor 用真实结果而不是配置猜测。 */
  status() {
    return {
      harness: this.ready ? 'pi' : 'builtin',
      ready: this.ready,
      error: this.initError,
      model: this.desiredModel,
      active_sessions: this.sessions.size,
    };
  }

  async ensureReady(): Promise<boolean> {
    if (this.ready) return true;
    if (this.initError) return false;
    try {
      const modName = '@earendil-works/pi-coding-agent';
      const pi: any = await import(/* @vite-ignore */ modName);
      const apiKey = await this.getApiKey();
      if (!apiKey) throw new Error('未配置模型密钥');

      const home = path.join(this.dataHome, 'agent', 'pi');
      fs.mkdirSync(home, { recursive: true });
      const runtime = await pi.ModelRuntime.create({
        authPath: path.join(home, 'auth.json'),
        refreshOnCreate: false,
      });

      // 不能直接用 Pi 内置的 deepseek provider：密钥属于本项目的网关，
      // 而不是 api.deepseek.com。这里注册一个同源的 openai-completions provider。
      const baseUrl = process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com/v1';
      const providerId = 'cbr';
      runtime.registerProvider(providerId, {
        name: 'CBR Model Gateway',
        baseUrl,
        api: 'openai-completions',
        apiKey,
        models: [
          {
            id: this.desiredModel,
            name: this.desiredModel,
            api: 'openai-completions',
            baseUrl,
            input: ['text'],
            reasoning: false,
            contextWindow: 128_000,
            maxTokens: 8192,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            compat: { supportsStore: false, maxTokensField: 'max_tokens' },
          },
        ],
      });
      await runtime.setRuntimeApiKey(providerId, apiKey);
      const model = runtime.getModel(providerId, this.desiredModel);
      if (!model) throw new Error(`Pi 未注册模型 ${this.desiredModel}`);

      this.module = { pi, runtime, model, home, providerId };
      this.ready = true;
      this.initError = null;
      return true;
    } catch (err) {
      this.initError = err instanceof Error ? err.message : String(err);
      this.ready = false;
      return false;
    }
  }

  private async createEntry(sessionId: string): Promise<SessionEntry> {
    if (!this.module) throw new PiUnavailableError('Pi 未初始化');
    const { pi, model, home } = this.module;
    const cwd = path.join(home, 'workspaces', sessionId);
    fs.mkdirSync(cwd, { recursive: true });

    const settings = pi.SettingsManager.create(cwd, home);
    const loader = new pi.DefaultResourceLoader({
      cwd,
      agentDir: home,
      settingsManager: settings,
      noExtensions: true,
      noSkills: true,
      noPromptTemplates: true,
      noThemes: true,
      noContextFiles: true,
      systemPrompt: SYSTEM_PROMPT,
    });
    await loader.reload?.();

    const { session } = await pi.createAgentSession({
      cwd,
      agentDir: home,
      modelRuntime: this.module.runtime,
      model,
      settingsManager: settings,
      resourceLoader: loader,
      sessionManager: pi.SessionManager.inMemory(cwd),
      // 只用文本推理：工具由本地预检索完成，避免模型输出原生工具标记。
      noTools: 'all',
    });

    const entry: SessionEntry = {
      session,
      handlers: null,
      text: '',
      tokens: 0,
      turns: 0,
      error: null,
    };

    session.subscribe((ev: any) => {
      if (process.env.CBR_PI_DEBUG) {
        console.log('[pi]', ev.type, ev.assistantMessageEvent?.type ?? '', ev.message?.stopReason ?? '');
      }
      if (!entry.handlers) return;
      try {
        if (ev.type === 'message_update') {
          const delta = ev.assistantMessageEvent;
          if (delta?.type === 'text_delta' && typeof delta.delta === 'string') {
            entry.text += delta.delta;
            void entry.handlers.onDelta(delta.delta);
          }
          return;
        }
        if (ev.type === 'message_end' && ev.message?.role === 'assistant') {
          const text = extractText(ev.message);
          if (text) entry.text = text;
          if (ev.message?.errorMessage) entry.error = String(ev.message.errorMessage);
          const usage = ev.message?.usage;
          if (usage && typeof usage.totalTokens === 'number') entry.tokens = usage.totalTokens;
          return;
        }
        if (ev.type === 'agent_end') {
          const usage = (ev.messages ?? [])
            .map((m: any) => m?.usage?.totalTokens)
            .filter((n: unknown): n is number => typeof n === 'number');
          if (usage.length) entry.tokens = usage.reduce((a: number, b: number) => a + b, 0);
        }
      } catch {
        /* 事件消费失败不应中断生成。 */
      }
    });

    this.sessions.set(sessionId, entry);
    return entry;
  }

  /** 本地检索：把记忆与知识片段整理成可引用材料。 */
  private async recall(question: string, asOf: string, handlers: PiRunHandlers) {
    const citations: AgentCitation[] = [];
    const tools: AgentToolTrace[] = [];
    const emit = async (trace: AgentToolTrace) => {
      tools.push(trace);
      await handlers.onTool(trace);
    };

    const memStarted = Date.now();
    try {
      const mem = await this.kernel.request<{ hits?: Array<Record<string, unknown>> }>(
        'memory.search',
        { query: question, as_of: asOf, top_k: 6 },
        20_000,
      );
      const hits = Array.isArray(mem?.hits) ? mem.hits : [];
      for (const hit of hits.slice(0, 6)) {
        citations.push({
          id: String(hit.id ?? `mem_${citations.length}`),
          kind: 'memory',
          title: String(hit.subject ?? hit.kind ?? '记忆条目').slice(0, 60),
          excerpt: String(hit.text ?? '').slice(0, 220) || undefined,
          source: `memory/${String(hit.store ?? 'mi')}`,
          score: typeof hit.score === 'number' ? hit.score : null,
          available_at: typeof hit.available_at === 'string' ? hit.available_at : undefined,
        });
      }
      await emit({
        id: `t_pi_mem`,
        name: 'memory.search',
        label: '记忆召回',
        status: 'ok',
        latency_ms: Date.now() - memStarted,
        summary: hits.length ? `命中 ${hits.length} 条时点前记忆` : '无历史记忆命中',
        detail: { top_k: 6, as_of: asOf },
      });
    } catch (err) {
      await emit({
        id: `t_pi_mem`,
        name: 'memory.search',
        label: '记忆召回',
        status: 'error',
        latency_ms: Date.now() - memStarted,
        summary: err instanceof Error ? err.message : '记忆检索失败',
      });
    }

    const kbStarted = Date.now();
    try {
      const kb = await this.kernel.request<{ hits?: Array<Record<string, unknown>> }>(
        'kb.search',
        { query: question, top_k: 5 },
        20_000,
      );
      const hits = Array.isArray(kb?.hits) ? kb.hits : [];
      for (const hit of hits.slice(0, 5)) {
        citations.push({
          id: String(hit.chunk_id ?? `kb_${citations.length}`),
          kind: 'kb',
          title: String(hit.document_id ?? '知识库片段').slice(0, 60),
          excerpt: String(hit.text ?? '').slice(0, 220) || undefined,
          source: String(hit.source_id ?? 'kb'),
          score: typeof hit.score === 'number' ? hit.score : null,
          available_at: typeof hit.published_at === 'string' ? hit.published_at : undefined,
        });
      }
      await emit({
        id: `t_pi_kb`,
        name: 'kb.search',
        label: '知识库检索',
        status: hits.length ? 'ok' : 'skipped',
        latency_ms: Date.now() - kbStarted,
        summary: hits.length ? `命中 ${hits.length} 个文档片段` : '知识库为空或未建索引',
      });
    } catch (err) {
      await emit({
        id: `t_pi_kb`,
        name: 'kb.search',
        label: '知识库检索',
        status: 'error',
        latency_ms: Date.now() - kbStarted,
        summary: err instanceof Error ? err.message : '知识库检索失败',
      });
    }

    return { citations, tools };
  }

  async run(params: PiRunParams): Promise<PiRunResult> {
    const ok = await this.ensureReady();
    if (!ok) throw new PiUnavailableError(this.initError ?? 'Pi 不可用');

    let entry = this.sessions.get(params.sessionId);
    if (!entry) entry = await this.createEntry(params.sessionId);

    entry.text = '';
    entry.tokens = 0;
    entry.error = null;
    entry.handlers = params.handlers;
    entry.turns += 1;

    const asOf = params.asOf ?? new Date().toISOString();
    const { citations, tools } = await this.recall(params.question, asOf, params.handlers);

    const contextBlock = [
      params.contextNote ? `当前上下文：${params.contextNote}` : '',
      params.contextCardSummary ? `当前研判：${params.contextCardSummary}` : '',
      citations.length
        ? `检索材料：\n${citations
            .map(
              (c, i) =>
                `${i + 1}. [${c.kind === 'memory' ? '记忆' : '知识库'}] ${c.title}：${c.excerpt ?? ''}`,
            )
            .join('\n')
            .slice(0, 6000)}`
        : '检索材料：无（请明确告知未检索到，不要编造）。',
      // 进程重启后 Pi 会话为空，用最近对话补一次上下文，避免答非所问。
      entry.turns === 1 && params.history.length
        ? `此前对话（最近 ${Math.min(params.history.length, 6)} 条）：\n${params.history
            .slice(-6)
            .map((m) => `${m.role === 'user' ? '学者' : '助手'}：${m.content.slice(0, 500)}`)
            .join('\n')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const prompt = `${contextBlock}\n\n用户问题：${params.question}`;

    const onAbort = () => {
      void entry.session.abort();
    };
    params.signal?.addEventListener('abort', onAbort, { once: true });
    try {
      await entry.session.prompt(prompt);
    } finally {
      params.signal?.removeEventListener('abort', onAbort);
      entry.handlers = null;
    }

    if (entry.error) throw new PiUnavailableError(entry.error);
    if (!entry.text.trim()) throw new PiUnavailableError('Pi 没有产生有效回答');

    return {
      text: entry.text,
      tools,
      citations,
      tokens: entry.tokens,
    };
  }

  dispose(sessionId: string) {
    const entry = this.sessions.get(sessionId);
    if (!entry) return;
    try {
      entry.session.dispose();
    } catch {
      /* 已释放 */
    }
    this.sessions.delete(sessionId);
  }

  disposeAll() {
    for (const id of [...this.sessions.keys()]) this.dispose(id);
  }
}

function extractText(message: any): string {
  const content = message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .filter((c: any) => c?.type === 'text' && typeof c.text === 'string')
      .map((c: any) => c.text)
      .join('');
  }
  return '';
}
