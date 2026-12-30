"""Stage the self-contained GitHub Pages site from checked-in sources."""
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "_site"
RUNTIME = ROOT / "node_modules/pyodide"
if OUT.exists():
    shutil.rmtree(OUT)
for name in ("planner", "demo"):
    shutil.copytree(ROOT / name, OUT / name)
for name, files in {
    "benchmarks": ["case_results.json", "summary.json"],
    "examples": ["ninety_days.json"],
    "src/atlas": ["__init__.py", "model.py", "search.py"],
}.items():
    target = OUT / name
    target.mkdir(parents=True, exist_ok=True)
    for file in files:
        shutil.copy2(ROOT / name / file, target / file)
runtime = OUT / "runtime"
runtime.mkdir()
for file in ("pyodide.js", "pyodide.asm.js", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"):
    shutil.copy2(RUNTIME / file, runtime / file)
(OUT / "index.html").write_text(
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="0; url=planner/"><title>Atlas Trip Planner</title><a href="planner/">Open Atlas Trip Planner</a></html>\n',
    encoding="utf-8",
)
