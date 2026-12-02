import { describe, expect, it } from 'vitest';
import { ALLOWED_CATALOG_COMPONENTS, validateCatalogComponent } from '@cbr-maw/a2ui-catalog';
import { RENDERED_COMPONENTS } from './index.js';

describe('a2ui-react renderer coverage', () => {
  it('renders every whitelisted catalog component', () => {
    // 白名单放行但无渲染器 → 组件静默渲染为空白。
    // 这类缺口比 fail-closed 更难发现，必须由测试锁死。
    const missing = ALLOWED_CATALOG_COMPONENTS.filter((c) => !RENDERED_COMPONENTS.includes(c));
    expect(missing).toEqual([]);
  });

  it('does not claim to render components outside the catalog', () => {
    for (const c of RENDERED_COMPONENTS) {
      expect(ALLOWED_CATALOG_COMPONENTS).toContain(c);
    }
  });

  it('rejects props that do not match the catalog schema', () => {
    const bad = validateCatalogComponent('RiskBadge', { level: 'catastrophic' });
    expect(bad.ok).toBe(false);
  });
});
