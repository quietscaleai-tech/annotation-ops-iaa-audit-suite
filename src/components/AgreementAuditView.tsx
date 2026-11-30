import React, { useMemo, useState } from 'react';
import { Upload, RotateCcw, AlertTriangle, CheckCircle2 } from 'lucide-react';
import {
  type AnnotationRow,
  type CohensKappaResult,
  computeCohensKappa,
  computeFleissKappaFromRatings,
  computePerClassConfusionBreakdown,
  type WeightScheme,
} from '../utils/auditEngine';

interface AgreementAuditViewProps {
  rows: AnnotationRow[];
  raterNames: string[];
  isCustomCsv: boolean;
  csvError: string | null;
  onImportCsv: (text: string) => void;
  onResetCsv: () => void;
}

function formatLabel(label: string): string {
  return label.replace(/_/g, ' ');
}

function compactCategoryHeader(cat: string): string {
  const map: Record<string, string> = {
    clean_frame: 'clean',
    exposure_defect: 'exposure',
    motion_blur_focus_failure: 'blur',
    partially_occluded: 'occluded',
    severe_compression_artifact: 'compress',
    subject_clipping_crop: 'clipping',
  };
  return map[cat] ?? (cat.length > 10 ? `${cat.slice(0, 8)}…` : cat);
}

function kappaStatusTone(kappa: number): {
  label: string;
  textClass: string;
} {
  if (kappa >= 0.8) {
    return {
      label: 'Nominal',
      textClass: 'text-emerald-700',
    };
  }
  if (kappa >= 0.65) {
    return {
      label: 'Substantial',
      textClass: 'text-slate-700',
    };
  }
  return {
    label: 'Drift Warning',
    textClass: 'text-amber-700',
  };
}

