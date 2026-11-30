import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeCohensKappa,
  computeFleissKappa,
  computeFleissKappaFromRatings,
  computePerClassConfusionBreakdown,
  parseAnnotatorCsv,
  runSystematicDriftAudit,
  triageSingleRecord,
  type AnnotationRow,
} from './auditEngine';

test('Cohen’s Kappa matches exact manual contingency calculation', () => {
  const raterA = [...Array(12).fill('A'), ...Array(8).fill('B')];
  const raterB = [...Array(10).fill('A'), ...Array(2).fill('B'), ...Array(3).fill('A'), ...Array(5).fill('B')];
  const res = computeCohensKappa(raterA, raterB, ['A', 'B']);
  assert.ok(Math.abs(res.observedAgreement - 0.75) < 1e-6);
  assert.ok(Math.abs(res.expectedAgreement - 0.53) < 1e-6);
  assert.ok(Math.abs(res.kappa - 0.22 / 0.47) < 1e-5);
});

test('Fleiss’ Kappa matches classic 1971 10-subject 14-rater benchmark', () => {
  const matrix = [
    [0, 0, 0, 0, 14],
    [0, 2, 6, 4, 2],
    [0, 0, 3, 5, 6],
    [0, 3, 9, 2, 0],
    [2, 2, 8, 1, 1],
    [7, 7, 0, 0, 0],
    [3, 2, 6, 3, 0],
    [2, 5, 3, 2, 2],
    [6, 5, 2, 1, 0],
    [0, 2, 2, 3, 7],
  ];
  const res = computeFleissKappa(matrix, ['c1', 'c2', 'c3', 'c4', 'c5']);
  assert.ok(Math.abs(res.kappa - 0.209931) < 1e-4);
});

test('Irreversible-first defect hierarchy enforces strict rank precedence', () => {
  const row: AnnotationRow = {
    itemId: 'MULTI-1',
    batchId: 'BATCH-204',
    timestamp: '2026-11-29T22:12:00Z',
    edgeCaseTag: 'fast_pan',
    guidelineVersion: 'v2.2_drift',
    ratings: { rater_1: 'motion_blur_focus_failure', rater_2: 'exposure_defect' },
    blurLaplacianVar: 50,
    blockinessScore: 0.72,
    cropEdgeOverflowRatio: 0.30,
    exposureClipPct: 0.40,
  };
  const decision = triageSingleRecord(row);
  assert.equal(decision.primaryDefect, 'motion_blur_focus_failure');
  assert.equal(decision.hierarchyRank, 1);
  assert.equal(decision.recoverable, false);
  assert.deepEqual(decision.coOccurringDefects, [
    'severe_compression_artifact',
    'subject_clipping_crop',
    'exposure_defect',
  ]);
});

test('CSV dataset isolates BATCH-204 taxonomy drift and quality regression', () => {
  const csvPath = path.resolve(process.cwd(), 'data/annotator_labels.csv');
  const csvText = fs.readFileSync(csvPath, 'utf-8');
  const parsed = parseAnnotatorCsv(csvText);
  assert.equal(parsed.rows.length, 60);

  const baselineRatings = parsed.rows
    .filter((r) => r.batchId !== 'BATCH-204')
    .map((r) => parsed.raterNames.map((rn) => r.ratings[rn]));
  const driftRatings = parsed.rows
    .filter((r) => r.batchId === 'BATCH-204')
    .map((r) => parsed.raterNames.map((rn) => r.ratings[rn]));

  const baseFleiss = computeFleissKappaFromRatings(baselineRatings);
  const driftFleiss = computeFleissKappaFromRatings(driftRatings);
  assert.ok(baseFleiss.kappa > 0.80);
  assert.ok(driftFleiss.kappa < 0.65);

  const breakdown = computePerClassConfusionBreakdown(driftRatings);
  assert.ok(breakdown.topConfusedPairs.length > 0);
  const topSet = new Set([breakdown.topConfusedPairs[0].labelA, breakdown.topConfusedPairs[0].labelB]);
  assert.deepEqual(topSet, new Set(['partially_occluded', 'subject_clipping_crop']));

  const audit = runSystematicDriftAudit(parsed.rows, {
    sampleRate: 0.02,
    minAuditItems: 12,
    driftAlertThreshold: 0.35,
  });
  assert.equal(audit.actualSampleSize, 12);
  const b204 = audit.batchSummaries.find((b) => b.batchId === 'BATCH-204');
  assert.ok(b204?.alertTriggered);
});
