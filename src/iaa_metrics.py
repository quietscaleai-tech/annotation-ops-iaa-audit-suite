"""Multi-annotator agreement metrics and confusion diagnostics from scratch.

Implements:
- Cohen's Kappa (unweighted, linear-weighted, quadratic-weighted) for pairwise reviewers
- Fleiss' Kappa for N annotators with per-category agreement decomposition
- Aggregated per-class confusion breakdown to pinpoint guideline ambiguity hotspots
"""

from __future__ import annotations

import argparse
import csv
import json
import math
from collections import Counter, defaultdict
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Iterable, Literal, Sequence


WeightScheme = Literal["linear", "quadratic"] | None


@dataclass(frozen=True)
class CohensKappaResult:
    """Result of pairwise Cohen's Kappa agreement evaluation."""

    kappa: float
    observed_agreement: float
    expected_agreement: float
    sample_count: int
    labels: list[str]
    confusion_matrix: list[list[int]]
    interpretation: str
    weights: str = "none"


@dataclass(frozen=True)
class FleissKappaResult:
    """Result of multi-annotator Fleiss' Kappa evaluation."""

    kappa: float
    mean_observed_agreement: float
    expected_chance_agreement: float
    subject_count: int
    raters_per_subject: int
    categories: list[str]
    category_proportions: dict[str, float]
    per_category_kappa: dict[str, float]
    standard_error: float
    interpretation: str


@dataclass(frozen=True)
class ConfusionPair:
    """Ranked pair of labels that annotators confuse with one another."""

    label_a: str
    label_b: str
    disagreement_pairs: int
    share_of_disagreements: float


@dataclass(frozen=True)
class PerClassBreakdown:
    """Per-category agreement diagnostics and top confusion hotspots."""

    categories: list[str]
    pairwise_matrix: dict[str, dict[str, int]]
    per_class_support: dict[str, int]
    per_class_agreement_rate: dict[str, float]
    per_class_fleiss_kappa: dict[str, float]
    top_confused_pairs: list[ConfusionPair]
    ambiguity_hotspot_category: str | None


@dataclass(frozen=True)
class LoadedRatingsDataset:
    """Parsed multi-rater dataset loaded from CSV."""

    item_ids: list[str]
    rater_names: list[str]
    ratings_by_item: list[list[str]]
    ratings_by_rater: dict[str, list[str]]
    rows: list[dict[str, str]]


def interpret_kappa(kappa: float) -> str:
    """Return Landis & Koch (1977) qualitative agreement band."""
    if kappa < 0.0:
        return "Poor (Below Chance)"
    if kappa <= 0.20:
        return "Slight"
    if kappa <= 0.40:
        return "Fair"
    if kappa <= 0.60:
        return "Moderate"
    if kappa <= 0.80:
        return "Substantial"
    return "Almost Perfect"


def _resolve_labels(
    sequences: Iterable[Sequence[str]],
    explicit_labels: Sequence[str] | None,
) -> list[str]:
    observed = set()
    for seq in sequences:
        observed.update(seq)

    if explicit_labels is not None:
        ordered = list(dict.fromkeys(explicit_labels))
        missing = sorted(observed - set(ordered))
        if missing:
            raise ValueError(
                f"Observed labels {missing} are missing from provided categories."
            )
        return ordered

    if not observed:
        raise ValueError("Cannot compute agreement metrics on empty label sets.")
    return sorted(observed)


