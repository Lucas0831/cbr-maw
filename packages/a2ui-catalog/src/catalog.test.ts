import { describe, expect, it } from 'vitest';
import { validateCatalogComponent } from './index.js';

describe('a2ui-catalog', () => {
  it('accepts whitelisted MetricCard with valid props', () => {
    const res = validateCatalogComponent('MetricCard', { label: 'CFSI', value: 1.24 });
    expect(res.ok).toBe(true);
  });

  it('rejects unregistered component fail-closed', () => {
    const res = validateCatalogComponent('ArbitraryHtmlScript', {});
    expect(res.ok).toBe(false);
  });
});
