import React, { useState } from 'react';
import { AlertOctagon, ArrowRight } from 'lucide-react';

export const CaseStudiesView: React.FC = () => {
  const [anchorPhase, setAnchorPhase] = useState<'before' | 'after'>('after');
  const [selectedRevision, setSelectedRevision] = useState<'v2.2' | 'v1.8_superseded'>('v2.2');

  return (
    <div className="space-y-10">
      <div className="pb-4 border-b border-slate-200">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Operational Case Studies & Guideline Visual Anchors
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Field playbooks from <code className="font-mono text-slate-700">case_studies/taxonomy_drift_resolution.md</code>
        </p>
      </div>

      {/* Case Study 1: Flat layout using whitespace & hairline borders (no nested cards-within-cards) */}
      <section className="space-y-5 pb-8 border-b border-slate-200">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-teal-700">
              Case Study 01 · Fleiss&apos; Kappa Recovery (0.84 → 0.61 → 0.87)
            </p>
            <h2 className="text-lg font-semibold text-slate-900 mt-1">
              Resolving Occlusion vs. Subject-Clipping Ambiguity with Inline UI Visual Anchors
            </h2>
          </div>

          <div
            role="group"
            aria-label="Visual anchor state"
            className="flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg self-start"
          >
            <button
              type="button"
              onClick={() => setAnchorPhase('before')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                anchorPhase === 'before'
                  ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Before (κ = 0.61)
            </button>
            <button
              type="button"
              onClick={() => setAnchorPhase('after')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                anchorPhase === 'after'
                  ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              After Visual Anchor (κ = 0.87)
            </button>
          </div>
        </div>

        <p className="text-sm text-slate-600 leading-relaxed max-w-3xl">
          Confusion matrix diagnostics isolated 49.2% of all inter-rater conflicts to frames where a foreground
          subject stood behind an occluder while also being truncated at the right image border. Embedding
          deterministic visual anchors and the &gt;14% edge-overflow precedence rule inside the labeling tooltip
          restored Fleiss&apos; Kappa to 0.87 within one sprint.
        </p>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch pt-1">
          {/* Interactive Inline UI Visual Anchor Specimen */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5">
            <div className="flex items-center justify-between text-xs mb-4">
              <span className="font-semibold text-slate-800">
                {anchorPhase === 'before'
                  ? 'Legacy Text-Only Tooltip (Ambiguous)'
                  : 'Production Inline Visual Anchor Card'}
              </span>
              <span
                className={`font-mono font-semibold ${
                  anchorPhase === 'before' ? 'text-amber-700' : 'text-emerald-700'
                }`}
              >
                {anchorPhase === 'before' ? 'Fleiss κ = 0.61' : 'Fleiss κ = 0.87'}
              </span>
            </div>

            {anchorPhase === 'before' ? (
              <div className="space-y-3 text-xs bg-slate-50 rounded-md p-4">
                <div className="pb-2.5 border-b border-slate-200">
                  <span className="font-mono font-semibold text-slate-800">[2] partially_occluded</span>
                  <p className="text-slate-600 mt-1">
                    Subject is partially hidden by another foreground object.
                  </p>
                </div>
                <div>
                  <span className="font-mono font-semibold text-slate-800">[3] subject_clipping_crop</span>
                  <p className="text-slate-600 mt-1">
                    Subject is cut off by the edge of the image frame.
                  </p>
                </div>
                <p className="text-amber-800 bg-amber-50 rounded p-2.5 font-medium">
                  Failure mode: No precedence rule when a subject is both occluded by a barrier AND clipped at the edge.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="bg-slate-50 rounded-md p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-semibold text-red-700">subject_clipping_crop</span>
                    <span className="font-mono text-[11px] text-slate-500">Rank 3</span>
                  </div>
                  <svg viewBox="0 0 220 110" className="w-full h-24 bg-slate-900 rounded" role="img" aria-label="Diagram showing subject bbox overflowing right frame border by more than 14 percent">
                    <rect x="6" y="6" width="208" height="98" fill="none" stroke="#64748B" strokeWidth="1.5" strokeDasharray="4 3" />
                    <rect x="24" y="62" width="76" height="36" rx="2" fill="#334155" />
                    <text x="62" y="84" textAnchor="middle" fill="#CBD5E1" fontSize="9" fontFamily="JetBrains Mono">Barrier</text>
                    <rect x="164" y="20" width="46" height="78" fill="#DC2626" fillOpacity="0.28" stroke="#F87171" strokeWidth="1.5" />
                    <line x1="214" y1="6" x2="214" y2="104" stroke="#F59E0B" strokeWidth="2.5" />
                    <text x="186" y="15" textAnchor="middle" fill="#FCA5A5" fontSize="8" fontFamily="JetBrains Mono">&gt;14% clipped</text>
                  </svg>
                  <p className="text-[11px] text-slate-600 leading-snug">
                    Frame border cuts primary subject (&gt;14% estimated bbox outside edge). <strong>Wins over occlusion.</strong>
                  </p>
                </div>

                <div className="bg-slate-50 rounded-md p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-semibold text-teal-800">partially_occluded</span>
                    <span className="font-mono text-[11px] text-slate-500">Taxonomy</span>
                  </div>
                  <svg viewBox="0 0 220 110" className="w-full h-24 bg-slate-900 rounded" role="img" aria-label="Diagram showing subject fully inside frame bounds behind barrier">
                    <rect x="6" y="6" width="208" height="98" fill="none" stroke="#64748B" strokeWidth="1.5" strokeDasharray="4 3" />
                    <rect x="86" y="22" width="48" height="72" fill="#0D9488" fillOpacity="0.32" stroke="#2DD4BF" strokeWidth="1.5" />
                    <rect x="52" y="56" width="74" height="40" rx="2" fill="#334155" />
                    <text x="89" y="80" textAnchor="middle" fill="#CBD5E1" fontSize="9" fontFamily="JetBrains Mono">Barrier</text>
                    <text x="110" y="16" textAnchor="middle" fill="#5EEAD4" fontSize="8" fontFamily="JetBrains Mono">All 4 bounds inside</text>
                  </svg>
                  <p className="text-[11px] text-slate-600 leading-snug">
                    All 4 subject bounds remain inside frame; &ge;15% area blocked by foreground object.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Outcome Metrics */}
          <div className="lg:col-span-5 flex flex-col justify-between bg-white border border-slate-200 rounded-lg p-5">
            <h3 className="text-sm font-semibold text-slate-900">Measured Remediation Impact</h3>
            <dl className="divide-y divide-slate-100 text-xs mt-3">
              <div className="py-3 flex justify-between">
                <dt className="text-slate-500">Pre-Intervention Fleiss&apos; Kappa</dt>
                <dd className="font-mono font-semibold text-amber-700 tabular-nums">0.61 (Moderate)</dd>
              </div>
              <div className="py-3 flex justify-between">
                <dt className="text-slate-500">Post-Anchor Fleiss&apos; Kappa</dt>
                <dd className="font-mono font-semibold text-emerald-700 tabular-nums">0.87 (Almost Perfect)</dd>
              </div>
              <div className="py-3 flex justify-between">
                <dt className="text-slate-500">Occlusion ↔ Clipping Conflict Share</dt>
                <dd className="font-mono font-semibold text-slate-900 tabular-nums">49.2% → 6.8%</dd>
              </div>
              <div className="py-3 flex justify-between">
                <dt className="text-slate-500">Adjudication Tickets Saved</dt>
                <dd className="font-mono font-semibold text-slate-900 tabular-nums">~3,100 / week</dd>
              </div>
            </dl>
          </div>
        </div>
      </section>

      {/* Case Study 2 & Case Study 3 */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-stretch">
        <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div>
            <p className="text-xs font-medium text-teal-700">
              Case Study 02 · 50,000-Image 6-Hour SLA
            </p>
            <h2 className="text-lg font-semibold text-slate-900 mt-1">
              Embedding Similarity Clustering + High-Confidence Fast-Tracking
            </h2>
          </div>

          <p className="text-sm text-slate-600 leading-relaxed">
            With 12 reviewers capped at 15,840 manual checks in 6 hours, triaging 50,000 raw robotics
            frames required automated irreversible gating followed by cosine-similarity clustering
            (<span className="font-mono">τ = 0.93</span>) and medoid verification.
          </p>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 text-left font-medium">Pipeline Stage</th>
                  <th className="py-2 text-right font-medium">Images</th>
                  <th className="py-2 text-right font-medium">Human QA</th>
                  <th className="py-2 text-right font-medium">Elapsed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                <tr>
                  <td className="py-2 font-sans text-slate-800">1. Irreversible Pre-Filter</td>
                  <td className="py-2 text-right text-slate-700">6,840</td>
                  <td className="py-2 text-right text-slate-500">0</td>
                  <td className="py-2 text-right text-slate-700">18m</td>
                </tr>
                <tr>
                  <td className="py-2 font-sans text-slate-800">2. Medoid Cluster Fast-Track</td>
                  <td className="py-2 text-right text-slate-700">29,400</td>
                  <td className="py-2 text-right text-slate-700">2,960</td>
                  <td className="py-2 text-right text-slate-700">1h 40m</td>
                </tr>
                <tr>
                  <td className="py-2 font-sans text-slate-800">3. Borderline Human Queue</td>
                  <td className="py-2 text-right text-slate-700">13,760</td>
                  <td className="py-2 text-right text-slate-700">10,800</td>
                  <td className="py-2 text-right text-slate-700">3h 10m</td>
                </tr>
                <tr>
                  <td className="py-2 font-sans text-slate-800">4. 2% Stratified Drift Audit</td>
                  <td className="py-2 text-right text-slate-500">1,000 QA</td>
                  <td className="py-2 text-right text-slate-700">1,000</td>
                  <td className="py-2 text-right text-slate-700">35m</td>
                </tr>
                <tr className="font-semibold text-slate-900 bg-slate-50">
                  <td className="py-2 font-sans">Total Delivered (99.2% Precision)</td>
                  <td className="py-2 text-right">50,000</td>
                  <td className="py-2 text-right">14,760</td>
                  <td className="py-2 text-right text-emerald-700">5h 43m</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-teal-700">
                Case Study 03 · Versioned Governance
              </p>
              <h2 className="text-lg font-semibold text-slate-900 mt-1">
                Archival Headers & Versioned Changelog Enforcement
              </h2>
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg">
              <button
                type="button"
                onClick={() => setSelectedRevision('v1.8_superseded')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  selectedRevision === 'v1.8_superseded'
                    ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                v1.8 Archived
              </button>
              <button
                type="button"
                onClick={() => setSelectedRevision('v2.2')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  selectedRevision === 'v2.2'
                    ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                v2.2 Active
              </button>
            </div>
          </div>

          {selectedRevision === 'v1.8_superseded' ? (
            <div className="bg-red-50 rounded-md p-4 space-y-2">
              <div className="flex items-center gap-2 text-red-800 font-semibold text-xs">
                <AlertOctagon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>SUPERSEDED - DO NOT USE</span>
              </div>
              <p className="text-xs text-red-900 leading-relaxed">
                Document <code className="font-mono">v1.8_occlusions_addendum</code> was retired on
                2026-10-12. Batches submitted under <code className="font-mono">guideline_version &lt; v2.2</code>{' '}
                fail automated ingestion checks.
              </p>
              <button
                type="button"
                onClick={() => setSelectedRevision('v2.2')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-red-800 hover:underline pt-1"
              >
                <span>Open canonical v2.2 spec</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="bg-slate-50 rounded-md p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between font-mono text-slate-800 font-semibold">
                <span>Canonical Spec: taxonomy-spec v2.2</span>
                <span className="text-emerald-700">Active · Cross-Vendor κ = 0.85</span>
              </div>
              <ul className="space-y-1.5 text-slate-600">
                <li>
                  <strong className="font-mono text-slate-800">v2.2</strong> (2026-11-29): Added inline UI visual anchors and &gt;14% frame-edge clipping precedence.
                </li>
                <li>
                  <strong className="font-mono text-slate-800">v2.1</strong> (2026-10-15): Locked <code className="font-mono">blockiness_score &gt; 0.42</code> threshold; retired <code className="font-mono">blur_mild</code>.
                </li>
                <li>
                  <strong className="font-mono text-slate-800">v2.0</strong> (2026-09-01): Enforced 4-tier irreversible-first defect hierarchy across all vendor queues.
                </li>
              </ul>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
