import fs from 'node:fs';
import path from 'node:path';
import type { DecisionCard } from '@cbr-maw/contracts';
import { AblationFlagsSchema } from '@cbr-maw/contracts';
import { evaluateCards } from '../evaluation/gates.js';
import {
  type ExperimentReport,
  exportExperimentReport,
  runAblationExperiment,
} from '../experiments/runner.js';
import { parseOfflineFeaturePack } from '../multimodal/adapter.js';
import type { CoreRuntime } from '../runtime/context.js';
import { computeMediaToneSeries } from './mediatone.js';
import { evaluateMoeExperts } from './moe-experts.js';
import { computeHlrWeightUpdate } from './reflection.js';
import { semanticize8Dimensions } from './semanticize.js';

export async function runAndStoreExperiment(
  runtime: CoreRuntime,
  input: {
    preset: 'P1' | 'P2' | 'P3';
    arms: Array<'single' | 'independent' | 'collaborative'>;
    weak_evidence: boolean;
    enable_mi_memory: boolean;
    lock_models: boolean;
    dates: string[];
  },
): Promise<ExperimentReport> {
  const flagsBase = AblationFlagsSchema.parse({
    weak_evidence: input.weak_evidence,
    enable_mi_memory: input.enable_mi_memory,
    lock_models: input.lock_models,
  });
  const report = await runAblationExperiment({
    config: {
      preset: input.preset,
      arms: input.arms,
      weak_evidence: input.weak_evidence,
      enable_mi_memory: input.enable_mi_memory,
      lock_models: input.lock_models,
      dates: input.dates,
    },
    runArm: async (mode, date, weakEvidence) =>
      runtime.orchestrator.run({
        asOf: date.length > 10 ? date : `${date}T18:00:00+08:00`,
        flags: { ...flagsBase, mode, weak_evidence: weakEvidence },
      }),
  });
  runtime.experimentStore.set(report.experiment_id, report);
  return report;
}

export function listStoredExperiments(runtime: CoreRuntime): ExperimentReport[] {
  return [...runtime.experimentStore.values()].reverse();
}

export function exportStoredExperiment(
  runtime: CoreRuntime,
  id: string,
  format: 'md' | 'csv' | 'latex' = 'md',
): string | null {
  const rep = runtime.experimentStore.get(id);
  if (!rep) return null;
  return exportExperimentReport(rep, format);
}

export function evaluateStoredTraceGates(runtime: CoreRuntime, runId?: string) {
  const tracesDir = path.join(runtime.dataHome, 'traces');
  const cards: DecisionCard[] = [];
  if (runId) {
    const p = path.join(tracesDir, `${runId}.json`);
    if (fs.existsSync(p)) {
      cards.push(JSON.parse(fs.readFileSync(p, 'utf8')) as DecisionCard);
    }
  } else if (fs.existsSync(tracesDir)) {
    const files = fs
      .readdirSync(tracesDir)
      .filter((f) => f.startsWith('run_') && f.endsWith('.json') && !f.endsWith('.snapshots.json'))
      .sort()
      .reverse()
      .slice(0, 50);
    for (const f of files) {
      try {
        cards.push(JSON.parse(fs.readFileSync(path.join(tracesDir, f), 'utf8')) as DecisionCard);
      } catch {
        /* 损坏 trace 跳过 */
      }
    }
  }
  return evaluateCards(cards);
}

export function getMediaTonePreview(runtime: CoreRuntime, agg: 'mean' | 'weighted' | 'median' = 'mean') {
  const docsPath = path.join(runtime.repoRoot, 'data/campaigns/jpy-carry-2024/docs.jsonl');
  const docs: Array<{ date: string; text: string }> = [];
  if (fs.existsSync(docsPath)) {
    for (const line of fs.readFileSync(docsPath, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      const d = JSON.parse(line) as { publish_time?: string; title?: string; body?: string };
      docs.push({
        date: String(d.publish_time ?? '').slice(0, 10),
        text: `${d.title ?? ''} ${d.body ?? ''}`,
      });
    }
  }
  return computeMediaToneSeries(docs, agg);
}

export function previewMoeAndSemantic(input: {
  authorityScore?: number | null;
  sentimentScore?: number | null;
  activityScore?: number | null;
  divergenceScore?: number | null;
}) {
  const moe = evaluateMoeExperts({
    authorityScore: input.authorityScore ?? 0.72,
    sentimentScore: input.sentimentScore ?? 0.64,
    activityScore: input.activityScore ?? 0.51,
    divergenceScore: input.divergenceScore ?? 0.68,
  });
  const semantic8d = semanticize8Dimensions({
    text_formality: input.authorityScore ?? 0.72,
    audio_sentiment: input.sentimentScore ?? null,
    image_sentiment: null,
    video_persuasiveness: null,
    text_image_sentiment: input.sentimentScore ?? 0.64,
    text_video_credibility: null,
    image_video_activity: input.activityScore ?? 0.51,
    multimodal_state_score: moe.weighted_score,
  });
  return { moe, semantic8d };
}

export function runReflectionPreview(input: {
  caseId?: string;
  oldWeight?: number;
  predictedProb?: number;
  realizedHighStress?: boolean;
}) {
  return computeHlrWeightUpdate({
    caseId: input.caseId ?? 'case_2020_covid',
    oldWeight: input.oldWeight ?? 1.0,
    predictedProb: input.predictedProb ?? 0.82,
    realizedHighStress: input.realizedHighStress ?? true,
  });
}

export function importMultimodalPack(input: {
  rawJson: string;
  modality: 'audio' | 'image' | 'video';
  asOf?: string;
}) {
  return parseOfflineFeaturePack(input.rawJson, input.modality, input.asOf ?? new Date().toISOString());
}