def compute_cohens_kappa(
    rater_a: Sequence[str],
    rater_b: Sequence[str],
    labels: Sequence[str] | None = None,
    weights: WeightScheme = None,
) -> CohensKappaResult:
    """Compute Cohen's Kappa between two annotators from scratch.

    Args:
        rater_a: Sequence of labels assigned by reviewer A.
        rater_b: Sequence of labels assigned by reviewer B.
        labels: Optional ordered category list. Defaults to sorted union of observed labels.
        weights: Optional weighting scheme ("linear", "quadratic", or None).
    """
    if len(rater_a) != len(rater_b):
        raise ValueError(
            f"Rater label sequences must have equal length ({len(rater_a)} != {len(rater_b)})."
        )
    n = len(rater_a)
    if n == 0:
        raise ValueError("Cannot compute Cohen's Kappa on zero items.")
    if weights not in (None, "linear", "quadratic"):
        raise ValueError(f"Unsupported weight scheme: {weights!r}")

    categories = _resolve_labels((rater_a, rater_b), labels)
    k = len(categories)
    idx_map = {label: idx for idx, label in enumerate(categories)}

    matrix = [[0 for _ in range(k)] for _ in range(k)]
    for la, lb in zip(rater_a, rater_b):
        matrix[idx_map[la]][idx_map[lb]] += 1

    row_totals = [sum(row) for row in matrix]
    col_totals = [sum(matrix[r][c] for r in range(k)) for c in range(k)]

    if weights is None or k == 1:
        observed_agreement = sum(matrix[i][i] for i in range(k)) / n
        expected_agreement = sum(row_totals[i] * col_totals[i] for i in range(k)) / (n * n)
    else:
        disagreement_observed = 0.0
        disagreement_expected = 0.0
        denom = float(k - 1)
        for i in range(k):
            for j in range(k):
                diff = abs(i - j) / denom
                w = diff if weights == "linear" else diff * diff
                disagreement_observed += w * matrix[i][j]
                disagreement_expected += w * (row_totals[i] * col_totals[j])
        observed_agreement = 1.0 - (disagreement_observed / n)
        expected_agreement = 1.0 - (disagreement_expected / (n * n))

    if math.isclose(1.0 - expected_agreement, 0.0, abs_tol=1e-12):
        kappa = 1.0 if math.isclose(observed_agreement, 1.0, abs_tol=1e-12) else 0.0
    else:
        kappa = (observed_agreement - expected_agreement) / (1.0 - expected_agreement)

    kappa = max(-1.0, min(1.0, kappa))
    return CohensKappaResult(
        kappa=round(kappa, 6),
        observed_agreement=round(observed_agreement, 6),
        expected_agreement=round(expected_agreement, 6),
        sample_count=n,
        labels=categories,
        confusion_matrix=matrix,
        interpretation=interpret_kappa(kappa),
        weights=weights or "none",
    )


def compute_pairwise_kappa_matrix(
    ratings_by_rater: dict[str, Sequence[str]],
    labels: Sequence[str] | None = None,
    weights: WeightScheme = None,
) -> dict[str, dict[str, CohensKappaResult]]:
    """Compute pairwise Cohen's Kappa across all annotator pairs."""
    raters = list(ratings_by_rater.keys())
    if len(raters) < 2:
        raise ValueError("At least two raters are required for pairwise Kappa.")

    resolved_labels = _resolve_labels(ratings_by_rater.values(), labels)
    results: dict[str, dict[str, CohensKappaResult]] = {r: {} for r in raters}
    for i, r_a in enumerate(raters):
        for j, r_b in enumerate(raters):
            if i == j:
                results[r_a][r_b] = compute_cohens_kappa(
                    ratings_by_rater[r_a],
                    ratings_by_rater[r_b],
                    labels=resolved_labels,
                    weights=weights,
                )
            elif i < j:
                res = compute_cohens_kappa(
                    ratings_by_rater[r_a],
                    ratings_by_rater[r_b],
                    labels=resolved_labels,
                    weights=weights,
                )
                results[r_a][r_b] = res
                results[r_b][r_a] = res
    return results


