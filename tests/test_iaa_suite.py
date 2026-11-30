"""Comprehensive pytest / unittest test suite for annotation-ops-iaa-audit-suite."""

from __future__ import annotations

import math
import unittest
from pathlib import Path

from src.defect_triage_auditor import (
    DEFECT_HIERARCHY,
    DefectRecord,
    DefectSeverityTier,
    load_defect_records_csv,
    run_defect_triage_pipeline,
    run_systematic_drift_audit,
    triage_single_record,
)
from src.iaa_metrics import (
    compute_cohens_kappa,
    compute_fleiss_kappa,
    compute_fleiss_kappa_from_ratings,
    compute_pairwise_kappa_matrix,
    compute_per_class_confusion_breakdown,
    load_annotator_csv,
)


DATA_CSV = Path(__file__).resolve().parent.parent / "data" / "annotator_labels.csv"


class TestCohensKappa(unittest.TestCase):
    def test_perfect_agreement_returns_one(self) -> None:
        a = ["clean", "blur", "crop", "clean", "exposure"]
        b = ["clean", "blur", "crop", "clean", "exposure"]
        res = compute_cohens_kappa(a, b)
        self.assertAlmostEqual(res.kappa, 1.0, places=6)
        self.assertAlmostEqual(res.observed_agreement, 1.0, places=6)
        self.assertEqual(res.interpretation, "Almost Perfect")

    def test_known_hand_calculated_cohens_kappa(self) -> None:
        # 20 items: 10 (A,A), 2 (A,B), 3 (B,A), 5 (B,B)
        # p_o = 15/20 = 0.75
        # p_A = 12/20 * 13/20 = 0.39, p_B = 8/20 * 7/20 = 0.14 => p_e = 0.53
        # kappa = (0.75 - 0.53) / (1 - 0.53) = 0.22 / 0.47 = 0.468085...
        rater_a = ["A"] * 12 + ["B"] * 8
        rater_b = ["A"] * 10 + ["B"] * 2 + ["A"] * 3 + ["B"] * 5
        res = compute_cohens_kappa(rater_a, rater_b, labels=["A", "B"])
        self.assertAlmostEqual(res.observed_agreement, 0.75, places=6)
        self.assertAlmostEqual(res.expected_agreement, 0.53, places=6)
        self.assertAlmostEqual(res.kappa, 0.22 / 0.47, places=5)
        self.assertEqual(res.confusion_matrix, [[10, 2], [3, 5]])

    def test_weighted_kappa_orders_near_misses_higher(self) -> None:
        labels = ["low", "medium", "high"]
        rater_a = ["low", "low", "medium", "medium", "high", "high"]
        rater_b_near = ["low", "medium", "medium", "high", "high", "medium"]
        rater_b_far = ["low", "high", "medium", "low", "high", "low"]

        near_res = compute_cohens_kappa(rater_a, rater_b_near, labels=labels, weights="quadratic")
        far_res = compute_cohens_kappa(rater_a, rater_b_far, labels=labels, weights="quadratic")
        self.assertGreater(near_res.kappa, far_res.kappa)

    def test_mismatched_lengths_and_empty_raise_value_error(self) -> None:
        with self.assertRaises(ValueError):
            compute_cohens_kappa(["a", "b"], ["a"])
        with self.assertRaises(ValueError):
            compute_cohens_kappa([], [])

    def test_pairwise_kappa_matrix_symmetry(self) -> None:
        ratings = {
            "r1": ["a", "a", "b", "c", "b"],
            "r2": ["a", "b", "b", "c", "b"],
            "r3": ["a", "a", "c", "c", "b"],
        }
        matrix = compute_pairwise_kappa_matrix(ratings)
        self.assertAlmostEqual(matrix["r1"]["r1"].kappa, 1.0, places=6)
        self.assertAlmostEqual(matrix["r1"]["r2"].kappa, matrix["r2"]["r1"].kappa, places=6)
        self.assertAlmostEqual(matrix["r2"]["r3"].kappa, matrix["r3"]["r2"].kappa, places=6)


