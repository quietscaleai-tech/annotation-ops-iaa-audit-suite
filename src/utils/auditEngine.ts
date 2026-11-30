export type WeightScheme = 'none' | 'linear' | 'quadratic';

export interface CohensKappaResult {
  kappa: number;
  observedAgreement: number;
  expectedAgreement: number;
  sampleCount: number;
  labels: string[];
  confusionMatrix: number[][];
  interpretation: string;
}

export interface FleissKappaResult {
  kappa: number;
  meanObservedAgreement: number;
  expectedChanceAgreement: number;
  subjectCount: number;
  ratersPerSubject: number;
  categories: string[];
  categoryProportions: Record<string, number>;
  perCategoryKappa: Record<string, number>;
  standardError: number;
  interpretation: string;
}

export interface ConfusionPair {
  labelA: string;
  labelB: string;
  disagreementPairs: number;
  shareOfDisagreements: number;
}

export interface PerClassBreakdown {
  categories: string[];
  pairwiseMatrix: Record<string, Record<string, number>>;
  perClassSupport: Record<string, number>;
  perClassAgreementRate: Record<string, number>;
  perClassFleissKappa: Record<string, number>;
  topConfusedPairs: ConfusionPair[];
  ambiguityHotspotCategory: string | null;
}

export interface AnnotationRow {
  itemId: string;
  batchId: string;
  timestamp: string;
  edgeCaseTag: string;
  guidelineVersion: string;
  ratings: Record<string, string>;
  blurLaplacianVar: number;
  blockinessScore: number;
  cropEdgeOverflowRatio: number;
  exposureClipPct: number;
}

export type DefectTierId =
  | 'motion_blur_focus_failure'
  | 'severe_compression_artifact'
  | 'subject_clipping_crop'
  | 'exposure_defect'
  | 'clean_pass';

export interface TriageThresholds {
  minLaplacianVar: number;
  maxBlockinessScore: number;
  maxCropOverflowRatio: number;
  maxExposureClipPct: number;
}

export const DEFAULT_TRIAGE_THRESHOLDS: TriageThresholds = {
  minLaplacianVar: 115,
  maxBlockinessScore: 0.42,
  maxCropOverflowRatio: 0.14,
  maxExposureClipPct: 0.18,
};

export const DEFECT_HIERARCHY: readonly DefectTierId[] = [
  'motion_blur_focus_failure',
  'severe_compression_artifact',
  'subject_clipping_crop',
  'exposure_defect',
];

export const DEFECT_META: Record<
  DefectTierId,
  { rank: number; label: string; recoverable: boolean; disposition: string; rationale: string }
> = {
  motion_blur_focus_failure: {
    rank: 1,
    label: 'Motion Blur / Focus Failure',
    recoverable: false,
    disposition: 'QUARANTINE_REJECT',
    rationale: 'Optical focus loss or motion smear destroys edge geometry irreversibly.',
  },
  severe_compression_artifact: {
    rank: 2,
    label: 'Severe Compression Artifacts',
    recoverable: false,
    disposition: 'QUARANTINE_REJECT',
    rationale: 'Macroblocking and chroma collapse corrupt fine texture beyond recovery.',
  },
  subject_clipping_crop: {
    rank: 3,
    label: 'Subject-Clipping Crop',
    recoverable: false,
    disposition: 'RECAPTURE_OR_REFRAME',
    rationale: 'Truncated primary subject boundaries cannot be inferred reliably downstream.',
  },
  exposure_defect: {
    rank: 4,
    label: 'Exposure Defect',
    recoverable: true,
    disposition: 'REVIEW_OR_RECOVER',
    rationale: 'Over/under-exposure can often be rescued via RAW tone-mapping or targeted review.',
  },
  clean_pass: {
    rank: 99,
    label: 'Clean Pass',
    recoverable: true,
    disposition: 'FAST_TRACK_ACCEPT',
    rationale: 'All telemetry metrics within nominal acceptance thresholds.',
  },
};

