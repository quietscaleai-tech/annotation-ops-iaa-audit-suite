import React, { useMemo, useState } from 'react';
import { RefreshCw, AlertTriangle, CheckCircle2, Search } from 'lucide-react';
import {
  type AnnotationRow,
  DEFAULT_TRIAGE_THRESHOLDS,
  DEFECT_HIERARCHY,
  DEFECT_META,
  type DefectTierId,
  runSystematicDriftAudit,
  triageSingleRecord,
  type TriageThresholds,
} from '../utils/auditEngine';

interface DefectTriageViewProps {
  rows: AnnotationRow[];
}

export const DefectTriageView: React.FC<DefectTriageViewProps> = ({ rows }) => {
  const [thresholds, setThresholds] = useState<TriageThresholds>(DEFAULT_TRIAGE_THRESHOLDS);
  const [sampleRate, setSampleRate] = useState<number>(0.02);
  const [edgeBoost, setEdgeBoost] = useState<number>(1.0);
  const [seed, setSeed] = useState<number>(42);
  const [defectFilter, setDefectFilter] = useState<DefectTierId | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const decisions = useMemo(
    () => rows.map((row) => triageSingleRecord(row, thresholds)),
    [rows, thresholds]
  );

  const defectCounts = useMemo(() => {
    const counts: Record<DefectTierId, number> = {
      motion_blur_focus_failure: 0,
      severe_compression_artifact: 0,
      subject_clipping_crop: 0,
      exposure_defect: 0,
      clean_pass: 0,
    };
    decisions.forEach((d) => {
      counts[d.primaryDefect] += 1;
    });
    return counts;
  }, [decisions]);

  const auditReport = useMemo(() => {
    if (rows.length === 0) return null;
    return runSystematicDriftAudit(rows, {
      sampleRate,
      minAuditItems: Math.min(rows.length, Math.max(12, Math.ceil(rows.length * sampleRate))),
      driftAlertThreshold: 0.35,
      edgeCaseBoostMultiplier: edgeBoost,
      thresholds,
      seed,
    });
  }, [rows, sampleRate, edgeBoost, thresholds, seed]);

  const filteredDecisions = useMemo(() => {
    return decisions.filter((d) => {
      if (defectFilter !== 'ALL' && d.primaryDefect !== defectFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          d.itemId.toLowerCase().includes(q) ||
          d.batchId.toLowerCase().includes(q) ||
          d.edgeCaseTag.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [decisions, defectFilter, searchQuery]);

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Irreversible-First Defect Triage & 2% Drift Audit
          </h1>
          <p className="text-sm text-slate-500 mt-1 tabular-nums">
            {rows.length} assets triaged · Stratified by batch ID, timestamp window, and edge-case risk tags
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setThresholds(DEFAULT_TRIAGE_THRESHOLDS)}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            Reset Thresholds
          </button>
          <button
            type="button"
            onClick={() => setSeed((s) => s + 1)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Re-run 2% Drift Audit
          </button>
        </div>
      </div>

      {/* 4-Tier Irreversible-First Defect Hierarchy */}
      <section aria-label="Irreversible-first defect hierarchy">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-slate-900">
            Irreversible-First Precedence Hierarchy (Ranks 1 → 4)
          </h2>
          <span className="text-xs text-slate-500">
            Co-occurring defects always inherit the highest-severity irreversible rank
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {DEFECT_HIERARCHY.map((tierId) => {
            const meta = DEFECT_META[tierId];
            const count = defectCounts[tierId];
            return (
              <div
                key={tierId}
                className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-semibold text-slate-500">
                      Rank {meta.rank}
                    </span>
                    <span
                      className={`font-medium ${
                        meta.recoverable ? 'text-amber-700' : 'text-red-700'
                      }`}
                    >
                      {meta.recoverable ? 'Recoverable' : 'Irreversible'}
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900 mt-1.5">
                    {meta.label}
                  </h3>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    {meta.rationale}
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                  <span className="font-mono text-slate-600">{meta.disposition}</span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900">
                    {count} flagged
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Threshold Tuning + 2% Stratified Drift Audit Summary */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        <section className="xl:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Telemetry Gate & Audit Parameters
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Adjust sensor thresholds or stratified sampling parameters live.
            </p>
          </div>

          <div className="space-y-3 text-xs">
            <label className="block">
              <div className="flex justify-between font-medium text-slate-700 mb-1">
                <span>Min Laplacian Variance (Blur Gate)</span>
                <span className="font-mono tabular-nums">{thresholds.minLaplacianVar}</span>
              </div>
              <input
                type="range"
                min={60}
                max={180}
                step={5}
                value={thresholds.minLaplacianVar}
                onChange={(e) =>
                  setThresholds((t) => ({ ...t, minLaplacianVar: Number(e.target.value) }))
                }
                className="w-full accent-teal-700"
              />
            </label>

            <label className="block">
              <div className="flex justify-between font-medium text-slate-700 mb-1">
                <span>Max Blockiness Score (Codec)</span>
                <span className="font-mono tabular-nums">{thresholds.maxBlockinessScore.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={0.7}
                step={0.02}
                value={thresholds.maxBlockinessScore}
                onChange={(e) =>
                  setThresholds((t) => ({ ...t, maxBlockinessScore: Number(e.target.value) }))
                }
                className="w-full accent-teal-700"
              />
            </label>

            <label className="block">
              <div className="flex justify-between font-medium text-slate-700 mb-1">
                <span>Max Subject Edge Overflow</span>
                <span className="font-mono tabular-nums">
                  {(thresholds.maxCropOverflowRatio * 100).toFixed(0)}%
                </span>
              </div>
              <input
                type="range"
                min={0.05}
                max={0.30}
                step={0.01}
                value={thresholds.maxCropOverflowRatio}
                onChange={(e) =>
                  setThresholds((t) => ({ ...t, maxCropOverflowRatio: Number(e.target.value) }))
                }
                className="w-full accent-teal-700"
              />
            </label>

            <label className="block">
              <div className="flex justify-between font-medium text-slate-700 mb-1">
                <span>Max Exposure Clipping</span>
                <span className="font-mono tabular-nums">
                  {(thresholds.maxExposureClipPct * 100).toFixed(0)}%
                </span>
              </div>
              <input
                type="range"
                min={0.10}
                max={0.35}
                step={0.01}
                value={thresholds.maxExposureClipPct}
                onChange={(e) =>
                  setThresholds((t) => ({ ...t, maxExposureClipPct: Number(e.target.value) }))
                }
                className="w-full accent-teal-700"
              />
            </label>

            <div className="pt-3 border-t border-slate-100 grid grid-cols-2 gap-3">
              <label className="block">
                <span className="block font-medium text-slate-700 mb-1">Audit Rate</span>
                <select
                  value={sampleRate}
                  onChange={(e) => setSampleRate(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md font-mono"
                >
                  <option value={0.02}>2% (Standard)</option>
                  <option value={0.05}>5% (Elevated)</option>
                  <option value={0.10}>10% (Deep QA)</option>
                </select>
              </label>

              <label className="block">
                <span className="block font-medium text-slate-700 mb-1">Stratum Weight</span>
                <select
                  value={edgeBoost}
                  onChange={(e) => setEdgeBoost(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md font-mono"
                >
                  <option value={1}>1.0x Metadata</option>
                  <option value={2.5}>2.5x High-Risk</option>
                  <option value={0.4}>Uniform-Like</option>
                </select>
              </label>
            </div>
          </div>
        </section>

        <section className="xl:col-span-8 bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Systematic Drift Audit — Batch Health Matrix
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                {auditReport
                  ? `Sampled ${auditReport.actualSampleSize} / ${auditReport.totalDatasetSize} items · Overall sampled defect rate ${(auditReport.overallSampledDefectRate * 100).toFixed(1)}% · Seed #${seed}`
                  : ''}
              </p>
            </div>
          </div>

          {auditReport && (
            <>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 text-left font-medium">Batch ID</th>
                      <th className="py-2 text-right font-medium">Population</th>
                      <th className="py-2 text-right font-medium">Audit Sample</th>
                      <th className="py-2 text-right font-medium">Defect Rate</th>
                      <th className="py-2 text-right font-medium">Irreversible %</th>
                      <th className="py-2 pl-4 text-left font-medium">Dominant Defect</th>
                      <th className="py-2 text-right font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {auditReport.batchSummaries.map((b) => (
                      <tr key={b.batchId} className={b.alertTriggered ? 'bg-red-50/40' : ''}>
                        <td className="py-2.5 font-mono font-semibold text-slate-900">{b.batchId}</td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-slate-600">
                          {b.totalItems}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-slate-900 font-medium">
                          {b.sampledItems}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-slate-900">
                          {(b.sampledDefectRate * 100).toFixed(1)}%
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-slate-700">
                          {(b.irreversibleDefectRate * 100).toFixed(1)}%
                        </td>
                        <td className="py-2.5 pl-4 font-mono text-[11px] text-slate-700">
                          {b.dominantDefect}
                        </td>
                        <td className="py-2.5 text-right whitespace-nowrap">
                          {b.alertTriggered ? (
                            <span className="inline-flex items-center gap-1 text-red-700 font-semibold">
                              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                              Drift Alert
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              Nominal
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {auditReport.driftAlerts.length > 0 && (
                <div className="mt-4 pt-3 border-t border-slate-200 space-y-1">
                  {auditReport.driftAlerts.map((alertMsg) => (
                    <p key={alertMsg} className="text-xs font-mono text-red-700">
                      {alertMsg}
                    </p>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {/* Triaged Asset Table */}
      <section className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-4">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg">
            {(['ALL', ...DEFECT_HIERARCHY, 'clean_pass'] as const).map((tier) => {
              const shortLabel: Record<DefectTierId | 'ALL', string> = {
                ALL: 'All Tiers',
                motion_blur_focus_failure: 'Motion Blur',
                severe_compression_artifact: 'Compression',
                subject_clipping_crop: 'Clipping',
                exposure_defect: 'Exposure',
                clean_pass: 'Clean Pass',
              };
              return (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setDefectFilter(tier)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    defectFilter === tier
                      ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {shortLabel[tier]}
                </button>
              );
            })}
          </div>

          <div className="relative w-full md:w-64">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter item ID, batch, or tag..."
              aria-label="Filter triaged assets"
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
        </div>

        <div className="overflow-x-auto max-h-[360px] overflow-y-auto">
          <table className="w-full border-collapse text-xs">
            <thead className="sticky top-0 bg-white border-b border-slate-200">
              <tr className="text-slate-500">
                <th className="py-2 pr-3 text-left font-medium">Item ID</th>
                <th className="py-2 px-2 text-left font-medium">Batch / Tag</th>
                <th className="py-2 px-2 text-left font-medium">Primary Defect</th>
                <th className="py-2 px-2 text-left font-medium">Co-occurring</th>
                <th className="py-2 px-2 text-left font-medium">Disposition</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredDecisions.map((d) => (
                <tr key={d.itemId} className="hover:bg-slate-50/70">
                  <td className="py-2.5 pr-3 font-mono font-medium text-slate-900 whitespace-nowrap">
                    {d.itemId}
                  </td>
                  <td className="py-2.5 px-2 text-slate-600 whitespace-nowrap">
                    {d.batchId} · {d.edgeCaseTag}
                  </td>
                  <td className="py-2.5 px-2 whitespace-nowrap">
                    <span
                      className={`font-medium ${
                        d.primaryDefect === 'clean_pass'
                          ? 'text-emerald-700'
                          : d.recoverable
                            ? 'text-amber-700'
                            : 'text-red-700'
                      }`}
                    >
                      {DEFECT_META[d.primaryDefect].label}
                    </span>
                    <span className="text-slate-400 font-mono ml-1.5">
                      (R{d.hierarchyRank === 99 ? '—' : d.hierarchyRank})
                    </span>
                  </td>
                  <td className="py-2.5 px-2 font-mono text-[11px] text-slate-500">
                    {d.coOccurringDefects.length > 0 ? d.coOccurringDefects.join(', ') : 'None'}
                  </td>
                  <td className="py-2.5 px-2 font-mono text-[11px] text-slate-800 whitespace-nowrap">
                    {d.disposition}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