def compute_fleiss_kappa(
    count_matrix: Sequence[Sequence[int]],
    categories: Sequence[str] | None = None,
) -> FleissKappaResult:
    """Compute Fleiss' Kappa from an N x k rating-count matrix.

    Each row represents a subject/item, each column a category, and entry (i, j)
    is the count of annotators who assigned category j to subject i.
    """
    n_subjects = len(count_matrix)
    if n_subjects == 0:
        raise ValueError("Count matrix cannot be empty.")

    k = len(count_matrix[0])
    if k == 0:
        raise ValueError("Count matrix must contain at least one category column.")

    for row_idx, row in enumerate(count_matrix):
        if len(row) != k:
            raise ValueError(f"Row {row_idx} length {len(row)} does not match {k} categories.")
        if any(val < 0 for val in row):
            raise ValueError(f"Negative rating count found in row {row_idx}.")

    raters_per_row = [sum(row) for row in count_matrix]
    n_raters = raters_per_row[0]
    if n_raters < 2:
        raise ValueError("Fleiss' Kappa requires at least 2 raters per subject.")
    if any(total != n_raters for total in raters_per_row):
        raise ValueError(
            "All subjects must have the exact same number of raters for Fleiss' Kappa."
        )

    if categories is None:
        cat_names = [f"class_{j}" for j in range(k)]
    else:
        if len(categories) != k:
            raise ValueError(
                f"Expected {k} category names to match matrix columns, got {len(categories)}."
            )
        cat_names = list(categories)

    total_assignments = n_subjects * n_raters
    col_sums = [sum(count_matrix[i][j] for i in range(n_subjects)) for j in range(k)]
    p_j = [col_sum / total_assignments for col_sum in col_sums]
    p_e = sum(p * p for p in p_j)

    p_i_values: list[float] = []
    denom_pair = n_raters * (n_raters - 1)
    for row in count_matrix:
        sum_sq = sum(c * c for c in row)
        p_i_values.append((sum_sq - n_raters) / denom_pair)

    p_bar = sum(p_i_values) / n_subjects

    if math.isclose(1.0 - p_e, 0.0, abs_tol=1e-12):
        kappa = 1.0 if math.isclose(p_bar, 1.0, abs_tol=1e-12) else 0.0
    else:
        kappa = (p_bar - p_e) / (1.0 - p_e)
    kappa = max(-1.0, min(1.0, kappa))

    # Per-category Fleiss' Kappa (Fleiss, 1971 / Fleiss, Levin & Paik, 2003)
    per_cat_kappa: dict[str, float] = {}
    for j, cat in enumerate(cat_names):
        prop = p_j[j]
        if math.isclose(prop, 0.0, abs_tol=1e-12) or math.isclose(prop, 1.0, abs_tol=1e-12):
            per_cat_kappa[cat] = 1.0 if math.isclose(p_bar, 1.0, abs_tol=1e-12) else 0.0
            continue
        sum_sq_j = sum(count_matrix[i][j] ** 2 for i in range(n_subjects))
        num_j = (n_subjects * (n_raters ** 2) * prop) - sum_sq_j
        den_j = n_subjects * n_raters * (n_raters - 1) * prop * (1.0 - prop)
        k_j = 1.0 - (num_j / den_j)
        per_cat_kappa[cat] = round(max(-1.0, min(1.0, k_j)), 6)

    # Approximate asymptotic standard error under H0 (Fleiss, 1971)
    if math.isclose(1.0 - p_e, 0.0, abs_tol=1e-12):
        se = 0.0
    else:
        sum_pj_sq = sum(p * p for p in p_j)
        sum_pj_cu = sum(p * p * p for p in p_j)
        num_var = (sum_pj_sq - (2 * n_raters - 3) * (sum_pj_sq ** 2) + 2 * (n_raters - 2) * sum_pj_cu)
        # Ensure non-negative variance under floating point rounding
        var = max(
            0.0,
            (2.0 / (n_subjects * n_raters * (n_raters - 1)))
            * (num_var / ((1.0 - p_e) ** 2)),
        )
        se = math.sqrt(var)

    return FleissKappaResult(
        kappa=round(kappa, 6),
        mean_observed_agreement=round(p_bar, 6),
        expected_chance_agreement=round(p_e, 6),
        subject_count=n_subjects,
        raters_per_subject=n_raters,
        categories=cat_names,
        category_proportions={cat: round(prop, 6) for cat, prop in zip(cat_names, p_j)},
        per_category_kappa=per_cat_kappa,
        standard_error=round(se, 6),
        interpretation=interpret_kappa(kappa),
    )