export interface TriageDecision {
  itemId: string;
  batchId: string;
  timestamp: string;
  edgeCaseTag: string;
  primaryDefect: DefectTierId;
  hierarchyRank: number;
  coOccurringDefects: DefectTierId[];
  recoverable: boolean;
  disposition: string;
}

export interface BatchDriftSummary {
  batchId: string;
  totalItems: number;
  sampledItems: number;
  sampledDefectCount: number;
  sampledDefectRate: number;
  irreversibleDefectRate: number;
  alertTriggered: boolean;
  dominantDefect: DefectTierId;
}

export interface AuditReport {
  totalDatasetSize: number;
  targetSampleRate: number;
  actualSampleSize: number;
  stratumCounts: Record<string, number>;
  stratumSampleAllocations: Record<string, number>;
  sampledDecisions: TriageDecision[];
  batchSummaries: BatchDriftSummary[];
  driftAlerts: string[];
  overallSampledDefectRate: number;
}

const DEFAULT_EDGE_CASE_WEIGHTS: Record<string, number> = {
  standard: 1.0,
  nominal: 1.0,
  low_light: 2.4,
  fast_pan: 2.8,
  legacy_encoder: 2.5,
  occlusion_heavy: 2.2,
  night_shift: 2.6,
  wide_angle_edge: 2.0,
};

export function interpretKappa(kappa: number): string {
  if (kappa < 0) return 'Poor (Below Chance)';
  if (kappa <= 0.2) return 'Slight';
  if (kappa <= 0.4) return 'Fair';
  if (kappa <= 0.6) return 'Moderate';
  if (kappa <= 0.8) return 'Substantial';
  return 'Almost Perfect';
}

export function parseAnnotatorCsv(csvText: string): {
  raterNames: string[];
  rows: AnnotationRow[];
} {
  const lines = csvText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length < 2) {
    throw new Error('CSV must include a header row and at least one data row.');
  }

  const headers = lines[0].split(',').map((h) => h.trim());
  const raterNames = headers.filter((h) => h.startsWith('rater_'));
  if (raterNames.length < 2) {
    throw new Error('CSV header must contain at least two rater_* columns.');
  }

  const idxOf = (col: string): number => headers.indexOf(col);
  const rows: AnnotationRow[] = [];

  for (let i = 1; i < lines.length; i += 1) {
    const cells = lines[i].split(',').map((c) => c.trim());
    if (cells.length !== headers.length) {
      throw new Error(`Row ${i + 1} column count (${cells.length}) does not match header (${headers.length}).`);
    }
    const ratings: Record<string, string> = {};
    for (const rater of raterNames) {
      ratings[rater] = cells[idxOf(rater)];
    }

    const numOr = (col: string, fallback: number): number => {
      const idx = idxOf(col);
      if (idx === -1) return fallback;
      const val = Number.parseFloat(cells[idx]);
      return Number.isFinite(val) ? val : fallback;
    };

    rows.push({
      itemId: idxOf('item_id') !== -1 ? cells[idxOf('item_id')] : `ITEM-${i}`,
      batchId: idxOf('batch_id') !== -1 ? cells[idxOf('batch_id')] : 'BATCH-001',
      timestamp: idxOf('timestamp') !== -1 ? cells[idxOf('timestamp')] : '2026-11-29T12:00:00Z',
      edgeCaseTag: idxOf('edge_case_tag') !== -1 ? cells[idxOf('edge_case_tag')] : 'standard',
      guidelineVersion: idxOf('guideline_version') !== -1 ? cells[idxOf('guideline_version')] : 'v2.1',
      ratings,
      blurLaplacianVar: numOr('blur_laplacian_var', 220),
      blockinessScore: numOr('blockiness_score', 0.1),
      cropEdgeOverflowRatio: numOr('crop_edge_overflow_ratio', 0.02),
      exposureClipPct: numOr('exposure_clip_pct', 0.03),
    });
  }

  return { raterNames, rows };
}

