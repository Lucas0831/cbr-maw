import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DERIVED_SERIES, stripDerivedSeries } from './ingest/pipeline.js';


describe('data pipeline: derived-series stripping', () => {
  it('exposes exactly the kernel-derived series', () => {
    // 必须与 services/kernel/src/pit.rs::DERIVED_SERIES 保持一致；
    // 内核以 E_INVALID_PARAMS 拒绝直接写入这些序列。
    expect([...DERIVED_SERIES].sort()).toEqual([
      'market.cn_bond.cgb_index',
      'market.cn_bond.term_spread',
      'market.fx.cnh_cny_gap',
      'market.global.cn_us_spread',
    ]);
  });

  it('removes derived rows and keeps primary rows', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'cbr-pipeline-'));
    const src = path.join(dir, 'obs.jsonl');
    writeFileSync(
      src,
      [
        JSON.stringify({ series_id: 'market.cn_equity.csi300', obs_date: '2024-08-05', value: 1 }),
        JSON.stringify({ series_id: 'market.cn_bond.cgb_index', obs_date: '2024-08-05', value: 2 }),
        JSON.stringify({ series_id: 'market.cn_bond.term_spread', obs_date: '2024-08-05', value: 3 }),
      ].join('\n') + '\n',
      'utf8',
    );
    const dest = path.join(dir, 'staged.ndjson');
    const res = stripDerivedSeries(src, dest);
    expect(res).toEqual({ kept: 1, skipped: 2 });
    const lines = readFileSync(dest, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]).series_id).toBe('market.cn_equity.csi300');
  });

  it('preserves malformed lines for the kernel to reject loudly', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'cbr-pipeline-'));
    const src = path.join(dir, 'bad.jsonl');
    writeFileSync(
      src,
      `${JSON.stringify({ series_id: 'market.global.vix', obs_date: '2024-08-05', value: 1 })}\nnot-json\n`,
      'utf8',
    );
    const dest = path.join(dir, 'staged.ndjson');
    const res = stripDerivedSeries(src, dest);
    // 非法行不被静默丢弃：保留下来交给内核报错，避免“看起来成功但数据缺失”。
    expect(res.kept).toBe(2);
    expect(res.skipped).toBe(0);
    expect(readFileSync(dest, 'utf8')).toContain('not-json');
  });

  it('handles a file containing only derived series', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'cbr-pipeline-'));
    const src = path.join(dir, 'only-derived.jsonl');
    writeFileSync(
      src,
      JSON.stringify({ series_id: 'market.cn_bond.cgb_index', obs_date: '2024-08-05', value: 1 }),
      'utf8',
    );
    const dest = path.join(dir, 'staged.ndjson');
    const res = stripDerivedSeries(src, dest);
    expect(res).toEqual({ kept: 0, skipped: 1 });
    expect(readFileSync(dest, 'utf8')).toBe('');
  });
});