class TestFleissKappaAndConfusion(unittest.TestCase):
    def test_classic_fleiss_1971_benchmark(self) -> None:
        # Classic Fleiss (1971) 30 subjects, 6 raters, 5 psychiatric categories
        # Published benchmark value: kappa ~= 0.2099
        fleiss_1971_matrix = [
            [0, 0, 0, 0, 14],
            [0, 2, 6, 4, 2],
            [0, 0, 3, 5, 6],
            [0, 3, 9, 2, 0],
            [2, 2, 8, 1, 1],
            [7, 7, 0, 0, 0],
            [3, 2, 6, 3, 0],
            [2, 5, 3, 2, 2],
            [6, 5, 2, 1, 0],
            [0, 2, 2, 3, 7],
        ]
        #Wait: use exact 10-subject 14-rater classic table from Wikipedia/Fleiss 1971 example:
        # 14 raters per row, 10 subjects, 5 categories -> kappa = 0.2099
        # Verify row sums == 14:
        for row in fleiss_1971_matrix:
            self.assertEqual(sum(row), 14)

        res = compute_fleiss_kappa(
            fleiss_1971_matrix,
            categories=["cat_1", "cat_2", "cat_3", "cat_4", "cat_5"],
        )
        self.assertEqual(res.subject_count, 10)
        self.assertEqual(res.raters_per_subject, 14)
        self.assertAlmostEqual(res.kappa, 0.209931, places=4)

        # Mathematical identity: weighted average of per-category kappas == overall kappa
        num = sum(
            res.category_proportions[c] * (1.0 - res.category_proportions[c]) * res.per_category_kappa[c]
            for c in res.categories
        )
        den = sum(
            res.category_proportions[c] * (1.0 - res.category_proportions[c])
            for c in res.categories
        )
        self.assertAlmostEqual(num / den, res.kappa, places=5)

    def test_fleiss_from_ratings_perfect_agreement(self) -> None:
        ratings = [
            ["clean", "clean", "clean"],
            ["blur", "blur", "blur"],
            ["crop", "crop", "crop"],
            ["clean", "clean", "clean"],
        ]
        res = compute_fleiss_kappa_from_ratings(ratings)
        self.assertAlmostEqual(res.kappa, 1.0, places=6)
        self.assertAlmostEqual(res.mean_observed_agreement, 1.0, places=6)

    def test_fleiss_invalid_inputs_raise_value_error(self) -> None:
        with self.assertRaises(ValueError):
            compute_fleiss_kappa([])
        with self.assertRaises(ValueError):
            compute_fleiss_kappa([[1, 2], [2, 2]])  # unequal raters
        with self.assertRaises(ValueError):
            compute_fleiss_kappa([[1, 0], [0, 1]])  # < 2 raters

    def test_per_class_confusion_isolates_ambiguous_pair(self) -> None:
        ratings = [
            ["clean", "clean", "clean", "clean"],
            ["clean", "clean", "clean", "clean"],
            ["partially_occluded", "subject_clipping_crop", "partially_occluded", "subject_clipping_crop"],
            ["partially_occluded", "subject_clipping_crop", "subject_clipping_crop", "partially_occluded"],
            ["motion_blur", "motion_blur", "motion_blur", "motion_blur"],
        ]
        breakdown = compute_per_class_confusion_breakdown(ratings)
        self.assertTrue(len(breakdown.top_confused_pairs) >= 1)
        top = breakdown.top_confused_pairs[0]
        self.assertEqual({top.label_a, top.label_b}, {"partially_occluded", "subject_clipping_crop"})
        self.assertAlmostEqual(top.share_of_disagreements, 1.0, places=6)
        self.assertIn(
            breakdown.ambiguity_hotspot_category,
            {"partially_occluded", "subject_clipping_crop"},
        )

    def test_dataset_csv_captures_baseline_vs_drift_drop(self) -> None:
        baseline_rows = []
        for batch in ("BATCH-201", "BATCH-202", "BATCH-203"):
            ds = load_annotator_csv(DATA_CSV, batch_filter=batch)
            baseline_rows.extend(ds.ratings_by_item)
        baseline_fleiss = compute_fleiss_kappa_from_ratings(baseline_rows)

        drift_ds = load_annotator_csv(DATA_CSV, batch_filter="BATCH-204")
        drift_fleiss = compute_fleiss_kappa_from_ratings(drift_ds.ratings_by_item)
        drift_breakdown = compute_per_class_confusion_breakdown(drift_ds.ratings_by_item)

        self.assertGreater(baseline_fleiss.kappa, 0.80)
        self.assertLess(drift_fleiss.kappa, 0.65)
        self.assertGreater(len(drift_breakdown.top_confused_pairs), 0)
        top_pair = {
            drift_breakdown.top_confused_pairs[0].label_a,
            drift_breakdown.top_confused_pairs[0].label_b,
        }
        self.assertEqual(top_pair, {"partially_occluded", "subject_clipping_crop"})