export function computeCohensKappa(
  raterA: string[],
  raterB: string[],
  labels?: string[],
  weights: WeightScheme = 'none'
): CohensKappaResult {
  if (raterA.length !== raterB.length) {
    throw new Error('Rater label arrays must have equal length.');
  }
  const n = raterA.length;
  if (n === 0) {
    throw new Error('Cannot compute Cohen’s Kappa on empty label arrays.');
  }

  const observedSet = new Set<string>([...raterA, ...raterB]);
  const categories = labels ? Array.from(new Set(labels)) : Array.from(observedSet).sort();
  const k = categories.length;
  const idxMap = new Map<string, number>();
  categories.forEach((c, idx) => idxMap.set(c, idx));

  const matrix = Array.from({ length: k }, () => Array<number>(k).fill(0));
  for (let i = 0; i < n; i += 1) {
    const rowIdx = idxMap.get(raterA[i]);
    const colIdx = idxMap.get(raterB[i]);
    if (rowIdx === undefined || colIdx === undefined) {
      throw new Error(`Label outside category list: ${raterA[i]} / ${raterB[i]}`);
    }
    matrix[rowIdx][colIdx] += 1;
  }

  const rowTotals = matrix.map((row) => row.reduce((a, b) => a + b, 0));
  const colTotals = Array.from({ length: k }, (_, c) =>
    matrix.reduce((sum, row) => sum + row[c], 0)
  );

  let observedAgreement = 0;
  let expectedAgreement = 0;

  if (weights === 'none' || k === 1) {
    let diag = 0;
    let expSum = 0;
    for (let i = 0; i < k; i += 1) {
      diag += matrix[i][i];
      expSum += rowTotals[i] * colTotals[i];
    }
    observedAgreement = diag / n;
    expectedAgreement = expSum / (n * n);
  } else {
    const denom = k - 1;
    let dObs = 0;
    let dExp = 0;
    for (let i = 0; i < k; i += 1) {
      for (let j = 0; j < k; j += 1) {
        const diff = Math.abs(i - j) / denom;
        const w = weights === 'linear' ? diff : diff * diff;
        dObs += w * matrix[i][j];
        dExp += w * rowTotals[i] * colTotals[j];
      }
    }
    observedAgreement = 1 - dObs / n;
    expectedAgreement = 1 - dExp / (n * n);
  }

  const denomKappa = 1 - expectedAgreement;
  const rawKappa =
    Math.abs(denomKappa) < 1e-12
      ? Math.abs(observedAgreement - 1) < 1e-12
        ? 1
        : 0
      : (observedAgreement - expectedAgreement) / denomKappa;
  const kappa = Math.max(-1, Math.min(1, rawKappa));

  return {
    kappa: Number(kappa.toFixed(6)),
    observedAgreement: Number(observedAgreement.toFixed(6)),
    expectedAgreement: Number(expectedAgreement.toFixed(6)),
    sampleCount: n,
    labels: categories,
    confusionMatrix: matrix,
    interpretation: interpretKappa(kappa),
  };
}

