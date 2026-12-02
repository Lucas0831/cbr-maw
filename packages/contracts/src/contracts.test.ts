import { describe, expect, it } from 'vitest';
import { TOOL_NAMES, AblationFlagsSchema, RoleIdSchema } from './index.js';

describe('contracts', () => {
  it('exposes all 9 deterministic tools', () => {
    expect(TOOL_NAMES).toHaveLength(9);
    expect(TOOL_NAMES).toContain('dimension_dispersion');
    expect(TOOL_NAMES).toContain('capital_linkage');
  });

  it('supports both institution and financing alias', () => {
    expect(RoleIdSchema.parse('institution')).toBe('institution');
    expect(RoleIdSchema.parse('financing')).toBe('financing');
  });

  it('parses default AblationFlags', () => {
    const flags = AblationFlagsSchema.parse({});
    expect(flags.mode).toBe('collaborative');
    expect(flags.lock_models).toBe(true);
  });
});
