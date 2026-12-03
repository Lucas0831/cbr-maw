/**
 * 侧舱与全屏工作台共用「当前会话」。
 *
 * 只保存一个会话 id：用户从侧舱展开到全屏时，看到的是同一段对话，
 * 而不是两个互不相干的历史。真正的消息在服务端，这里不缓存内容。
 */
const KEY = 'cbr_active_agent_session';

export function readActiveAgentSession(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function writeActiveAgentSession(id: string | null) {
  try {
    if (id) localStorage.setItem(KEY, id);
    else localStorage.removeItem(KEY);
  } catch {
    /* 隐私模式下不可写，不影响当前进程内状态。 */
  }
}
