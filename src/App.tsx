import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import defaultCsvText from '../data/annotator_labels.csv?raw';
import {
  computeFleissKappaFromRatings,
  computePerClassConfusionBreakdown,
  parseAnnotatorCsv,
  runSystematicDriftAudit,
  triageSingleRecord,
} from './utils/auditEngine';
import { AgreementAuditView } from './components/AgreementAuditView';
import { DefectTriageView } from './components/DefectTriageView';
import { CaseStudiesView } from './components/CaseStudiesView';

type ActiveTab = 'agreement' | 'triage' | 'case-studies';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('agreement');
  const [customCsvText, setCustomCsvText] = useState<string | null>(null);
  const [csvError, setCsvError] = useState<string | null>(null);

  const parsedDataset = useMemo(() => {
    const raw = customCsvText ?? defaultCsvText;
    try {
      const parsed = parseAnnotatorCsv(raw);
      return { ...parsed, error: null };
    } catch (err) {
      return {
        ...parseAnnotatorCsv(defaultCsvText),
        error: err instanceof Error ? err.message : 'Unable to parse CSV',
      };
    }
  }, [customCsvText]);

  const handleImportCsv = (text: string) => {
    try {
      parseAnnotatorCsv(text);
      setCustomCsvText(text);
      setCsvError(null);
    } catch (err) {
      setCsvError(err instanceof Error ? err.message : 'Invalid CSV format');
    }
  };

  const handleResetCsv = () => {
    setCustomCsvText(null);
    setCsvError(null);
  };

  const handleExportAuditJson = () => {
    const ratingsByItem = parsedDataset.rows.map((r) =>
      parsedDataset.raterNames.map((rn) => r.ratings[rn])
    );
    const fleiss = computeFleissKappaFromRatings(ratingsByItem);
    const confusion = computePerClassConfusionBreakdown(ratingsByItem);
    const triage = parsedDataset.rows.map((r) => triageSingleRecord(r));
    const driftAudit = runSystematicDriftAudit(parsedDataset.rows, {
      sampleRate: 0.02,
      minAuditItems: Math.min(parsedDataset.rows.length, 12),
    });

    const payload = {
      generatedAt: new Date().toISOString(),
      fleissKappa: fleiss,
      confusionBreakdown: confusion,
      triageSummary: triage,
      systematicDriftAudit: driftAudit,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'iaa_audit_report.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* 3-Zone Top Bar Contract */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('agreement');
            }}
            className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Annotation Ops Audit Suite
          </a>

          <nav aria-label="Primary sections" className="flex items-center gap-6 overflow-x-auto">
            {(
              [
                { id: 'agreement', label: 'Agreement Audit' },
                { id: 'triage', label: 'Defect Triage' },
                { id: 'case-studies', label: 'Case Studies' },
              ] as const
            ).map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`py-5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-teal-700 text-teal-800'
                      : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={handleExportAuditJson}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Export Audit JSON
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8">
        {activeTab === 'agreement' && (
          <AgreementAuditView
            rows={parsedDataset.rows}
            raterNames={parsedDataset.raterNames}
            isCustomCsv={customCsvText !== null}
            csvError={csvError ?? parsedDataset.error}
            onImportCsv={handleImportCsv}
            onResetCsv={handleResetCsv}
          />
        )}

        {activeTab === 'triage' && <DefectTriageView rows={parsedDataset.rows} />}

        {activeTab === 'case-studies' && <CaseStudiesView />}
      </main>
    </div>
  );
}