class TestDefectTriageAndDriftAudit(unittest.TestCase):
    def test_irreversible_first_hierarchy_precedence(self) -> None:
        # Fails all 4 thresholds simultaneously -> Rank 1 motion blur MUST win
        multi_fail = DefectRecord(
            item_id="MULTI-1",
            batch_id="BATCH-TEST",
            timestamp="2026-11-29T10:00:00Z",
            edge_case_tag="fast_pan",
            blur_laplacian_var=42.0,
            blockiness_score=0.78,
            crop_edge_overflow_ratio=0.33,
            exposure_clip_pct=0.45,
        )
        decision = triage_single_record(multi_fail)
        self.assertEqual(decision.primary_defect, DefectSeverityTier.MOTION_BLUR)
        self.assertEqual(decision.hierarchy_rank, 1)
        self.assertFalse(decision.recoverable)
        self.assertEqual(decision.disposition, "QUARANTINE_REJECT")
        self.assertEqual(
            decision.co_occurring_defects,
            (
                DefectSeverityTier.COMPRESSION_ARTIFACT,
                DefectSeverityTier.SUBJECT_CLIPPING,
                DefectSeverityTier.EXPOSURE_DEFECT,
            ),
        )

        # Fails Rank 2 + 3 + 4 -> Rank 2 compression artifact MUST win
        comp_wins = DefectRecord(
            item_id="MULTI-2",
            batch_id="BATCH-TEST",
            timestamp="2026-11-29T10:05:00Z",
            edge_case_tag="legacy_encoder",
            blur_laplacian_var=190.0,
            blockiness_score=0.65,
            crop_edge_overflow_ratio=0.25,
            exposure_clip_pct=0.31,
        )
        dec2 = triage_single_record(comp_wins)
        self.assertEqual(dec2.primary_defect, DefectSeverityTier.COMPRESSION_ARTIFACT)
        self.assertEqual(dec2.hierarchy_rank, 2)
        self.assertFalse(dec2.recoverable)

        # Fails Rank 3 + 4 -> Rank 3 subject clipping MUST win
        crop_wins = DefectRecord(
            item_id="MULTI-3",
            batch_id="BATCH-TEST",
            timestamp="2026-11-29T10:10:00Z",
            edge_case_tag="wide_angle_edge",
            blur_laplacian_var=210.0,
            blockiness_score=0.12,
            crop_edge_overflow_ratio=0.28,
            exposure_clip_pct=0.29,
        )
        dec3 = triage_single_record(crop_wins)
        self.assertEqual(dec3.primary_defect, DefectSeverityTier.SUBJECT_CLIPPING)
        self.assertEqual(dec3.hierarchy_rank, 3)
        self.assertFalse(dec3.recoverable)

        # Fails only Rank 4 -> Exposure defect is recoverable
        exp_only = DefectRecord(
            item_id="MULTI-4",
            batch_id="BATCH-TEST",
            timestamp="2026-11-29T10:15:00Z",
            edge_case_tag="low_light",
            blur_laplacian_var=180.0,
            blockiness_score=0.10,
            crop_edge_overflow_ratio=0.04,
            exposure_clip_pct=0.32,
        )
        dec4 = triage_single_record(exp_only)
        self.assertEqual(dec4.primary_defect, DefectSeverityTier.EXPOSURE_DEFECT)
        self.assertEqual(dec4.hierarchy_rank, 4)
        self.assertTrue(dec4.recoverable)
        self.assertEqual(dec4.disposition, "REVIEW_OR_RECOVER")

        # Clean pass
        clean = DefectRecord(
            item_id="CLEAN-1",
            batch_id="BATCH-TEST",
            timestamp="2026-11-29T10:20:00Z",
            edge_case_tag="standard",
            blur_laplacian_var=240.0,
            blockiness_score=0.08,
            crop_edge_overflow_ratio=0.02,
            exposure_clip_pct=0.03,
        )
        dec_clean = triage_single_record(clean)
        self.assertEqual(dec_clean.primary_defect, DefectSeverityTier.CLEAN_PASS)
        self.assertTrue(dec_clean.recoverable)
        self.assertEqual(tuple(DEFECT_HIERARCHY), (
            DefectSeverityTier.MOTION_BLUR,
            DefectSeverityTier.COMPRESSION_ARTIFACT,
            DefectSeverityTier.SUBJECT_CLIPPING,
            DefectSeverityTier.EXPOSURE_DEFECT,
        ))

    def test_two_percent_metadata_weighted_audit_catches_regression_early(self) -> None:
        # Build 1,000 synthetic records:
        # - 900 healthy standard frames in earlier batches (B-100..B-102)
        # - 100 night_shift / fast_pan frames in latest batch B-103 where 70% have severe blur
        records: list[DefectRecord] = []
        for idx in range(900):
            batch = f"B-{100 + (idx // 300)}"
            records.append(
                DefectRecord(
                    item_id=f"SYN-{idx:04d}",
                    batch_id=batch,
                    timestamp=f"2026-11-2{1 + idx // 300}T12:00:00Z",
                    edge_case_tag="standard",
                    blur_laplacian_var=240.0,
                    blockiness_score=0.08,
                    crop_edge_overflow_ratio=0.02,
                    exposure_clip_pct=0.03,
                )
            )
        for idx in range(100):
            is_defective = idx < 70
            records.append(
                DefectRecord(
                    item_id=f"SYN-{900 + idx:04d}",
                    batch_id="B-103",
                    timestamp="2026-11-29T23:00:00Z",
                    edge_case_tag="fast_pan" if idx % 2 == 0 else "night_shift",
                    blur_laplacian_var=55.0 if is_defective else 210.0,
                    blockiness_score=0.14,
                    crop_edge_overflow_ratio=0.03,
                    exposure_clip_pct=0.05,
                )
            )

        report = run_systematic_drift_audit(
            records,
            sample_rate=0.02,
            min_audit_items=1,
            drift_alert_threshold=0.25,
            seed=7,
        )
        # Exact 2% of 1000 == 20 sampled items
        self.assertEqual(report.total_dataset_size, 1000)
        self.assertEqual(report.actual_sample_size, math.ceil(1000 * 0.02))

        # High-risk B-103 (10% of population) should receive > 10% of audit slots due to metadata weighting
        b103_summary = next(b for b in report.batch_summaries if b.batch_id == "B-103")
        self.assertGreater(b103_summary.sampled_items, 2)
        self.assertTrue(b103_summary.alert_triggered)
        self.assertTrue(any("B-103" in alert for alert in report.drift_alerts))

    def test_end_to_end_pipeline_on_dataset_csv(self) -> None:
        records = load_defect_records_csv(DATA_CSV)
        decisions = run_defect_triage_pipeline(records)
        self.assertEqual(len(decisions), 60)

        audit = run_systematic_drift_audit(
            records,
            sample_rate=0.02,
            min_audit_items=12,
            drift_alert_threshold=0.35,
            seed=42,
        )
        self.assertEqual(audit.actual_sample_size, 12)
        b204 = next(b for b in audit.batch_summaries if b.batch_id == "BATCH-204")
        self.assertTrue(b204.alert_triggered)


if __name__ == "__main__":
    unittest.main()
