import { describe, expect, it } from 'vitest';
import { composeViewContext } from './pageContext';

describe('composeViewContext', () => {
  it('builds a structured ViewContext with resources, selection and actions', () => {
    const ctx = composeViewContext(
      { space: 'investigation', title: '研判 run_123', facts: [] },
      {
        resources: ['run://run_123'],
        selection: { kind: 'evidence', uri: 'ev://ev_1' },
      },
      '2024-08-05T18:00:00+08:00',
    );
    expect(ctx.space).toBe('investigation');
    expect(ctx.route).toBe('/investigation');
    expect(ctx.as_of).toBe('2024-08-05T18:00:00+08:00');
    expect(ctx.resources).toContain('run://run_123');
    expect(ctx.selection?.uri).toBe('ev://ev_1');
    // 动作取自统一命令表（含当前空间导航与固定动作）。
    expect(ctx.actions).toContain('ui.navigate.investigation');
    expect(ctx.actions).toContain('ui.new_investigation');
  });

  it('defaults selection to null and resources to empty when not registered', () => {
    const ctx = composeViewContext({ space: 'library', title: '资料库', facts: [] }, {}, '2024-01-01');
    expect(ctx.selection).toBeNull();
    expect(ctx.resources).toEqual([]);
  });
});