export const AgreementAuditView: React.FC<AgreementAuditViewProps> = ({
  rows,
  raterNames,
  isCustomCsv,
  csvError,
  onImportCsv,
  onResetCsv,
}) => {
  const [selectedBatch, setSelectedBatch] = useState<string>('ALL');
  const [cohenWeight, setCohenWeight] = useState<WeightScheme>('none');
  const [showCsvPanel, setShowCsvPanel] = useState(false);
  const [csvDraft, setCsvDraft] = useState('');
  const [onlyDisagreements, setOnlyDisagreements] = useState(true);

  const batches = useMemo(
    () => ['ALL', ...Array.from(new Set(rows.map((r) => r.batchId))).sort()],
    [rows]
  );

  const filteredRows = useMemo(
    () => (selectedBatch === 'ALL' ? rows : rows.filter((r) => r.batchId === selectedBatch)),
    [rows, selectedBatch]
  );

  const ratingsByItem = useMemo(
    () => filteredRows.map((row) => raterNames.map((r) => row.ratings[r])),
    [filteredRows, raterNames]
  );

  const fleiss = useMemo(() => {
    if (ratingsByItem.length === 0) return null;
    return computeFleissKappaFromRatings(ratingsByItem);
  }, [ratingsByItem]);

  const breakdown = useMemo(() => {
    if (ratingsByItem.length === 0) return null;
    return computePerClassConfusionBreakdown(ratingsByItem);
  }, [ratingsByItem]);

  const pairwiseMatrix = useMemo(() => {
    if (filteredRows.length === 0 || raterNames.length < 2) return null;
    const allLabels = Array.from(new Set(ratingsByItem.flat())).sort();
    const res: Record<string, Record<string, CohensKappaResult>> = {};
    for (const rA of raterNames) {
      res[rA] = {};
      for (const rB of raterNames) {
        const seqA = filteredRows.map((row) => row.ratings[rA]);
        const seqB = filteredRows.map((row) => row.ratings[rB]);
        res[rA][rB] = computeCohensKappa(seqA, seqB, allLabels, cohenWeight);
      }
    }
    return res;
  }, [filteredRows, raterNames, ratingsByItem, cohenWeight]);

  const meanPairwiseKappa = useMemo(() => {
    if (!pairwiseMatrix) return 0;
    const values: number[] = [];
    for (let i = 0; i < raterNames.length; i += 1) {
      for (let j = i + 1; j < raterNames.length; j += 1) {
        values.push(pairwiseMatrix[raterNames[i]][raterNames[j]].kappa);
      }
    }
    return values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : 0;
  }, [pairwiseMatrix, raterNames]);

  const inspectionRows = useMemo(() => {
    return filteredRows.filter((row) => {
      if (!onlyDisagreements) return true;
      const votes = new Set(raterNames.map((r) => row.ratings[r]));
      return votes.size > 1;
    });
  }, [filteredRows, raterNames, onlyDisagreements]);

  const maxOffDiag = useMemo(() => {
    if (!breakdown) return 1;
    let m = 1;
    for (const c1 of breakdown.categories) {
      for (const c2 of breakdown.categories) {
        if (c1 !== c2) {
          m = Math.max(m, breakdown.pairwiseMatrix[c1][c2]);
        }
      }
    }
    return m;
  }, [breakdown]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportCsv(reader.result);
        setSelectedBatch('ALL');
        setShowCsvPanel(false);
      }
    };
    reader.readAsText(file);
  };

  if (!fleiss || !breakdown || !pairwiseMatrix) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-10 text-center">
        <p className="text-sm text-slate-600 mb-4">No annotation records match the active filter.</p>
        <button
          type="button"
          onClick={() => setSelectedBatch('ALL')}
          className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 transition-colors"
        >
          Show All Batches
        </button>
      </div>
    );
  }

  const tone = kappaStatusTone(fleiss.kappa);
  const topPair = breakdown.topConfusedPairs[0];

  return (
    <div className="space-y-6">
      {/* Workspace Filter & CSV Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Multi-Annotator Agreement & Drift Isolation
          </h1>
          <p className="text-sm text-slate-500 mt-1 tabular-nums">
            {fleiss.subjectCount} items · {fleiss.ratersPerSubject} reviewers ·{' '}
            {isCustomCsv ? 'Custom CSV Dataset' : 'data/annotator_labels.csv'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="Filter by batch"
            className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg"
          >
            {batches.map((batch) => (
              <button
                key={batch}
                type="button"
                onClick={() => setSelectedBatch(batch)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  selectedBatch === batch
                    ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {batch === 'ALL' ? 'All Batches' : batch}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowCsvPanel((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            Load CSV
          </button>

          {isCustomCsv && (
            <button
              type="button"
              onClick={() => {
                onResetCsv();
                setSelectedBatch('ALL');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Reset Sample
            </button>
          )}
        </div>
      </div>

      {/* Expandable CSV Import Drawer */}
      {showCsvPanel && (
        <section
          aria-label="Import custom CSV"
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Import Multi-Rater CSV
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Required columns: <code className="font-mono text-slate-700">rater_1, rater_2, ...</code>{' '}
                Optional: <code className="font-mono text-slate-700">item_id, batch_id, timestamp, edge_case_tag</code>.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md cursor-pointer hover:bg-teal-100 transition-colors">
              <span>Choose CSV File</span>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={handleFileUpload}
                className="sr-only"
              />
            </label>
          </div>

          <textarea
            value={csvDraft}
            onChange={(e) => setCsvDraft(e.target.value)}
            rows={4}
            placeholder="item_id,batch_id,rater_1,rater_2,rater_3&#10;IMG-1,B-1,clean_frame,clean_frame,clean_frame"
            aria-label="Paste CSV content"
            className="w-full font-mono text-xs p-3 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
          />

          {csvError && (
            <p role="alert" className="text-xs font-medium text-red-700">
              {csvError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCsvPanel(false)}
              className="px-3.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                if (!csvDraft.trim()) return;
                onImportCsv(csvDraft);
                setSelectedBatch('ALL');
              }}
              className="px-4 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 transition-colors"
            >
              Run Audit on Pasted CSV
            </button>
          </div>
        </section>
      )}

      {/* 4-Column KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
              Fleiss&apos; Kappa
            </span>
            <span className={`inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap shrink-0 ${tone.textClass}`}>
              {fleiss.kappa < 0.65 ? (
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {tone.label}
            </span>
          </div>
          <div className={`text-3xl font-semibold font-mono tabular-nums mt-2 ${tone.textClass}`}>
            {fleiss.kappa.toFixed(4)}
          </div>
          <p className="text-xs text-slate-500 mt-1.5 font-mono tabular-nums">
            P_obs {(fleiss.meanObservedAgreement * 100).toFixed(1)}% · SE ±{fleiss.standardError.toFixed(4)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <span className="text-xs font-medium text-slate-500">Mean Pairwise Cohen&apos;s Kappa</span>
          <div className="text-3xl font-semibold font-mono tabular-nums text-slate-900 mt-2">
            {meanPairwiseKappa.toFixed(4)}
          </div>
          <p className="text-xs text-slate-500 mt-1.5 tabular-nums">
            {(raterNames.length * (raterNames.length - 1)) / 2} unique reviewer pairs · Weight: {cohenWeight}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <span className="text-xs font-medium text-slate-500">Ambiguity Hotspot Category</span>
          <div className="text-lg font-semibold text-slate-900 mt-2 truncate" title={breakdown.ambiguityHotspotCategory ?? 'None'}>
            {breakdown.ambiguityHotspotCategory ? formatLabel(breakdown.ambiguityHotspotCategory) : 'None'}
          </div>
          <p className="text-xs text-slate-500 mt-2 font-mono tabular-nums">
            {breakdown.ambiguityHotspotCategory
              ? `Category κ = ${breakdown.perClassFleissKappa[breakdown.ambiguityHotspotCategory].toFixed(4)}`
              : 'No active hotspot'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <span className="text-xs font-medium text-slate-500">Top Confused Label Pair</span>
          {topPair ? (
            <>
              <div className="text-sm font-semibold text-slate-900 mt-2 leading-snug">
                {formatLabel(topPair.labelA)} ↔ {formatLabel(topPair.labelB)}
              </div>
              <p className="text-xs text-amber-700 font-medium mt-2 font-mono tabular-nums">
                {topPair.disagreementPairs} pairs ({(topPair.shareOfDisagreements * 100).toFixed(1)}% of all conflicts)
              </p>
            </>
          ) : (
            <div className="text-sm font-semibold text-emerald-700 mt-2">
              Zero inter-rater disagreements
            </div>
          )}
        </div>
      </div>

      {/* Main Analytical Split: Confusion Matrix + Per-Class Breakdown */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Aggregated Pairwise Confusion Matrix
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Off-diagonal counts expose taxonomy boundaries causing reviewer disagreement.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="py-2 pr-2 text-left font-medium text-slate-500">Category</th>
                  {breakdown.categories.map((cat) => (
                    <th
                      key={cat}
                      className="py-2 px-1.5 text-right font-mono font-medium text-slate-600 whitespace-nowrap"
                      title={cat}
                    >
                      {compactCategoryHeader(cat)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {breakdown.categories.map((rowCat) => (
                  <tr key={rowCat} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-3 font-medium text-slate-800 whitespace-nowrap">
                      {formatLabel(rowCat)}
                    </td>
                    {breakdown.categories.map((colCat) => {
                      const val = breakdown.pairwiseMatrix[rowCat][colCat];
                      const isDiag = rowCat === colCat;
                      const ratio = !isDiag && val > 0 ? val / maxOffDiag : 0;
                      const cellBg = isDiag
                        ? 'bg-teal-50 text-teal-900 font-semibold'
                        : ratio > 0.55
                          ? 'bg-red-100 text-red-900 font-semibold'
                          : val > 0
                            ? 'bg-amber-50 text-amber-900'
                            : 'text-slate-400';
                      return (
                        <td
                          key={colCat}
                          className={`py-2.5 px-2 text-right font-mono tabular-nums ${cellBg}`}
                        >
                          {val}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="xl:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Per-Class Fleiss&apos; Kappa & Conflict Ranking
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Categories below <span className="font-mono">0.65</span> require inline visual guideline anchors.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 text-left font-medium">Class</th>
                  <th className="py-2 text-right font-medium">Votes</th>
                  <th className="py-2 text-right font-medium">Agree %</th>
                  <th className="py-2 text-right font-medium">Fleiss κ_j</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {breakdown.categories.map((cat) => {
                  const kj = breakdown.perClassFleissKappa[cat];
                  const agr = breakdown.perClassAgreementRate[cat] * 100;
                  const low = kj < 0.65;
                  return (
                    <tr key={cat}>
                      <td className="py-2 font-medium text-slate-800">{formatLabel(cat)}</td>
                      <td className="py-2 text-right font-mono tabular-nums text-slate-600">
                        {breakdown.perClassSupport[cat]}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums text-slate-600">
                        {agr.toFixed(1)}%
                      </td>
                      <td
                        className={`py-2 text-right font-mono tabular-nums font-semibold ${
                          low ? 'text-red-700' : 'text-slate-900'
                        }`}
                      >
                        {kj.toFixed(4)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="pt-4 border-t border-slate-200">
            <h3 className="text-xs font-semibold text-slate-700 mb-2.5">
              Ranked Confused Label Boundaries
            </h3>
            {breakdown.topConfusedPairs.length === 0 ? (
              <p className="text-xs text-slate-500">No confused label pairs in selected slice.</p>
            ) : (
              <ul className="space-y-2">
                {breakdown.topConfusedPairs.slice(0, 4).map((pair) => (
                  <li
                    key={`${pair.labelA}-${pair.labelB}`}
                    className="flex items-center justify-between gap-3 text-xs py-1.5 border-b border-slate-100 last:border-b-0"
                  >
                    <span className="text-slate-800 font-medium truncate">
                      {formatLabel(pair.labelA)} ↔ {formatLabel(pair.labelB)}
                    </span>
                    <span className="font-mono tabular-nums text-slate-600 shrink-0">
                      {pair.disagreementPairs} pairs ({(pair.shareOfDisagreements * 100).toFixed(1)}%)
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      {/* Pairwise Cohen's Kappa Matrix + Item Disagreement Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-5 bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Pairwise Cohen&apos;s Kappa Matrix
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Isolates reviewer-specific calibration drift vs systemic guideline drift.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
              {(['none', 'linear', 'quadratic'] as WeightScheme[]).map((scheme) => (
                <button
                  key={scheme}
                  type="button"
                  onClick={() => setCohenWeight(scheme)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded capitalize transition-colors ${
                    cohenWeight === scheme
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {scheme}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 text-left font-medium">Reviewer</th>
                  {raterNames.map((r) => (
                    <th key={r} className="py-2 px-2 text-right font-mono font-medium">
                      {r}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {raterNames.map((rA) => (
                  <tr key={rA}>
                    <td className="py-2.5 font-mono font-medium text-slate-800">{rA}</td>
                    {raterNames.map((rB) => {
                      const val = pairwiseMatrix[rA][rB].kappa;
                      const same = rA === rB;
                      return (
                        <td
                          key={rB}
                          className={`py-2.5 px-2 text-right font-mono tabular-nums ${
                            same
                              ? 'text-slate-400'
                              : val < 0.6
                                ? 'text-red-700 font-semibold bg-red-50/70'
                                : val < 0.75
                                  ? 'text-amber-700 font-medium'
                                  : 'text-emerald-700 font-medium'
                          }`}
                        >
                          {val.toFixed(3)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Item-Level Vote Inspector
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                Showing {inspectionRows.length} of {filteredRows.length} items
              </p>
            </div>

            <button
              type="button"
              onClick={() => setOnlyDisagreements((prev) => !prev)}
              className={`px-3 py-1.5 text-xs font-medium border rounded-md transition-colors whitespace-nowrap shrink-0 ${
                onlyDisagreements
                  ? 'bg-teal-50 text-teal-800 border-teal-200'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              {onlyDisagreements ? 'Showing Conflicts Only' : 'Show Conflicts Only'}
            </button>
          </div>

          <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
            <table className="w-full border-collapse text-xs">
              <thead className="sticky top-0 bg-white border-b border-slate-200">
                <tr className="text-slate-500">
                  <th className="py-2 pr-3 text-left font-medium">Item</th>
                  <th className="py-2 px-2 text-left font-medium">Batch / Tag</th>
                  {raterNames.map((r) => (
                    <th key={r} className="py-2 px-2 text-left font-mono font-medium">
                      {r}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {inspectionRows.length === 0 ? (
                  <tr>
                    <td colSpan={2 + raterNames.length} className="py-8 text-center text-slate-500">
                      All items in this batch have unanimous reviewer agreement.
                    </td>
                  </tr>
                ) : (
                  inspectionRows.map((row) => {
                    const votes = raterNames.map((r) => row.ratings[r]);
                    const hasConflict = new Set(votes).size > 1;
                    return (
                      <tr key={row.itemId} className={hasConflict ? 'bg-amber-50/40' : ''}>
                        <td className="py-2 pr-3 font-mono font-medium text-slate-900 whitespace-nowrap">
                          {row.itemId}
                        </td>
                        <td className="py-2 px-2 text-slate-500 whitespace-nowrap">
                          {row.batchId} · {row.edgeCaseTag}
                        </td>
                        {raterNames.map((r) => (
                          <td
                            key={r}
                            className="py-2 px-2 font-mono text-[11px] text-slate-700 whitespace-nowrap"
                          >
                            {row.ratings[r]}
                          </td>
                        ))}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};
