import { describe, expect, it } from 'vitest';
import { describeEnvState, extractUiFlags, parseCbrEnv } from './env.js';

describe('env schema & sanitization', () => {
  it('parses defaults and ignores empty strings', () => {
    const env = parseCbrEnv({ CBR_WELCOME: '', CBR_DATA_HOME: '  ' });
    expect(env.CBR_WELCOME).toBe('auto');
    expect(env.CBR_DATA_HOME).toBeUndefined();
    expect(env.CBR_IPC_SOCKET).toBe('auto');
  });

  it('extracts sanitized uiFlags without leaking secrets', () => {
    const env = parseCbrEnv({
      CBR_WELCOME: 'force',
      CBR_WELCOME_STEP: 'model',
      CBR_SPACE: 'investigation',
      CBR_LLM_MODE: 'replay',
      CBR_NON_INTERACTIVE: '1',
      DEEPSEEK_API_KEY: 'sk-super-secret-value-1234',
    });
    const flags = extractUiFlags(env);
    expect(flags.welcome).toBe('force');
    expect(flags.welcomeStep).toBe('model');
    expect(flags.space).toBe('investigation');
    expect(flags.llmMode).toBe('replay');
    expect(flags.nonInteractive).toBe(true);
    expect(JSON.stringify(flags)).not.toContain('sk-super-secret');
  });

  it('masks secret env previews in diagnostic output', () => {
    const env = parseCbrEnv({
      DEEPSEEK_API_KEY: 'sk-1234567890abcd',
      CBR_SPACE: 'situation',
    });
    const list = describeEnvState(env);
    const secret = list.find((item) => item.key === 'DEEPSEEK_API_KEY');
    const space = list.find((item) => item.key === 'CBR_SPACE');
    expect(secret?.isSet).toBe(true);
    expect(secret?.preview).toBe('sk-****abcd');
    expect(space?.preview).toBe('situation');
  });
});