export function computeFleissKappa(
  countMatrix: number[][],
  categories?: string[]
): FleissKappaResult {
  const nSubjects = countMatrix.length;
  if (nSubjects === 0) {
    throw new Error('Count matrix cannot be empty.');
  }
  const k = countMatrix[0].length;
  if (k === 0) {
    throw new Error('Count matrix must have at least one category.');
  }

  const ratersPerSubject = countMatrix[0].reduce((a, b) => a + b, 0);
  if (ratersPerSubject < 2) {
    throw new Error('Fleiss’ Kappa requires at least 2 raters per subject.');
  }

  for (let i = 0; i < nSubjects; i += 1) {
    if (countMatrix[i].length !== k) {
      throw new Error(`Row ${i} does not match ${k} categories.`);
    }
    const rowSum = countMatrix[i].reduce((a, b) => a + b, 0);
    if (rowSum !== ratersPerSubject) {
      throw new Error('All subjects must have identical rater counts.');
    }
  }

  const catNames = categories ?? Array.from({ length: k }, (_, idx) => `class_${idx}`);
  const totalAssignments = nSubjects * ratersPerSubject;

  const pJ = Array.from({ length: k }, (_, j) => {
    const colSum = countMatrix.reduce((acc, row) => acc + row[j], 0);
    return colSum / totalAssignments;
  });
  const pE = pJ.reduce((acc, p) => acc + p * p, 0);

  const pairDenom = ratersPerSubject * (ratersPerSubject - 1);
  let pBarSum = 0;
  for (let i = 0; i < nSubjects; i += 1) {
    const sumSq = countMatrix[i].reduce((acc, c) => acc + c * c, 0);
    pBarSum += (sumSq - ratersPerSubject) / pairDenom;
  }
  const pBar = pBarSum / nSubjects;

  const denomKappa = 1 - pE;
  const rawKappa =
    Math.abs(denomKappa) < 1e-12
      ? Math.abs(pBar - 1) < 1e-12
        ? 1
        : 0
      : (pBar - pE) / denomKappa;
  const kappa = Math.max(-1, Math.min(1, rawKappa));

  const perCategoryKappa: Record<string, number> = {};
  const categoryProportions: Record<string, number> = {};

  catNames.forEach((cat, j) => {
    const prop = pJ[j];
    categoryProportions[cat] = Number(prop.toFixed(6));
    if (prop < 1e-12 || 1 - prop < 1e-12) {
      perCategoryKappa[cat] = Math.abs(pBar - 1) < 1e-12 ? 1 : 0;
      return;
    }
    const sumSqJ = countMatrix.reduce((acc, row) => acc + row[j] * row[j], 0);
    const numJ = nSubjects * ratersPerSubject * ratersPerSubject * prop - sumSqJ;
    const denJ = nSubjects * ratersPerSubject * (ratersPerSubject - 1) * prop * (1 - prop);
    const kj = Math.max(-1, Math.min(1, 1 - numJ / denJ));
    perCategoryKappa[cat] = Number(kj.toFixed(6));
  });

  let se = 0;
  if (Math.abs(denomKappa) >= 1e-12) {
    const sumSq = pJ.reduce((a, p) => a + p * p, 0);
    const sumCu = pJ.reduce((a, p) => a + p * p * p, 0);
    const numVar = sumSq - (2 * ratersPerSubject - 3) * sumSq * sumSq + 2 * (ratersPerSubject - 2) * sumCu;
    const variance = Math.max(
      0,
      (2 / (nSubjects * ratersPerSubject * (ratersPerSubject - 1))) * (numVar / (denomKappa * denomKappa))
    );
    se = Math.sqrt(variance);
  }

  return {
    kappa: Number(kappa.toFixed(6)),
    meanObservedAgreement: Number(pBar.toFixed(6)),
    expectedChanceAgreement: Number(pE.toFixed(6)),
    subjectCount: nSubjects,
    ratersPerSubject,
    categories: catNames,
    categoryProportions,
    perCategoryKappa,
    standardError: Number(se.toFixed(6)),
    interpretation: interpretKappa(kappa),
  };
}

export function computeFleissKappaFromRatings(
  ratingsByItem: string[][],
  categories?: string[]
): FleissKappaResult {
  if (ratingsByItem.length === 0) {
    throw new Error('ratingsByItem cannot be empty.');
  }
  const resolved =
    categories ??
    Array.from(new Set(ratingsByItem.flat())).sort();
  const idxMap = new Map<string, number>();
  resolved.forEach((c, idx) => idxMap.set(c, idx));

  const matrix = ratingsByItem.map((itemLabels) => {
    const counts = Array<number>(resolved.length).fill(0);
    for (const label of itemLabels) {
      const idx = idxMap.get(label);
      if (idx === undefined) throw new Error(`Unknown label: ${label}`);
      counts[idx] += 1;
    }
    return counts;
  });

  return computeFleissKappa(matrix, resolved);
}

