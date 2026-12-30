# Release validation

Local validation used Python 3.12.16 on Linux; exact hardware and
dependency versions for measurements are in [environment.json](../benchmarks/environment.json).

- 44 passing pytest cases, including 12 independently seeded comparisons of
  exact, exhaustive and HiGHS objectives, and five direct permutation oracles.
- 96.99% combined line/branch coverage (401 statements, 164 branch opportunities).
- Wheel and source distribution built successfully.
- Benchmark runs checked returned schedules independently. The nine small
  benchmark MILP comparisons agreed on the full lexicographic vector.
- 90-day scenario solved seven budget points; the $3,000 result matched HiGHS.

The workflow is configured for Python 3.10, 3.12 and 3.13. The local run
verified Python 3.12 only; hosted CI status must be checked after publication.
