# annotation-ops-iaa-audit-suite

Operational Python toolkit for **auditing multi-annotator agreement (IAA)**, **isolating taxonomy drift**, and **triaging dataset quality defects** prior to model training. Implemented with zero external runtime dependencies on Python 3.10+.

---

## Repository Structure

```text
annotation-ops-iaa-audit-suite/
├── src/
│   ├── __init__.py
│   ├── iaa_metrics.py                # Cohen's Kappa, Fleiss' Kappa, per-class confusion diagnostics
│   └── defect_triage_auditor.py      # Irreversible-first defect hierarchy & 2% stratified drift audit
├── data/
│   └── annotator_labels.csv          # Synthetic 60-item multi-rater dataset (baseline + drift cohort)
├── case_studies/
│   └── taxonomy_drift_resolution.md  # 3 operational case studies (visual anchors, 50k SLA triage, governance)
├── tests/
│   └── test_iaa_suite.py             # Pytest / unittest verification suite
└── pyproject.toml
```

---

## Core Capabilities

### 1. Multi-Annotator Agreement & Confusion Diagnostics (`src/iaa_metrics.py`)
- **Cohen's Kappa (`compute_cohens_kappa`, `compute_pairwise_kappa_matrix`)**: Exact from-scratch pairwise reviewer agreement supporting unweighted, linear-weighted, and quadratic-weighted schemes.
- **Fleiss' Kappa (`compute_fleiss_kappa`, `compute_fleiss_kappa_from_ratings`)**: Multi-rater ($N \ge 2$) chance-corrected agreement with asymptotic standard error and **per-category $\kappa_j$ decomposition**.
- **Per-Class Confusion Breakdown (`compute_per_class_confusion_breakdown`)**: Aggregates pairwise label disagreements across all raters to rank confused label pairs and surface the exact `ambiguity_hotspot_category`.

### 2. Irreversible-First Defect Triage & 2% Stratified Drift Audit (`src/defect_triage_auditor.py`)
- **Irreversible-First Hierarchy**: When an image exhibits multiple quality defects, disposition is strictly governed by the highest-severity irreversible failure:
  1. `motion_blur_focus_failure` (`QUARANTINE_REJECT`, irreversible)
  2. `severe_compression_artifact` (`QUARANTINE_REJECT`, irreversible)
  3. `subject_clipping_crop` (`RECAPTURE_OR_REFRAME`, irreversible framing loss)
  4. `exposure_defect` (`REVIEW_OR_RECOVER`, potentially recoverable via tone-mapping)
- **2% Metadata-Weighted Systematic Drift Audit (`run_systematic_drift_audit`)**: Stratifies samples by `(batch_id, timestamp_bucket, edge_case_tag)` and weights allocation toward high-risk edge cases (`fast_pan`, `night_shift`, `legacy_encoder`, `low_light`) and recent capture windows using Hamilton apportionment—catching sudden pipeline regressions significantly earlier than uniform random sampling.

---

## Quickstart

Run the IAA agreement diagnostic on the included dataset:

```bash
python3 -m src.iaa_metrics data/annotator_labels.csv
python3 -m src.iaa_metrics data/annotator_labels.csv --batch-id BATCH-204 --json
```

Run the irreversible-first defect triage & 2% stratified drift audit:

```bash
python3 -m src.defect_triage_auditor data/annotator_labels.csv --min-audit-items 12
```

---

## Running Tests

Run with `pytest`:

```bash
pytest -v
```

Or with Python's built-in `unittest` runner (zero dependencies required):

```bash
python3 -m unittest discover -s tests -v
```
