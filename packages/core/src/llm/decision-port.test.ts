import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createDecisionPort, interpretChoice } from './decision-port.js';
import type { SecretStore } from '../secrets/secret-store.js';

class NoKeyStore implements SecretStore {
  async get(): Promise<string | null> {
    return null;
  }
  async set(): Promise<void> {}
  async delete(): Promise<void> {}
}

describe('decision port', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cbr-jev-'));

  it('returns refusal (not confirmed) when the JEV key is missing', async () => {
    const port = createDecisionPort({
      secrets: new NoKeyStore(),
      cacheDir: path.join(tmp, 'cache'),
      tracePath: path.join(tmp, 'trace.jsonl'),
    });
    const res = await port.decide({
      state: 'CFSI=1.2',
      questions: {
        verdict: { type: 'choice', criteria: { confirmed: 'a', refuted: 'b', uncertain: 'c' } },
      },
    });
    expect(res.answers.verdict).toEqual({ type: 'refusal' });
    const interpreted = interpretChoice(res.answers.verdict);
    expect(interpreted.undecided).toBe(true);
    expect(interpreted.choice).toBeNull();
    expect(fs.existsSync(path.join(tmp, 'trace.jsonl'))).toBe(true);
  });

  it('treats low-confidence choices as undecided', () => {
    const low = interpretChoice({
      type: 'choice',
      choice: 'confirmed',
      probabilities: { confirmed: 0.4, refuted: 0.35, uncertain: 0.25 },
    });
    expect(low.undecided).toBe(true);

    const high = interpretChoice({
      type: 'choice',
      choice: 'confirmed',
      probabilities: { confirmed: 0.9, refuted: 0.05, uncertain: 0.05 },
    });
    expect(high.undecided).toBe(false);
    expect(high.choice).toBe('confirmed');
  });

  it('treats refusal answers as undecided', () => {
    expect(interpretChoice({ type: 'refusal' }).undecided).toBe(true);
    expect(interpretChoice(undefined).undecided).toBe(true);
  });
});
