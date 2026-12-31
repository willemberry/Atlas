"""CLI regression tests for ambiguous duplicate JSON keys."""
import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path

from atlas.cli import main


class DuplicateKeyTests(unittest.TestCase):
    def setUp(self):
        self.valid = Path("examples/mini.json").read_text(encoding="utf-8")

    def run_cli(self, text):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "problem.json"
            path.write_text(text, encoding="utf-8")
            out, err = io.StringIO(), io.StringIO()
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                try:
                    main([str(path)])
                except SystemExit as exc:
                    return exc.code, out.getvalue(), err.getvalue()
            return 0, out.getvalue(), err.getvalue()

    def test_valid_input(self):
        code, out, _ = self.run_cli(self.valid)
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(out)["status"], "optimal")

    def test_duplicate_root_budget(self):
        code, out, err = self.run_cli('{"budget": 0,' + self.valid.lstrip()[1:])
        self.assertEqual(code, 2)
        self.assertEqual(out, "")
        self.assertIn("duplicate JSON key: budget", err)

    def test_duplicate_nested_destination_key(self):
        marker = '"utility"'
        self.assertIn(marker, self.valid)
        text = self.valid.replace(marker, '"utility": 999, "utility"', 1)
        code, out, err = self.run_cli(text)
        self.assertEqual(code, 2)
        self.assertEqual(out, "")
        self.assertIn("duplicate JSON key: utility", err)
