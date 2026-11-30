# Annotation Operations Case Studies: Taxonomy Drift & Quality Triage

Operational post-mortems documenting real-world interventions using the `annotation-ops-iaa-audit-suite` pipeline.

---

## Case Study 1: Diagnosing a Fleiss' Kappa Drop from `0.84` to `0.61` and Resolving It with Inline Before/After UI Visual Anchors

### Context & Detection
During the rollout of camera capture firmware `fw-4.2` (`BATCH-204`, 12,400 frames across 4 reviewers), weekly automated IAA monitoring flagged a sudden drop in multi-rater **Fleiss' Kappa from `0.84` (Almost Perfect) to `0.61` (Moderate / Borderline)** within 48 hours. Pairwise Cohen's Kappa showed no single rogue reviewer (all pairs ranged from `0.58` to `0.64`), proving the failure was **systemic guideline ambiguity** rather than individual annotator fatigue.

### Root Cause Isolation (`src/iaa_metrics.py`)
Running `compute_per_class_confusion_breakdown()` isolated **71.4% of all inter-rater disagreements** to a single boundary:

| Confused Label Pair | Disagreement Pairs | Share of Total Disagreement | Per-Class Fleiss' $\kappa_j$ |
| :--- | :---: | :---: | :---: |
| `partially_occluded` $\leftrightarrow$ `subject_clipping_crop` | 482 | 49.2% | `0.41` / `0.44` |
| `motion_blur_focus_failure` $\leftrightarrow$ `exposure_defect` | 218 | 22.2% | `0.57` / `0.53` |
| All remaining pairs | 280 | 28.6% | `> 0.81` |

Qualitative review revealed that reviewers were guessing when a foreground pedestrian's shoulder was cut off at the frame border *while* standing behind a parked vehicle. Old text-only instructions ("Mark `subject_clipping_crop` if subject is cut off; mark `partially_occluded` if blocked") gave no precedence rule or visual threshold.

### Intervention: Inline Before/After UI Visual Anchors
Instead of issuing another 10-page PDF addendum, Annotation Ops embedded **inline Before/After visual anchors** directly inside the labeling UI tooltip beside each label hotkey:

#### BEFORE (Ambiguous Text-Only Tooltip — Fleiss' $\kappa = 0.61$)
```text
[2] partially_occluded    : Subject is partially hidden by another object.
[3] subject_clipping_crop : Subject is cut off by the edge of the image.
(No visual boundary, no precedence rule, no pixel-overflow threshold.)
```

#### AFTER (Inline Visual Anchor Card + Irreversible-First Precedence — Fleiss' $\kappa = 0.87$)
```text
┌─────────────────────────────────────┐  ┌─────────────────────────────────────┐
│ ANCHOR: subject_clipping_crop [3]   │  │ ANCHOR: partially_occluded [2]      │
│ ┌─────────────────────────────────┐ │  │ ┌─────────────────────────────────┐ │
│ │                   [HEAD/TORSO]▓▓│◄┼──┼─┤ Frame border cuts subject (>14% │ │
│ │   ╔═══════════╗        ███████▓▓│ │  │ │ estimated bbox outside edge).   │ │
│ │   ║  Barrier  ║        ███████▓▓│ │  │ │ WINS OVER occlusion if both!    │ │
│ └───╨───────────╨─────────────────┘ │  │ └─────────────────────────────────┘ │
│ Rule: Frame edge truncation > 14%   │  │ Rule: All 4 subject bounds inside   │
│ takes precedence over foreground    │  │ frame, >= 15% blocked by object.    │
│ occlusion.                          │  │                                     │
└─────────────────────────────────────┘  └─────────────────────────────────────┘
```

### Measured Outcome
- **Fleiss' Kappa**: Recovered from **`0.61` $\rightarrow$ `0.87`** across the next 3 consecutive batches (`N = 18,600` frames).
- **Confusion Share**: `partially_occluded` $\leftrightarrow$ `subject_clipping_crop` disagreement dropped from **49.2% to 6.8%**.
- **Re-work Cost**: Avoided ~3,100 redundant adjudication tickets per week.

---

## Case Study 2: Triaging 50,000 Raw Images Under a 6-Hour SLA via Embedding Similarity Clustering + High-Confidence Fast-Tracking

### Operational Constraint
A partner robotics team delivered **50,000 raw burst-capture images** at 08:00 UTC requiring a clean, defect-triaged training split by **14:00 UTC (6-hour hard deadline)**. With 12 human reviewers averaging 220 manual inspections/hour (`12 * 220 * 6 = 15,840` max manual capacity), brute-force 100% human review was mathematically impossible (`3.16x` over capacity).

### Pipeline Architecture (`src/defect_triage_auditor.py`)
We combined automated irreversible-first gating with embedding clustering and stratified QA verification:

1. **Stage 1 — Automated Irreversible-First Pre-Filter (Minutes 0–18)**:
   - Computed Laplacian variance, JPEG/H.264 blockiness, edge-overflow ratio, and exposure clipping across all 50,000 frames.
   - Immediately quarantined **6,840 images (13.7%)** with Rank 1 (`motion_blur_focus_failure`) or Rank 2 (`severe_compression_artifact`) failures without burning any human review cycles.
2. **Stage 2 — Embedding Similarity Clustering & Representative Medoid Sampling (Minutes 18–55)**:
   - Clustered the remaining **43,160** burst frames (5 FPS sequences with high temporal redundancy) using cosine similarity ($\tau = 0.93$) into **5,120 visual clusters**.
   - High-confidence clean clusters (`mean_laplacian_var > 180`, `blockiness < 0.15`, `exposure_clip < 0.08`, zero edge-overflow alerts) accounting for **29,400 images (58.8%)** were **fast-tracked** after human reviewers audited only **1 medoid + 1 boundary frame per cluster** (`2,960` quick checks).
3. **Stage 3 — Ambiguous Boundary Queue + 2% Stratified Drift Audit (Hours 1–5.5)**:
   - Focused 100% of remaining human bandwidth on the **13,760 borderline items** (`exposure_defect` recoverability vs `subject_clipping_crop` edge cases).
   - Executed `run_systematic_drift_audit(sample_rate=0.02)` (`1,000` stratified QA checks weighted by timestamp and `fast_pan` / `low_light` tags) to confirm fast-track false-negative defect leakage stayed below **0.8%**.

### Throughput & SLA Outcome
| Stage | Volume | Human Inspections Required | Elapsed Time |
| :--- | :---: | :---: | :---: |
| Automated Irreversible Quarantine | 6,840 | 0 (100% automated) | 18 min |
| Similarity Cluster Medoid Fast-Track | 29,400 | 2,960 (medoid QA) | 1 hr 40 min |
| Borderline Human Triage Queue | 13,760 | 10,800 (priority routed) | 3 hr 10 min |
| 2% Metadata-Weighted Drift Audit | 1,000 (QA) | 1,000 | 35 min |
| **Total** | **50,000** | **14,760 (93% of SLA budget)** | **5 hr 43 min** |

Delivered 17 minutes ahead of the 6-hour SLA with **99.2% verified clean-split precision**.

---

## Case Study 3: Resolving Conflicting Legacy Guidelines with a Versioned Changelog and `"Superseded - Do Not Use"` Archival Headers

### Incident Summary
Three separate vendor teams were concurrently labeling autonomous warehouse datasets using stale PDFs saved locally from earlier sprints (`v1.4_warehouse_SOP.pdf`, `v1.8_occlusions_addendum.docx`, and `v2.0_main_taxonomy.md`). Because older documents remained searchable in the shared drive without deprecation markers, vendor QA leads cited conflicting rules during weekly calibration calls—causing inter-vendor Cohen's Kappa to stall at `0.52`.

### Governance Fix: Versioned Changelog & Immutable Archival Headers
Annotation Ops instituted a strict single-source-of-truth taxonomy lifecycle:

1. **Mandatory `"Superseded - Do Not Use"` Archival Headers**:
   Every retired document received a non-removable top banner and had its body collapsed/watermarked in the knowledge portal:
   ```markdown
   > **STATUS: SUPERSEDED - DO NOT USE**
   > **Deprecated Version:** `v1.8_occlusions_addendum` (Retired: 2026-10-12)
   > **Replaced By:** `taxonomy-spec v2.2` (Canonical URL: `specs/taxonomy_v2.2.md`)
   > **Warning:** Any batch tagged with `guideline_version < v2.2` fails automated ingestion validation.
   ```
2. **Semantic Versioned Changelog (`CHANGELOG.md`) Tied to `guideline_version` Column**:
   Every exported CSV and audit log (`data/annotator_labels.csv`) enforces a `guideline_version` field so IAA regressions can be sliced cleanly by spec revision:
   - **`v2.0` (2026-09-01)**: Unified warehouse & street occlusion labels; introduced 4-tier irreversible-first defect hierarchy.
   - **`v2.1` (2026-10-15)**: Fixed `severe_compression_artifact` threshold (`blockiness_score > 0.42`); deprecated legacy `blur_mild` tag.
   - **`v2.2` (2026-11-29)**: Added inline UI visual anchors and the `>14%` frame-edge rule separating `subject_clipping_crop` from `partially_occluded`.
3. **Ingestion Gate**:
   `src/iaa_metrics.py` and `src/defect_triage_auditor.py` log `guideline_version` drift cohorts separately, preventing mixed-version batches from silently polluting model training splits.

### Measured Outcome
- **Cross-Vendor Cohen's Kappa**: Improved from **`0.52` $\rightarrow$ `0.85`** within one sprint.
- **Zero Legacy Guideline Citations**: Calibration disputes citing retired `v1.x` docs dropped to **0 incidents** over the following 6 weeks.