export function computePerClassConfusionBreakdown(
  ratingsByItem: string[][],
  categories?: string[]
): PerClassBreakdown {
  if (ratingsByItem.length === 0) {
    throw new Error('ratingsByItem cannot be empty.');
  }
  const resolved =
    categories ?? Array.from(new Set(ratingsByItem.flat())).sort();
  const fleiss = computeFleissKappaFromRatings(ratingsByItem, resolved);

  const pairwiseMatrix: Record<string, Record<string, number>> = {};
  const perClassSupport: Record<string, number> = {};
  const agreePairsByClass: Record<string, number> = {};
  const totalPairsByClass: Record<string, number> = {};

  for (const c1 of resolved) {
    pairwiseMatrix[c1] = {};
    perClassSupport[c1] = 0;
    agreePairsByClass[c1] = 0;
    totalPairsByClass[c1] = 0;
    for (const c2 of resolved) {
      pairwiseMatrix[c1][c2] = 0;
    }
  }

  const pairCounts = new Map<string, number>();
  let totalDisagreements = 0;

  for (const labels of ratingsByItem) {
    for (const label of labels) {
      perClassSupport[label] += 1;
    }
    for (let i = 0; i < labels.length; i += 1) {
      for (let j = i + 1; j < labels.length; j += 1) {
        const la = labels[i];
        const lb = labels[j];
        if (la === lb) {
          pairwiseMatrix[la][la] += 2;
          agreePairsByClass[la] += 1;
          totalPairsByClass[la] += 1;
        } else {
          pairwiseMatrix[la][lb] += 1;
          pairwiseMatrix[lb][la] += 1;
          totalPairsByClass[la] += 1;
          totalPairsByClass[lb] += 1;
          const [a, b] = la < lb ? [la, lb] : [lb, la];
          const key = `${a}|||${b}`;
          pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
          totalDisagreements += 1;
        }
      }
    }
  }

  const perClassAgreementRate: Record<string, number> = {};
  for (const cat of resolved) {
    const denom = totalPairsByClass[cat];
    perClassAgreementRate[cat] =
      denom > 0 ? Number((agreePairsByClass[cat] / denom).toFixed(6)) : 1;
  }

  const topConfusedPairs: ConfusionPair[] = Array.from(pairCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([key, count]) => {
      const [labelA, labelB] = key.split('|||');
      return {
        labelA,
        labelB,
        disagreementPairs: count,
        shareOfDisagreements:
          totalDisagreements > 0 ? Number((count / totalDisagreements).toFixed(6)) : 0,
      };
    });

  const observedCats = resolved.filter((c) => perClassSupport[c] > 0);
  let hotspot: string | null = null;
  if (observedCats.length > 0) {
    hotspot = observedCats.reduce((lowest, cur) =>
      fleiss.perCategoryKappa[cur] < fleiss.perCategoryKappa[lowest] ? cur : lowest
    );
  }

  return {
    categories: resolved,
    pairwiseMatrix,
    perClassSupport,
    perClassAgreementRate,
    perClassFleissKappa: fleiss.perCategoryKappa,
    topConfusedPairs,
    ambiguityHotspotCategory: hotspot,
  };
}

export function triageSingleRecord(
  record: AnnotationRow,
  thresholds: TriageThresholds = DEFAULT_TRIAGE_THRESHOLDS
): TriageDecision {
  const detected = new Set<DefectTierId>();
  if (record.blurLaplacianVar < thresholds.minLaplacianVar) {
    detected.add('motion_blur_focus_failure');
  }
  if (record.blockinessScore > thresholds.maxBlockinessScore) {
    detected.add('severe_compression_artifact');
  }
  if (record.cropEdgeOverflowRatio > thresholds.maxCropOverflowRatio) {
    detected.add('subject_clipping_crop');
  }
  if (record.exposureClipPct > thresholds.maxExposureClipPct) {
    detected.add('exposure_defect');
  }

  const ordered = DEFECT_HIERARCHY.filter((tier) => detected.has(tier));
  const primaryDefect: DefectTierId = ordered.length > 0 ? ordered[0] : 'clean_pass';
  const coOccurringDefects = ordered.slice(1);
  const meta = DEFECT_META[primaryDefect];

  return {
    itemId: record.itemId,
    batchId: record.batchId,
    timestamp: record.timestamp,
    edgeCaseTag: record.edgeCaseTag,
    primaryDefect,
    hierarchyRank: meta.rank,
    coOccurringDefects,
    recoverable: meta.recoverable,
    disposition: meta.disposition,
  };
}

