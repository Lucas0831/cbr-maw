import { describe, expect, it } from 'vitest';
import { resolveNavIntent } from './navIntent';

describe('resolveNavIntent · 明确导航意图', () => {
  it('matches a verb plus a unique space label', () => {
    expect(resolveNavIntent('带我去研判')).toBe('ui.navigate.investigation');
    expect(resolveNavIntent('打开资料库')).toBe('ui.navigate.library');
    expect(resolveNavIntent('切到态势')).toBe('ui.navigate.situation');
  });

  it('handles the two named shortcuts', () => {
    expect(resolveNavIntent('回到现在')).toBe('ui.go_now');
    expect(resolveNavIntent('重看新手教程')).toBe('ui.restart_tutorial');
  });

  it('returns null without a leading verb', () => {
    expect(resolveNavIntent('研判')).toBeNull();
    expect(resolveNavIntent('资料库里有什么')).toBeNull();
  });

  it('returns null for ambiguous or unrelated text', () => {
    expect(resolveNavIntent('这个页面有什么用')).toBeNull();
    expect(resolveNavIntent('')).toBeNull();
  });
});