def compute_fleiss_kappa_from_ratings(
    ratings_by_item: Sequence[Sequence[str]],
    categories: Sequence[str] | None = None,
) -> FleissKappaResult:
    """Build the N x k count matrix from item-level rater labels and compute Fleiss' Kappa."""
    if not ratings_by_item:
        raise ValueError("ratings_by_item cannot be empty.")

    resolved = _resolve_labels(ratings_by_item, categories)
    idx_map = {cat: idx for idx, cat in enumerate(resolved)}
    matrix: list[list[int]] = []
    for item_labels in ratings_by_item:
        counts = [0] * len(resolved)
        for label in item_labels:
            counts[idx_map[label]] += 1
        matrix.append(counts)
    return compute_fleiss_kappa(matrix, categories=resolved)


def compute_per_class_confusion_breakdown(
    ratings_by_item: Sequence[Sequence[str]],
    categories: Sequence[str] | None = None,
) -> PerClassBreakdown:
    """Decompose multi-rater disagreement into per-class agreement and confused label pairs.

    Aggregates all unordered rater pairs (r_u, r_v) per item symmetrically into a
    confusion matrix so guideline ambiguity hotspots surface immediately.
    """
    if not ratings_by_item:
        raise ValueError("ratings_by_item cannot be empty.")

    resolved = _resolve_labels(ratings_by_item, categories)
    fleiss_res = compute_fleiss_kappa_from_ratings(ratings_by_item, categories=resolved)

    matrix: dict[str, dict[str, int]] = {
        c1: {c2: 0 for c2 in resolved} for c1 in resolved
    }
    support: Counter[str] = Counter()
    agree_pairs_by_class: Counter[str] = Counter()
    total_pairs_by_class: Counter[str] = Counter()
    unordered_disagreements: Counter[tuple[str, str]] = Counter()
    total_disagreements = 0

    for item_labels in ratings_by_item:
        n = len(item_labels)
        if n < 2:
            raise ValueError("Each item must have at least 2 rater labels.")
        for label in item_labels:
            support[label] += 1
        for i in range(n):
            for j in range(i + 1, n):
                la = item_labels[i]
                lb = item_labels[j]
                if la == lb:
                    matrix[la][la] += 2
                    agree_pairs_by_class[la] += 1
                    total_pairs_by_class[la] += 1
                else:
                    matrix[la][lb] += 1
                    matrix[lb][la] += 1
                    total_pairs_by_class[la] += 1
                    total_pairs_by_class[lb] += 1
                    pair_key = (la, lb) if la < lb else (lb, la)
                    unordered_disagreements[pair_key] += 1
                    total_disagreements += 1

    agreement_rates: dict[str, float] = {}
    for cat in resolved:
        denom = total_pairs_by_class[cat]
        agreement_rates[cat] = round(agree_pairs_by_class[cat] / denom, 6) if denom > 0 else 1.0

    confused_pairs: list[ConfusionPair] = []
    for (la, lb), count in unordered_disagreements.most_common():
        share = count / total_disagreements if total_disagreements > 0 else 0.0
        confused_pairs.append(
            ConfusionPair(
                label_a=la,
                label_b=lb,
                disagreement_pairs=count,
                share_of_disagreements=round(share, 6),
            )
        )

    # Identify category with lowest per-class Fleiss' Kappa among observed classes
    observed_cats = [c for c in resolved if support[c] > 0]
    hotspot = (
        min(observed_cats, key=lambda c: fleiss_res.per_category_kappa[c])
        if observed_cats
        else None
    )

    return PerClassBreakdown(
        categories=resolved,
        pairwise_matrix=matrix,
        per_class_support={c: support[c] for c in resolved},
        per_class_agreement_rate=agreement_rates,
        per_class_fleiss_kappa=fleiss_res.per_category_kappa,
        top_confused_pairs=confused_pairs,
        ambiguity_hotspot_category=hotspot,
    )


