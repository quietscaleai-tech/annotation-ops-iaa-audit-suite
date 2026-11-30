"""Dataset quality triage and 2% metadata-weighted systematic drift auditing.

Implements:
1. Irreversible-first defect hierarchy:
   1. Motion blur / focus failure (irreversible optical degradation)
   2. Severe compression artifacts (irreversible codec/macroblock damage)
   3. Subject-clipping crops (irreversible framing truncation)
   4. Exposure defects (recoverable/tunable dynamic range or white balance issues)
2. 2% metadata-weighted systematic drift audit:
   Stratified by timestamp window, batch ID, and edge-case tags rather than naive
   uniform sampling so sudden regressions in high-risk strata are detected early.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import random
from collections import Counter, defaultdict
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Iterable, Sequence


class DefectSeverityTier(str):
    """Ordered defect categories under the irreversible-first hierarchy."""

    MOTION_BLUR = "motion_blur_focus_failure"
    COMPRESSION_ARTIFACT = "severe_compression_artifact"
    SUBJECT_CLIPPING = "subject_clipping_crop"
    EXPOSURE_DEFECT = "exposure_defect"
    CLEAN_PASS = "clean_pass"


DEFECT_HIERARCHY: tuple[str, ...] = (
    DefectSeverityTier.MOTION_BLUR,
    DefectSeverityTier.COMPRESSION_ARTIFACT,
    DefectSeverityTier.SUBJECT_CLIPPING,
    DefectSeverityTier.EXPOSURE_DEFECT,
)

DEFECT_METADATA: dict[str, dict[str, object]] = {
    DefectSeverityTier.MOTION_BLUR: {
        "rank": 1,
        "recoverable": False,
        "disposition": "QUARANTINE_REJECT",
        "rationale": "Optical focus loss or motion smear destroys edge geometry irreversibly.",
    },
    DefectSeverityTier.COMPRESSION_ARTIFACT: {
        "rank": 2,
        "recoverable": False,
        "disposition": "QUARANTINE_REJECT",
        "rationale": "Macroblocking and chroma collapse corrupt fine texture beyond recovery.",
    },
    DefectSeverityTier.SUBJECT_CLIPPING: {
        "rank": 3,
        "recoverable": False,
        "disposition": "RECAPTURE_OR_REFRAME",
        "rationale": "Truncated primary subject boundaries cannot be inferred reliably downstream.",
    },
    DefectSeverityTier.EXPOSURE_DEFECT: {
        "rank": 4,
        "recoverable": True,
        "disposition": "REVIEW_OR_RECOVER",
        "rationale": "Over/under-exposure can often be rescued via RAW tone-mapping or targeted review.",
    },
    DefectSeverityTier.CLEAN_PASS: {
        "rank": 99,
        "recoverable": True,
        "disposition": "FAST_TRACK_ACCEPT",
        "rationale": "All telemetry metrics within nominal acceptance thresholds.",
    },
}

DEFAULT_EDGE_CASE_WEIGHTS: dict[str, float] = {
    "standard": 1.0,
    "nominal": 1.0,
    "low_light": 2.4,
    "fast_pan": 2.8,
    "legacy_encoder": 2.5,
    "occlusion_heavy": 2.2,
    "night_shift": 2.6,
    "wide_angle_edge": 2.0,
}


@dataclass(frozen=True)
class TriageThresholds:
    """Quality thresholds defining each tier of the defect hierarchy."""

    min_laplacian_var: float = 115.0
    max_blockiness_score: float = 0.42
    max_crop_overflow_ratio: float = 0.14
    max_exposure_clip_pct: float = 0.18


@dataclass(frozen=True)
class DefectRecord:
    """Raw image metadata and quality telemetry record."""

    item_id: str
    batch_id: str
    timestamp: str
    edge_case_tag: str
    blur_laplacian_var: float
    blockiness_score: float
    crop_edge_overflow_ratio: float
    exposure_clip_pct: float
    explicit_defects: tuple[str, ...] = field(default_factory=tuple)


@dataclass(frozen=True)
class TriageDecision:
    """Irreversible-first defect classification for a single asset."""

    item_id: str
    batch_id: str
    timestamp: str
    edge_case_tag: str
    primary_defect: str
    hierarchy_rank: int
    co_occurring_defects: tuple[str, ...]
    recoverable: bool
    disposition: str


@dataclass(frozen=True)
class BatchDriftSummary:
    """Drift health evaluation for a batch within the 2% stratified audit."""

    batch_id: str
    total_items: int
    sampled_items: int
    sampled_defect_count: int
    sampled_defect_rate: float
    irreversible_defect_rate: float
    alert_triggered: bool
    dominant_defect: str


@dataclass(frozen=True)
class AuditReport:
    """Complete output from the 2% metadata-weighted systematic drift audit."""

    total_dataset_size: int
    target_sample_rate: float
    actual_sample_size: int
    stratum_counts: dict[str, int]
    stratum_sample_allocations: dict[str, int]
    sampled_decisions: list[TriageDecision]
    batch_summaries: list[BatchDriftSummary]
    drift_alerts: list[str]
    overall_sampled_defect_rate: float


def triage_single_record(
    record: DefectRecord,
    thresholds: TriageThresholds | None = None,
) -> TriageDecision:
    """Evaluate quality signals and assign primary defect via irreversible-first hierarchy."""
    cfg = thresholds or TriageThresholds()
    detected: set[str] = set(record.explicit_defects)

    if record.blur_laplacian_var < cfg.min_laplacian_var:
        detected.add(DefectSeverityTier.MOTION_BLUR)
    if record.blockiness_score > cfg.max_blockiness_score:
        detected.add(DefectSeverityTier.COMPRESSION_ARTIFACT)
    if record.crop_edge_overflow_ratio > cfg.max_crop_overflow_ratio:
        detected.add(DefectSeverityTier.SUBJECT_CLIPPING)
    if record.exposure_clip_pct > cfg.max_exposure_clip_pct:
        detected.add(DefectSeverityTier.EXPOSURE_DEFECT)

    ordered_detected = [tier for tier in DEFECT_HIERARCHY if tier in detected]
    if ordered_detected:
        primary = ordered_detected[0]
        co_occurring = tuple(ordered_detected[1:])
    else:
        primary = DefectSeverityTier.CLEAN_PASS
        co_occurring = ()

    meta = DEFECT_METADATA[primary]
    return TriageDecision(
        item_id=record.item_id,
        batch_id=record.batch_id,
        timestamp=record.timestamp,
        edge_case_tag=record.edge_case_tag,
        primary_defect=primary,
        hierarchy_rank=int(meta["rank"]),
        co_occurring_defects=co_occurring,
        recoverable=bool(meta["recoverable"]),
        disposition=str(meta["disposition"]),
    )


def run_defect_triage_pipeline(
    records: Iterable[DefectRecord],
    thresholds: TriageThresholds | None = None,
) -> list[TriageDecision]:
    """Run irreversible-first defect triage across a collection of records."""
    return [triage_single_record(rec, thresholds=thresholds) for rec in records]


def _timestamp_bucket(timestamp: str) -> str:
    """Bucket ISO timestamps into date-hour windows (YYYY-MM-DDTHH)."""
    cleaned = timestamp.strip()
    if len(cleaned) >= 13 and "T" in cleaned:
        return cleaned[:13]
    if len(cleaned) >= 10:
        return cleaned[:10]
    return cleaned or "unknown_window"


def _compute_recency_weight(bucket: str, ordered_buckets: list[str]) -> float:
    """Assign higher monitoring weight to more recent timestamp buckets."""
    if len(ordered_buckets) <= 1:
        return 1.0
    pos = ordered_buckets.index(bucket)
    # Linear ramp from 1.0 (oldest) to 1.6 (newest) to catch sudden pipeline regressions early
    return 1.0 + 0.6 * (pos / (len(ordered_buckets) - 1))


def _allocate_stratified_counts(
    stratum_sizes: dict[str, int],
    stratum_weights: dict[str, float],
    target_total: int,
) -> dict[str, int]:
    """Allocate exact target_total samples across strata using weighted Hamilton apportionment."""
    if target_total <= 0:
        return {k: 0 for k in stratum_sizes}

    total_available = sum(stratum_sizes.values())
    capped_target = min(target_total, total_available)

    # Compute weighted demand proportional to stratum size * risk weight
    weighted_scores = {
        key: stratum_sizes[key] * stratum_weights[key]
        for key in stratum_sizes
    }
    total_score = sum(weighted_scores.values())
    if total_score <= 0:
        return {k: 0 for k in stratum_sizes}

    allocations = {k: 0 for k in stratum_sizes}
    remainders: list[tuple[float, str]] = []

    for key, size in stratum_sizes.items():
        if size == 0:
            continue
        exact_quota = (weighted_scores[key] / total_score) * capped_target
        floored = min(size, math.floor(exact_quota))
        allocations[key] = floored
        remainders.append((exact_quota - floored, key))

    # Ensure high-risk / edge-case strata don't get starved when budget permits
    remaining = capped_target - sum(allocations.values())
    remainders.sort(key=lambda item: (item[0], stratum_weights[item[1]]), reverse=True)

    while remaining > 0:
        progressed = False
        for _, key in remainders:
            if remaining == 0:
                break
            if allocations[key] < stratum_sizes[key]:
                allocations[key] += 1
                remaining -= 1
                progressed = True
        if not progressed:
            break

    return allocations


def run_systematic_drift_audit(
    records: Sequence[DefectRecord],
    sample_rate: float = 0.02,
    min_audit_items: int = 1,
    drift_alert_threshold: float = 0.25,
    edge_case_weights: dict[str, float] | None = None,
    thresholds: TriageThresholds | None = None,
    seed: int = 42,
) -> AuditReport:
    """Execute a 2% metadata-weighted systematic drift audit.

    Stratifies records by (batch_id, timestamp_bucket, edge_case_tag) and weights
    allocation toward high-risk edge-case tags and recent timestamp windows rather
    than naive uniform random sampling.
    """
    if not records:
        raise ValueError("Cannot run systematic drift audit on empty records.")
    if not (0.0 < sample_rate <= 1.0):
        raise ValueError(f"sample_rate must be in (0, 1], got {sample_rate}.")

    weight_map = dict(DEFAULT_EDGE_CASE_WEIGHTS)
    if edge_case_weights:
        weight_map.update(edge_case_weights)

    total_n = len(records)
    target_samples = max(min_audit_items, math.ceil(total_n * sample_rate))
    target_samples = min(total_n, target_samples)

    buckets = sorted({_timestamp_bucket(rec.timestamp) for rec in records})
    strata_records: dict[str, list[DefectRecord]] = defaultdict(list)
    stratum_weights: dict[str, float] = {}

    for rec in records:
        bucket = _timestamp_bucket(rec.timestamp)
        tag = rec.edge_case_tag.strip() or "standard"
        stratum_key = f"{rec.batch_id}|{bucket}|{tag}"
        strata_records[stratum_key].append(rec)
        if stratum_key not in stratum_weights:
            tag_w = weight_map.get(tag, 1.5)
            recency_w = _compute_recency_weight(bucket, buckets)
            stratum_weights[stratum_key] = tag_w * recency_w

    stratum_sizes = {k: len(v) for k, v in strata_records.items()}
    allocations = _allocate_stratified_counts(stratum_sizes, stratum_weights, target_samples)

    rng = random.Random(seed)
    sampled_records: list[DefectRecord] = []
    for stratum_key in sorted(strata_records.keys()):
        k_alloc = allocations[stratum_key]
        if k_alloc <= 0:
            continue
        pool = list(strata_records[stratum_key])
        pool.sort(key=lambda r: (r.timestamp, r.item_id))
        if k_alloc >= len(pool):
            sampled_records.extend(pool)
        else:
            sampled_records.extend(rng.sample(pool, k_alloc))

    sampled_decisions = [
        triage_single_record(rec, thresholds=thresholds) for rec in sampled_records
    ]

    # Summarize per-batch health from the stratified audit sample
    batch_total_counts = Counter(rec.batch_id for rec in records)
    decisions_by_batch: dict[str, list[TriageDecision]] = defaultdict(list)
    for dec in sampled_decisions:
        decisions_by_batch[dec.batch_id].append(dec)

    batch_summaries: list[BatchDriftSummary] = []
    drift_alerts: list[str] = []

    for batch_id in sorted(batch_total_counts.keys()):
        batch_decs = decisions_by_batch.get(batch_id, [])
        sampled_cnt = len(batch_decs)
        defect_decs = [d for d in batch_decs if d.primary_defect != DefectSeverityTier.CLEAN_PASS]
        irreversible_cnt = sum(1 for d in defect_decs if not d.recoverable)

        defect_rate = (len(defect_decs) / sampled_cnt) if sampled_cnt > 0 else 0.0
        irr_rate = (irreversible_cnt / sampled_cnt) if sampled_cnt > 0 else 0.0
        triggered = sampled_cnt > 0 and defect_rate >= drift_alert_threshold

        if defect_decs:
            dominant = Counter(d.primary_defect for d in defect_decs).most_common(1)[0][0]
        else:
            dominant = DefectSeverityTier.CLEAN_PASS

        if triggered:
            drift_alerts.append(
                f"DRIFT_ALERT [{batch_id}]: sampled defect rate {defect_rate * 100:.1f}% "
                f"(irreversible {irr_rate * 100:.1f}%, dominant={dominant}) "
                f"exceeds threshold {drift_alert_threshold * 100:.1f}%."
            )

        batch_summaries.append(
            BatchDriftSummary(
                batch_id=batch_id,
                total_items=batch_total_counts[batch_id],
                sampled_items=sampled_cnt,
                sampled_defect_count=len(defect_decs),
                sampled_defect_rate=round(defect_rate, 6),
                irreversible_defect_rate=round(irr_rate, 6),
                alert_triggered=triggered,
                dominant_defect=dominant,
            )
        )

    overall_defects = sum(
        1 for d in sampled_decisions if d.primary_defect != DefectSeverityTier.CLEAN_PASS
    )
    overall_rate = overall_defects / len(sampled_decisions) if sampled_decisions else 0.0

    return AuditReport(
        total_dataset_size=total_n,
        target_sample_rate=sample_rate,
        actual_sample_size=len(sampled_decisions),
        stratum_counts=stratum_sizes,
        stratum_sample_allocations=allocations,
        sampled_decisions=sampled_decisions,
        batch_summaries=batch_summaries,
        drift_alerts=drift_alerts,
        overall_sampled_defect_rate=round(overall_rate, 6),
    )


def load_defect_records_csv(csv_path: str | Path) -> list[DefectRecord]:
    """Load DefectRecord items from a CSV containing quality telemetry columns."""
    path = Path(csv_path)
    records: list[DefectRecord] = []
    with path.open("r", encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle)
        if reader.fieldnames is None:
            raise ValueError(f"CSV file {path} has no header.")
        for idx, row in enumerate(reader):
            records.append(
                DefectRecord(
                    item_id=row.get("item_id", f"item_{idx}"),
                    batch_id=row.get("batch_id", "BATCH-000"),
                    timestamp=row.get("timestamp", "2026-11-01T00:00:00Z"),
                    edge_case_tag=row.get("edge_case_tag", "standard"),
                    blur_laplacian_var=float(row.get("blur_laplacian_var", 200.0)),
                    blockiness_score=float(row.get("blockiness_score", 0.10)),
                    crop_edge_overflow_ratio=float(row.get("crop_edge_overflow_ratio", 0.02)),
                    exposure_clip_pct=float(row.get("exposure_clip_pct", 0.04)),
                )
            )
    if not records:
        raise ValueError(f"No records loaded from {path}.")
    return records


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Run irreversible-first defect triage and 2% metadata-weighted drift audit."
    )
    parser.add_argument("csv_path", type=Path, help="Path to CSV with quality telemetry.")
    parser.add_argument("--sample-rate", type=float, default=0.02, help="Stratified sample fraction (default 0.02).")
    parser.add_argument("--min-audit-items", type=int, default=6, help="Minimum audit sample floor for small datasets.")
    parser.add_argument("--json", action="store_true", help="Emit JSON output.")
    args = parser.parse_args()

    records = load_defect_records_csv(args.csv_path)
    all_triage = run_defect_triage_pipeline(records)
    audit = run_systematic_drift_audit(
        records,
        sample_rate=args.sample_rate,
        min_audit_items=args.min_audit_items,
    )

    if args.json:
        payload = {
            "triage_counts": dict(Counter(d.primary_defect for d in all_triage)),
            "audit": asdict(audit),
        }
        print(json.dumps(payload, indent=2))
        return

    print(f"Triaged {len(all_triage)} records under irreversible-first hierarchy:")
    for defect, count in Counter(d.primary_defect for d in all_triage).most_common():
        print(f"  - {defect}: {count}")
    print(
        f"\nStratified Drift Audit: sampled {audit.actual_sample_size}/{audit.total_dataset_size} "
        f"(overall defect rate={audit.overall_sampled_defect_rate * 100:.1f}%)"
    )
    for b in audit.batch_summaries:
        flag = " [ALERT]" if b.alert_triggered else ""
        print(
            f"  - {b.batch_id}: sampled={b.sampled_items}/{b.total_items}, "
            f"defect_rate={b.sampled_defect_rate * 100:.1f}%, dominant={b.dominant_defect}{flag}"
        )


if __name__ == "__main__":
    main()
