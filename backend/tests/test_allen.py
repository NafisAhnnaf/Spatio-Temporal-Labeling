"""Unit tests for the Allen algebra engine (no database required)."""

from __future__ import annotations

import unittest

from allen.composition import compose, composition_table
from allen.relations import (
    INVERSES,
    RELATION_NAMES,
    RELATIONS,
    VALID_CODES,
    build_matrix,
    compute_relation,
    relation_name,
)
from allen.validate import transitivity_check


class TestEncoding(unittest.TestCase):
    def test_thirteen_unique_codes(self):
        self.assertEqual(len(RELATIONS), 13)
        self.assertEqual(len(VALID_CODES), 13)
        self.assertNotIn(7, VALID_CODES)

    def test_names_are_complete(self):
        for code in VALID_CODES:
            self.assertIn(code, RELATION_NAMES)
            self.assertNotIn("unknown", relation_name(code))

    def test_inverses_are_involutive(self):
        for code in VALID_CODES:
            self.assertEqual(INVERSES[INVERSES[code]], code)


class TestComputeRelation(unittest.TestCase):
    def assert_relation(self, expected, a, b):
        self.assertEqual(compute_relation(*a, *b), expected)

    def test_all_thirteen_relations(self):
        # A = [2, 6], B chosen to realise each relation.
        a = (2.0, 6.0)
        cases = {
            "precedes": (8.0, 10.0),
            "meets": (6.0, 8.0),
            "overlaps": (4.0, 8.0),
            "starts": (2.0, 9.0),
            "during": (0.0, 10.0),
            "finishes": (0.0, 6.0),
            "equal": (2.0, 6.0),
            "preceded-by": (0.0, 1.0),
            "met-by": (0.0, 2.0),
            "overlapped-by": (0.0, 4.0),
            "started-by": (2.0, 5.0),
            "contains": (3.0, 5.0),
            "finished-by": (4.0, 6.0),
        }
        for name, b in cases.items():
            with self.subTest(name=name):
                self.assert_relation(RELATIONS[name], a, b)

    def test_points(self):
        self.assertEqual(compute_relation(5, 5, 5, 5), 0)
        self.assertEqual(compute_relation(3, 3, 5, 5), +1)
        self.assertEqual(compute_relation(7, 7, 5, 5), -1)
        self.assertEqual(compute_relation(5, 5, 0, 10), +5)  # point during span
        self.assertEqual(compute_relation(0, 0, 0, 10), +4)  # point starts span
        self.assertEqual(compute_relation(10, 10, 0, 10), +6)  # point finishes span

    def test_invalid_input_raises(self):
        with self.assertRaises(ValueError):
            compute_relation(5, 4, 0, 1)
        with self.assertRaises(ValueError):
            compute_relation(float("nan"), 1, 0, 1)

    def test_tolerance_absorbs_float_noise(self):
        self.assertEqual(compute_relation(0.0, 1.0, 1.0 + 1e-9, 2.0), +2)


class TestMatrix(unittest.TestCase):
    def test_build_matrix_is_inverse_symmetric(self):
        spans = [
            {"tl_start": 0, "tl_end": 2},
            {"tl_start": 2, "tl_end": 4},
            {"tl_start": 3, "tl_end": 5},
            {"tl_start": 1, "tl_end": 5},
        ]
        matrix = build_matrix(spans)
        for i, row in enumerate(matrix):
            for j, code in enumerate(row):
                if i == j:
                    self.assertEqual(code, 0)
                else:
                    self.assertEqual(matrix[j][i], INVERSES[code])


class TestComposition(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Force table construction once.
        cls.table = composition_table()

    def test_table_is_complete(self):
        self.assertEqual(len(self.table), 13 * 13)
        for values in self.table.values():
            self.assertTrue(values)
            self.assertTrue(values.issubset(VALID_CODES))

    def test_identity(self):
        for code in VALID_CODES:
            self.assertEqual(compose(0, code), frozenset({code}))
            self.assertEqual(compose(code, 0), frozenset({code}))

    def test_known_compositions(self):
        # precedes then precedes can only be precedes.
        self.assertEqual(compose(+1, +1), frozenset({+1}))
        # meets then meets can only be precedes.
        self.assertEqual(compose(+2, +2), frozenset({+1}))
        # during then during can only be during.
        self.assertEqual(compose(+5, +5), frozenset({+5}))

    def test_invalid_composition_raises(self):
        with self.assertRaises(ValueError):
            compose(99, 0)


class TestValidation(unittest.TestCase):
    def test_timeline_matrix_has_no_violations(self):
        spans = [
            {"tl_start": 0, "tl_end": 2},
            {"tl_start": 1, "tl_end": 3},
            {"tl_start": 2, "tl_end": 4},
            {"tl_start": 0, "tl_end": 4},
        ]
        matrix = build_matrix(spans)
        labels = [f"E{i + 1}" for i in range(len(spans))]
        self.assertEqual(transitivity_check(matrix, labels), [])

    def test_inverse_violation_is_reported(self):
        matrix = [[0, +1], [+1, 0]]
        violations = transitivity_check(matrix, ["E1", "E2"])
        self.assertTrue(any(v["type"] == "inverse" for v in violations))

    def test_transitivity_violation_is_reported(self):
        # A meets B, B meets C, but A is claimed to meet C. By composition,
        # A must precede C.
        matrix = [
            [0, +2, +2],
            [-2, 0, +2],
            [-2, -2, 0],
        ]
        violations = transitivity_check(matrix, ["E1", "E2", "E3"])
        self.assertTrue(any(v["type"] == "transitivity" for v in violations))
        self.assertTrue(any("Possible" in v["message"] for v in violations))


if __name__ == "__main__":
    unittest.main()
