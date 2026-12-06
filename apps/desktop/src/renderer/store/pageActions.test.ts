import { afterEach, describe, expect, it } from 'vitest';
import { type PageAction, runPageAction, usePageActionStore } from './pageActions';

afterEach(() => usePageActionStore.getState().setActions([]));

const start: PageAction = {
  id: 'page.investigation.start',
  label: '开始协同研判',
  risk: 'L1',
  run: () => '研判完成：等级 LOW，证据 3 条',
};

describe('page actions registry', () => {
  it('runs a registered action and returns its summary', async () => {
    usePageActionStore.getState().setActions([start]);
    const res = await runPageAction(start.id);
    expect(res.found).toBe(true);
    expect(res.risk).toBe('L1');
    expect(res.result).toContain('研判完成');
  });

  it('reports not found for unknown or disabled actions', async () => {
    usePageActionStore.getState().setActions([{ ...start, enabled: false }]);
    expect((await runPageAction(start.id)).found).toBe(false);
    expect((await runPageAction('page.unknown')).found).toBe(false);
  });

  it('turns a thrown error into the result instead of rejecting', async () => {
    usePageActionStore.getState().setActions([
      {
        ...start,
        id: 'page.investigation.approve',
        run: () => {
          throw new Error('复核失败');
        },
      },
    ]);
    const res = await runPageAction('page.investigation.approve');
    expect(res.found).toBe(true);
    expect(res.result).toBe('复核失败');
  });
});
