import { describe, expect, it } from 'vitest';
import { SPACE_META, SPACES } from '../lib/spaces';
import { composeViewContext } from './pageContext';

/**
 * 全空间 ViewContext 覆盖门禁。
 *
 * `composeViewContext` 是 Copilot 与 Cmd+K 共用的结构视图组装器：
 * 每个登记空间都必须产出合法上下文（route / resources / selection / actions），
 * 且动作列表非空——漏登记即测试失败，防止新增空间时忘接 ViewContext。
 */
describe('composeViewContext · full-space coverage gate', () => {
  it('covers every registered space with a valid context and non-empty actions', () => {
    for (const id of SPACES) {
      const ctx = composeViewContext(
        { space: id, title: SPACE_META[id].label, facts: [] },
        { resources: [`space://${id}`] },
        '2024-08-05',
      );
      expect(ctx.space).toBe(id);
      expect(ctx.route).toBe(`/${id}`);
      expect(ctx.as_of).toBe('2024-08-05');
      expect(ctx.resources).toEqual([`space://${id}`]);
      expect(ctx.selection).toBeNull();
      expect(ctx.actions.length).toBeGreaterThan(0);
      expect(ctx.actions).toContain(`ui.navigate.${id}`);
    }
  });

  it('keeps the brainstorm space registered in the shared space table', () => {
    expect(SPACES).toContain('brainstorm');
    expect(SPACE_META.brainstorm.label).toBe('群聊');
  });

  it('passes visible_range through when a view registers it', () => {
    const ctx = composeViewContext(
      { space: 'situation', title: '态势', facts: [] },
      { visible_range: { start: '2024-01-01', end: '2024-08-05' } },
      '2024-08-05',
    );
    expect(ctx.visible_range).toEqual({ start: '2024-01-01', end: '2024-08-05' });
  });

  it('merges page actions into the catalog with their risk and dedupes ids', () => {
    const ctx = composeViewContext(
      { space: 'investigation', title: '研判', facts: [] },
      {},
      '2024-08-05',
      [
        { id: 'page.investigation.start', label: '开始协同研判', risk: 'L1' },
        { id: 'page.investigation.start', label: '重复项', risk: 'L1' },
        { id: 'page.investigation.approve', label: '通过并归档研判', risk: 'L1', enabled: false },
      ],
    );
    const startItem = ctx.action_catalog.find((item) => item.id === 'page.investigation.start');
    const approveItem = ctx.action_catalog.find((item) => item.id === 'page.investigation.approve');
    expect(startItem).toMatchObject({ label: '开始协同研判', risk: 'L1', enabled: true });
    expect(approveItem).toMatchObject({ enabled: false });
    expect(ctx.action_catalog.filter((item) => item.id === 'page.investigation.start')).toHaveLength(1);
    expect(ctx.actions).toContain('page.investigation.start');
  });
});