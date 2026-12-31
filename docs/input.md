# JSON input

See [mini.json](../examples/mini.json). All fields are required except
`mandatory`, which defaults to false. Unknown root/edge fields are rejected.
The root must be a JSON object; `destinations` and `edges` must be arrays of objects.
The CLI rejects duplicate JSON keys at any nesting level.
Names are unique nonblank strings; terminals must differ. All numeric inputs
are nonnegative integers (JSON booleans do not count as integers).

| Field | Definition |
|---|---|
| start, end | Required terminal names |
| horizon | Maximum completion time, measured from time zero |
| budget | Maximum total transport cost |
| destinations | List of name, utility, stay, opens, closes, mandatory |
| edges | Directed records with from, to, time, cost |

Use any consistent integer units (hours and cents, for example). Stay must be
positive and fit its service window. A window includes the full stay:
arrival before opens triggers waiting; departing after closes is infeasible.
Edges are explicit direct legs, not symmetric by default. Missing reverse edges
are not inferred. No self-loops or duplicate edges. Endpoint stays count.
An infeasible instance is valid input and produces a solver status, not an error.

```bash
atlas examples/mini.json --algorithm exact
atlas examples/ninety_days.json --algorithm beam --width 64
atlas examples/ninety_days.json --budgets 1500 2000 3000
atlas examples/mini.json --algorithm reference --time-limit 10
```

Output JSON contains status, time, counters and a validated itinerary (or null).
Each visit reports raw arrival, service begin and departure. Total travel is
only in-transit time, finish includes waits and stays. A list of budget results
includes the tested budget. Use `--max-states` to cap custom expansions.
`--time-limit` is for the reference solver only. For reproducibility, seed
instance generation and use a deterministic input order.