def load_annotator_csv(
    csv_path: str | Path,
    rater_columns: Sequence[str] | None = None,
    batch_filter: str | None = None,
) -> LoadedRatingsDataset:
    """Load multi-rater annotation records from a CSV file."""
    path = Path(csv_path)
    with path.open("r", encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle)
        if reader.fieldnames is None:
            raise ValueError(f"CSV file {path} has no header row.")

        if rater_columns is None:
            inferred = [col for col in reader.fieldnames if col.startswith("rater_")]
            if len(inferred) < 2:
                raise ValueError(
                    "Could not auto-detect at least 2 rater_* columns in CSV header."
                )
            rater_cols = inferred
        else:
            rater_cols = list(rater_columns)

        rows: list[dict[str, str]] = []
        item_ids: list[str] = []
        ratings_by_item: list[list[str]] = []
        ratings_by_rater: dict[str, list[str]] = defaultdict(list)

        for idx, row in enumerate(reader):
            if batch_filter and row.get("batch_id") != batch_filter:
                continue
            rows.append(row)
            item_ids.append(row.get("item_id", f"item_{idx}"))
            item_labels = [row[col].strip() for col in rater_cols]
            ratings_by_item.append(item_labels)
            for col, label in zip(rater_cols, item_labels):
                ratings_by_rater[col].append(label)

    if not rows:
        raise ValueError("No rows matched the dataset / batch filter criteria.")

    return LoadedRatingsDataset(
        item_ids=item_ids,
        rater_names=rater_cols,
        ratings_by_item=ratings_by_item,
        ratings_by_rater=dict(ratings_by_rater),
        rows=rows,
    )


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Compute Fleiss' Kappa, pairwise Cohen's Kappa, and confusion hotspots."
    )
    parser.add_argument("csv_path", type=Path, help="Path to multi-rater CSV file.")
    parser.add_argument("--batch-id", type=str, default=None, help="Optional batch_id filter.")
    parser.add_argument("--json", action="store_true", help="Emit JSON output.")
    args = parser.parse_args()

    dataset = load_annotator_csv(args.csv_path, batch_filter=args.batch_id)
    fleiss = compute_fleiss_kappa_from_ratings(dataset.ratings_by_item)
    pairwise = compute_pairwise_kappa_matrix(dataset.ratings_by_rater)
    breakdown = compute_per_class_confusion_breakdown(dataset.ratings_by_item)

    pairwise_summary = {
        f"{r_a}__vs__{r_b}": pairwise[r_a][r_b].kappa
        for i, r_a in enumerate(dataset.rater_names)
        for j, r_b in enumerate(dataset.rater_names)
        if i < j
    }

    if args.json:
        payload = {
            "batch_filter": args.batch_id,
            "fleiss_kappa": asdict(fleiss),
            "pairwise_cohens_kappa": pairwise_summary,
            "confusion_breakdown": {
                "ambiguity_hotspot_category": breakdown.ambiguity_hotspot_category,
                "per_class_fleiss_kappa": breakdown.per_class_fleiss_kappa,
                "per_class_agreement_rate": breakdown.per_class_agreement_rate,
                "top_confused_pairs": [asdict(p) for p in breakdown.top_confused_pairs[:5]],
            },
        }
        print(json.dumps(payload, indent=2))
        return

    print(f"Dataset: {args.csv_path} (items={fleiss.subject_count}, raters={fleiss.raters_per_subject})")
    print(f"Fleiss' Kappa: {fleiss.kappa:.4f} ({fleiss.interpretation}) | SE={fleiss.standard_error:.4f}")
    print("Pairwise Cohen's Kappa:")
    for pair, val in pairwise_summary.items():
        print(f"  - {pair}: {val:.4f}")
    print(f"Ambiguity Hotspot Category: {breakdown.ambiguity_hotspot_category}")
    print("Top Confused Label Pairs:")
    for cp in breakdown.top_confused_pairs[:5]:
        print(
            f"  - {cp.label_a} <-> {cp.label_b}: "
            f"{cp.disagreement_pairs} pairs ({cp.share_of_disagreements * 100:.1f}%)"
        )


if __name__ == "__main__":
    main()
