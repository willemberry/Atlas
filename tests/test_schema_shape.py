"""Regression tests for strict JSON collection shape."""
import json
import unittest
from pathlib import Path

from atlas import Problem


class ProblemSchemaTests(unittest.TestCase):
    def setUp(self):
        self.data = json.loads(Path("examples/mini.json").read_text(encoding="utf-8"))

    def test_valid_input_and_empty_edge_list(self):
        self.assertGreater(len(Problem.from_dict(self.data).destinations), 0)
        self.assertEqual(len(Problem.from_dict({**self.data, "edges": []}).edges), 0)

    def test_non_object_root_rejected(self):
        with self.assertRaises(ValueError):
            Problem.from_dict(list(self.data))

    def test_collections_must_be_arrays_of_objects(self):
        for field in ("destinations", "edges"):
            for malformed in ({}, "", None, [1], [[]], ()):
                with self.subTest(field=field, malformed=malformed):
                    with self.assertRaisesRegex(ValueError, f"{field} must be an array of objects"):
                        Problem.from_dict({**self.data, field: malformed})