function timestampBucket(ts: string): string {
  const trimmed = ts.trim();
  if (trimmed.length >= 13 && trimmed.includes('T')) return trimmed.slice(0, 13);
  if (trimmed.length >= 10) return trimmed.slice(0, 10);
  return trimmed || 'unknown';
}

function seededPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function runSystematicDriftAudit(
  records: AnnotationRow[],
  options: {
    sampleRate?: number;
    minAuditItems?: number;
    driftAlertThreshold?: number;
    edgeCaseBoostMultiplier?: number;
    thresholds?: TriageThresholds;
    seed?: number;
  } = {}
): AuditReport {
  if (records.length === 0) {
    throw new Error('Cannot run systematic drift audit on empty dataset.');
  }
  const sampleRate = options.sampleRate ?? 0.02;
  const minAuditItems = options.minAuditItems ?? 12;
  const driftAlertThreshold = options.driftAlertThreshold ?? 0.35;
  const edgeMultiplier = options.edgeCaseBoostMultiplier ?? 1.0;
  const thresholds = options.thresholds ?? DEFAULT_TRIAGE_THRESHOLDS;
  const seed = options.seed ?? 42;

  const totalN = records.length;
  const targetSamples = Math.min(totalN, Math.max(minAuditItems, Math.ceil(totalN * sampleRate)));

  const buckets = Array.from(new Set(records.map((r) => timestampBucket(r.timestamp)))).sort();
  const strataMap = new Map<string, AnnotationRow[]>();
  const stratumWeights: Record<string, number> = {};

  for (const rec of records) {
    const bucket = timestampBucket(rec.timestamp);
    const tag = rec.edgeCaseTag || 'standard';
    const key = `${rec.batchId}|${bucket}|${tag}`;
    const list = strataMap.get(key) ?? [];
    list.push(rec);
    strataMap.set(key, list);

    if (stratumWeights[key] === undefined) {
      const baseTagWeight = DEFAULT_EDGE_CASE_WEIGHTS[tag] ?? 1.5;
      const effectiveTagWeight =
        tag === 'standard' || tag === 'nominal' ? baseTagWeight : baseTagWeight * edgeMultiplier;
      const recencyPos = buckets.length <= 1 ? 0 : buckets.indexOf(bucket) / (buckets.length - 1);
      const recencyWeight = 1.0 + 0.6 * recencyPos;
      stratumWeights[key] = effectiveTagWeight * recencyWeight;
    }
  }

  const stratumCounts: Record<string, number> = {};
  const weightedScores: Record<string, number> = {};
  let totalScore = 0;
  for (const [key, list] of strataMap.entries()) {
    stratumCounts[key] = list.length;
    const score = list.length * stratumWeights[key];
    weightedScores[key] = score;
    totalScore += score;
  }

  const allocations: Record<string, number> = {};
  const remainders: Array<{ rem: number; weight: number; key: string }> = [];
  let allocatedSum = 0;

  for (const [key, size] of Object.entries(stratumCounts)) {
    const exactQuota = totalScore > 0 ? (weightedScores[key] / totalScore) * targetSamples : 0;
    const floored = Math.min(size, Math.floor(exactQuota));
    allocations[key] = floored;
    allocatedSum += floored;
    remainders.push({ rem: exactQuota - floored, weight: stratumWeights[key], key });
  }

  remainders.sort((a, b) => (b.rem !== a.rem ? b.rem - a.rem : b.weight - a.weight));
  let remaining = targetSamples - allocatedSum;
  while (remaining > 0) {
    let progressed = false;
    for (const item of remainders) {
      if (remaining === 0) break;
      if (allocations[item.key] < stratumCounts[item.key]) {
        allocations[item.key] += 1;
        remaining -= 1;
        progressed = true;
      }
    }
    if (!progressed) break;
  }

  const rng = seededPrng(seed);
  const sampledDecisions: TriageDecision[] = [];
  for (const key of Array.from(strataMap.keys()).sort()) {
    const kAlloc = allocations[key];
    if (kAlloc <= 0) continue;
    const pool = [...(strataMap.get(key) ?? [])].sort((a, b) =>
      a.timestamp !== b.timestamp ? a.timestamp.localeCompare(b.timestamp) : a.itemId.localeCompare(b.itemId)
    );
    if (kAlloc >= pool.length) {
      pool.forEach((rec) => sampledDecisions.push(triageSingleRecord(rec, thresholds)));
    } else {
      const indices = pool.map((_, idx) => idx);
      for (let i = indices.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rng() * (i + 1));
        [indices[i], indices[j]] = [indices[j], indices[i]];
      }
      indices.slice(0, kAlloc).forEach((idx) =>
        sampledDecisions.push(triageSingleRecord(pool[idx], thresholds))
      );
    }
  }

  const batchTotals: Record<string, number> = {};
  for (const rec of records) {
    batchTotals[rec.batchId] = (batchTotals[rec.batchId] ?? 0) + 1;
  }
  const decisionsByBatch: Record<string, TriageDecision[]> = {};
  for (const dec of sampledDecisions) {
    decisionsByBatch[dec.batchId] = decisionsByBatch[dec.batchId] ?? [];
    decisionsByBatch[dec.batchId].push(dec);
  }

  const batchSummaries: BatchDriftSummary[] = [];
  const driftAlerts: string[] = [];

  for (const batchId of Object.keys(batchTotals).sort()) {
    const batchDecs = decisionsByBatch[batchId] ?? [];
    const sampledItems = batchDecs.length;
    const defects = batchDecs.filter((d) => d.primaryDefect !== 'clean_pass');
    const irrCount = defects.filter((d) => !d.recoverable).length;
    const defectRate = sampledItems > 0 ? defects.length / sampledItems : 0;
    const irrRate = sampledItems > 0 ? irrCount / sampledItems : 0;
    const alertTriggered = sampledItems > 0 && defectRate >= driftAlertThreshold;

    let dominantDefect: DefectTierId = 'clean_pass';
    if (defects.length > 0) {
      const counts = new Map<DefectTierId, number>();
      defects.forEach((d) => counts.set(d.primaryDefect, (counts.get(d.primaryDefect) ?? 0) + 1));
      dominantDefect = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0][0];
    }

    if (alertTriggered) {
      driftAlerts.push(
        `DRIFT_ALERT [${batchId}]: ${(defectRate * 100).toFixed(1)}% sampled defect rate (${dominantDefect})`
      );
    }

    batchSummaries.push({
      batchId,
      totalItems: batchTotals[batchId],
      sampledItems,
      sampledDefectCount: defects.length,
      sampledDefectRate: Number(defectRate.toFixed(6)),
      irreversibleDefectRate: Number(irrRate.toFixed(6)),
      alertTriggered,
      dominantDefect,
    });
  }

  const overallDefects = sampledDecisions.filter((d) => d.primaryDefect !== 'clean_pass').length;
  const overallRate = sampledDecisions.length > 0 ? overallDefects / sampledDecisions.length : 0;

  return {
    totalDatasetSize: totalN,
    targetSampleRate: sampleRate,
    actualSampleSize: sampledDecisions.length,
    stratumCounts,
    stratumSampleAllocations: allocations,
    sampledDecisions,
    batchSummaries,
    driftAlerts,
    overallSampledDefectRate: Number(overallRate.toFixed(6)),
  };
}
