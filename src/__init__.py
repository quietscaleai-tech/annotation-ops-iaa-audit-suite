"""Annotation Ops IAA & Defect Triage Audit Suite."""

from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from src.defect_triage_auditor import (
        DEFECT_HIERARCHY,
        AuditReport,
        BatchDriftSummary,
        DefectRecord,
        DefectSeverityTier,
        TriageDecision,
        TriageThresholds,
        run_defect_triage_pipeline,
        run_systematic_drift_audit,
        triage_single_record,
    )
    from src.iaa_metrics import (
        CohensKappaResult,
        ConfusionPair,
        FleissKappaResult,
        PerClassBreakdown,
        compute_cohens_kappa,
        compute_fleiss_kappa,
        compute_fleiss_kappa_from_ratings,
        compute_pairwise_kappa_matrix,
        compute_per_class_confusion_breakdown,
        interpret_kappa,
        load_annotator_csv,
    )

__all__ = [
    "AuditReport",
    "BatchDriftSummary",
    "CohensKappaResult",
    "ConfusionPair",
    "DEFECT_HIERARCHY",
    "DefectRecord",
    "DefectSeverityTier",
    "FleissKappaResult",
    "PerClassBreakdown",
    "TriageDecision",
    "TriageThresholds",
    "compute_cohens_kappa",
    "compute_fleiss_kappa",
    "compute_fleiss_kappa_from_ratings",
    "compute_pairwise_kappa_matrix",
    "compute_per_class_confusion_breakdown",
    "interpret_kappa",
    "load_annotator_csv",
    "run_defect_triage_pipeline",
    "run_systematic_drift_audit",
    "triage_single_record",
]


def __getattr__(name: str) -> Any:
    if name in {
        "CohensKappaResult",
        "ConfusionPair",
        "FleissKappaResult",
        "PerClassBreakdown",
        "compute_cohens_kappa",
        "compute_fleiss_kappa",
        "compute_fleiss_kappa_from_ratings",
        "compute_pairwise_kappa_matrix",
        "compute_per_class_confusion_breakdown",
        "interpret_kappa",
        "load_annotator_csv",
    }:
        from src import iaa_metrics

        return getattr(iaa_metrics, name)

    if name in {
        "DEFECT_HIERARCHY",
        "AuditReport",
        "BatchDriftSummary",
        "DefectRecord",
        "DefectSeverityTier",
        "TriageDecision",
        "TriageThresholds",
        "run_defect_triage_pipeline",
        "run_systematic_drift_audit",
        "triage_single_record",
    }:
        from src import defect_triage_auditor

        return getattr(defect_triage_auditor, name)

    raise AttributeError(f"module 'src' has no attribute {name!r}")
