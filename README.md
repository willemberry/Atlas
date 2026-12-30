# Atlas

**Resource-constrained orienteering on directed graphs.**

**[Trip Planner](https://willemberry.github.io/Atlas/planner/)** · [Research Dashboard](https://willemberry.github.io/Atlas/demo/) · [Run locally](#interactive-demo)

Atlas computes international itineraries under time windows, required visits,
minimum stays, transport budgets and fixed endpoints. Its core is a custom
bitmask branch-and-bound solver with Pareto dominance and admissible bounds,
plus a bounded-width beam search for larger instances. An independent
mixed-integer model validates optimality using SciPy/HiGHS.

No flight API, external LLM, service account or paid infrastructure required.
The default solver uses only the Python standard library.

## Results

Measured on 18 deterministic synthetic instances (three seeds at each of six
sizes). Full data and methodology in [benchmarks](benchmarks/summary.md).

| Destinations | Exact median | Exact proofs | Beam median | Beam feasible |
|---:|---:|---:|---:|---:|
| 6 | 0.20 ms | 3/3 | 0.21 ms | 3/3 |
| 9 | 1.75 ms | 3/3 | 2.18 ms | 3/3 |
| 12 | 13.30 ms | 3/3 | 10.60 ms | 3/3 |
| 16 | 179.40 ms | 3/3 | 59.50 ms | 3/3 |
| 22 | 1,567.53 ms | 2/3 | 131.61 ms | 3/3 |
| 30 | 3,421.73 ms | 0/3 | 268.00 ms | 3/3 |

The exact and independent MILP objective vectors agreed in all nine measured
reference instances. At 9 nodes, the exact method expanded a median of 65
labels versus 416 for enumeration. Beam search matched proven utility in all
12 instances with 6–16 nodes; at 22 nodes its mean utility gap was 0.90% across
two proven instances. The 30-node optima are unknown, so no optimality gap is
reported there. All methods were capped as described below. These measurements
characterize this workload only; they do not establish universal performance.

![Measured runtime and utility gap](benchmarks/performance.png)

## Quick start

Python 3.10+.

```bash
git clone https://github.com/willemberry/Atlas.git
cd Atlas
python -m venv .venv
source .venv/bin/activate
pip install -e .
atlas examples/mini.json
atlas examples/ninety_days.json --algorithm beam --width 64
atlas examples/ninety_days.json --budgets 1500 2000 2500 3000
```

Or install locally from a checkout/archive with `python -m pip install .`.
The package name is `atlas-itinerary`; no PyPI publication is assumed.

```python
from pathlib import Path
import json
from atlas import Problem, solve, validate

p = Problem.from_dict(json.loads(Path("examples/mini.json").read_text()))
result = solve(p, "exact")
assert result.status == "optimal"
assert validate(p, result.itinerary.route) == result.itinerary
print(result.itinerary.route, result.itinerary.score)
```

## Problem formulation

Atlas solves a constrained variant of the NP-hard Orienteering Problem with
Time Windows. Select a simple path from fixed start to fixed end, include all
mandatory destinations, and maximize total destination utility subject to
directed legs, edge cost budget and full-stay time windows. Ties minimize
transport cost, then pure travel time, then final elapsed time. Waiting
consumes elapsed time. Times and costs are integer quantities.

[Mathematical formulation, proof of pruning and complexity](docs/algorithms.md)
· [Input schema and CLI](docs/input.md)

| Solver | Mechanism | Guarantee upon completion |
|---|---|---|
| exact | Depth-first bitmask search, relaxed shortest paths, Pareto dominance | Lexicographic optimum or infeasibility |
| beam | Width-bounded layered search | Validated route, if found |
| greedy | Single best immediate extension | Validated route, if found |
| exhaustive | Enumerate all legal partial routes | Lexicographic optimum or infeasibility |
| reference | Independent arc-flow MILP with integer service times | HiGHS proves each objective phase, or infeasibility |

```mermaid
flowchart TD
    P["JSON / Python problem"] --> S["Validated model"]
    S --> C["Custom search"]
    S --> M["Independent MILP"]
    C --> V["Route feasibility validator"]
    M --> V
    V --> R["Result and proof status"]
```

`src/atlas/model.py` defines schema and validator.
`search.py` contains all custom solvers.
`reference.py` builds a separate MILP; it never calls custom search.
`cli.py` handles JSON and budget sweeps. Core search shares only the model
and validator with the reference implementation.

## Case study · 90 days

A fictional relative-day itinerary spans Africa, Southeast Asia, Central Asia
and Europe. Real cities are used, but transport edges, costs, durations,
utilities and time windows are synthetic. Budgets cover transport only.
No actual travel dates, flight availability or personal information are used.

Nairobi and Lisbon are fixed endpoints; Moshi, Bangkok, Almaty, Samarkand and
Budapest are required. Optional cities compete for scarce time and funds.
The exact solver returned these proven budget-constrained results:

| Budget (USD) | Utility | Spend | Transit days | Finish day |
|---:|---:|---:|---:|---:|
| 1,000 | infeasible | — | — | — |
| 1,500 | 69 | 1,474 | 11 | 72 |
| 2,000 | 109 | 1,863 | 19 | 74 |
| 2,500 | 141 | 2,424 | 25 | 89 |
| 3,000 | 148 | 2,599 | 23 | 90 |
| 3,500 | 148 | 2,599 | 23 | 90 |
| 4,500 | 148 | 2,599 | 23 | 90 |

HiGHS independently confirmed the entire objective vector at the $3,000
budget. Higher budgets do not improve utility here because time becomes
binding. The chart shows service intervals and waiting, not flight schedules.

![Budget sweep and selected 90-day itinerary](benchmarks/case.png)

[Scenario JSON](examples/ninety_days.json) ·
[Full results and schedules](benchmarks/case_results.json) ·
[Independent reference result](benchmarks/case_reference.json)

## Reproduce

```bash
python -m pip install -e '.[dev]'
python -m pytest --cov=atlas --cov-branch --cov-report=term-missing
python -m benchmarks.run
python examples/generate_case.py
python -m benchmarks.case_study
python -m build
```

The benchmark harness generates dense directed graphs with incomplete arcs,
a guaranteed feasible mandatory backbone, seeded utility and resource values,
and restricted optional service windows. Three seeds per size; one timed call
per algorithm/instance, median over seeds. Timing covers initialization,
search and validation, excluding package import and input generation.
Runs were invoked in the same process, interleaved by problem; the reference's
first call may include lazy imports. No warm-up or concurrency isolation.
Hardware and versions are in [environment.json](benchmarks/environment.json).
Raw data in [results.csv](benchmarks/results.csv), machine-readable
[summary.json](benchmarks/summary.json) and [summary table](benchmarks/summary.md).
Exhaustive ≤9 nodes, MILP ≤12 nodes, all custom solvers capped at 20,000
expanded states, beam width 64 and MILP limit 10 seconds per instance.
Case study uses 200,000 custom states and 15 seconds for one independent check.
For incomplete solves, gaps are computed only when another method proved
the optimum. Utility gap alone does not establish full lexicographic agreement.

## Limitations

Static direct arcs, one visit per destination, additive transportation cost,
positive stay lengths and integer time. No live timetables, lodging costs,
visas, routing via unvisited cities, stochastic disruptions or dynamic pricing.
Beam search can miss feasible routes. Exact search has exponential/factorial
worst-case growth; a limit means the proof is unfinished. The MILP uses
floating-point numerical optimization, so extreme magnitudes are unsupported.
Budget sweeps sample the utility frontier rather than enumerate all
multi-objective Pareto optima. Test data and case inputs are illustrative.

Local verification: [44 tests passed and 97% combined line/branch coverage](docs/verification.md).

MIT licensed.

## Interactive backpacking planner (v1.2)

The [Trip Planner](https://willemberry.github.io/Atlas/planner/) executes the same
Python solver and independent route validator in a Web Worker using Pyodide
0.27.7. The [Research Dashboard](https://willemberry.github.io/Atlas/demo/)
preserves the original measured results.

- Explore 194 approximate city-centre locations with a world map, country and
  region filters, zoom and pan. Add cities or custom coordinates.
- Choose a start, finish, departure date, finish deadline, priority, minimum
  stays, must-visit cities and editable directed transportation legs.
- Load six trip starters (90-day international expedition, Southeast Asia,
  Central Asia, Europe, Africa and custom) or the original research scenario.
- Schedule fixed check-in commitments and arrival deadlines. A fixed check-in
  constrains the service interval; an early arrival can wait until check-in.
- Estimate lodging and living spending per elapsed day, including transit and
  waiting. These are separate from the transportation budget and are not
  constraints or objectives of the mathematical solver.
- Save up to eight named local snapshots and compare two or more by running
  the actual solver for each. Export scenario JSON, itinerary JSON, CSV or
  print a calendar-dated itinerary with notes to PDF using the browser.

![Atlas backpacking planner with a computed 90-day route](docs/planner.png)

![A verified route summary including illustrative daily expenses](docs/planner-results.png)

The Pages build packages the pinned Pyodide runtime (about 14 MB including
WebAssembly and standard library), the original standard-library Python source
and static assets. No backend, external optimization API, third-party map tiles,
or uploads of user scenarios are required. Initial runtime loading requires network
access to the hosted static files. Pyodide is distributed under
[MPL-2.0 with upstream source](https://github.com/pyodide/pyodide/tree/0.27.7);
its Python and bundled components retain their upstream licenses. Geographic
land data is Natural Earth 1:110m (public domain), packaged by
[world-atlas](https://github.com/topojson/world-atlas); city coordinates are
approximate and the map lines show itinerary sequence, not actual flight routes.

Run locally from the repository root (Node.js 22+ and Python 3.10+):

```bash
npm ci
npm run build:pages
python -m http.server 8000 --directory _site
```

Open [localhost:8000](http://localhost:8000/) or
[localhost:8000/demo/](http://localhost:8000/demo/). Run browser integration
tests with `npx playwright install chromium && npm run test:browser` after
building. Hosted CI uses the pinned packaged Chromium. The integration tests
launch the actual Python Web Worker, export equivalent problems to the Python
CLI, and compare full routes and objective totals. They check scenario edits,
date commitments, directed legs, map selection, presets, three-way comparison,
infeasibility, CSV and JSON exports, print invocation, local storage, and mobile
layout. The original Python test suite remains unchanged.

The planner caps selected cities at 24, time horizons at 365 days, exact
search at 20,000 states and beam search at width 64 / 3,000 expanded states.
A 30-second computation deadline and cancel button terminate the worker;
interrupted searches yield no proof. Synthetic estimates use straight-line
great-circle distance and simple cost/time formulas; they are not flight quotes.
Any directed edge can be edited or excluded. Optimality is relative to the
input graph, costs, preferences, windows and fixed endpoints. Elapsed time
includes stays, transit and waiting; dates use whole relative UTC days. The
90-day starter is illustrative, not a personal travel schedule. Country
and regional labels are geographic catalogue metadata, not visa guidance.
Scenarios remain in browser storage when explicitly saved or in files when
exported. No data is transmitted to an optimization service.
