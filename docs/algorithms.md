# Model and proof obligations

Given a directed graph G=(V,E), distinct terminals s,t, mandatory set M,
integer node utilities u≥0, stays d≥1, service windows [a,b], edge travel
times τ≥0 and costs c≥0, choose a simple s–t path P containing M.
All resources are additive except schedule time, which follows

```math
T_s = a_s,\quad T_j=\max(a_j,T_i+d_i+\tau_{ij})
```

Here T is the beginning of service, arrival at s is zero, and
every visited node must satisfy

```math
T_i+d_i\le \min(b_i,H),\qquad \sum_{(i,j)\in P}c_{ij}\le B.
```

Maximize the lexicographic vector
(Σu, −Σc, −Στ, −(T_t+d_t)). Endpoint stays and utilities count.
Cost is edge cost only. Waiting is free but uses the horizon. Equal
objective vectors may have different optimal routes. No cycles or transfers
through unvisited nodes are allowed in actual itineraries. The independent
validator scans a route and computes the earliest feasible schedule.
Waiting voluntarily beyond the earliest schedule cannot improve the objective
under static times, nonnegative costs and no opening-dependent utility.

## Exact branch-and-bound

A label is (visited bitmask, last node, completion time, cost, travel time,
utility, path). Extend along a directed arc to an unvisited node. End is only
legal once all required bits are set. A stack implements depth-first search;
children are ordered by optimistic utility then current score.

Two all-pairs shortest-path matrices remove time windows, stay durations and
the no-repeat rule. Relaxed travel and cost paths need not agree. For each
unvisited node j, test whether it can individually be reached within its window
and whether a relaxed continuation to t fits the remaining horizon and budget.
Every feasible continuation passes these necessary tests since relaxation only
decreases resource requirements. Sum utilities of individually reachable
nodes with current utility to obtain an upper bound. The bound is intentionally
loose: mutually incompatible nodes can both contribute. If any required node
fails the check, no completion exists. Prune only when this upper bound is
strictly below incumbent utility, preserving all secondary objectives.

At identical (mask,last), accumulated utility is identical. A label can be
discarded if an existing label has no greater time, cost or travel. For any
suffix, earlier completion cannot cause a later arrival under max-with-opening,
and every extension has nonnegative cost and time. The dominating label
therefore admits the same suffix with at least as good a full objective vector.
A Pareto list retains incomparable triples. Terminal labels are compared
directly, including ties on utility.

Exhaustion of the stack proves optimality (or infeasibility); hitting a state
cap does neither. An incumbent is independently validated before return.
The number of simple ordered partial paths is factorial in |V| in the worst
case. The mask makes state identity compact, but there can be many incomparable
resource triples per mask. Floyd–Warshall takes O(n³) time and O(n²) space.
Each expansion considers O(n) successors, evaluates O(n) bounds for each,
and scans a Pareto list of potentially exponential size. Stack and stored
frontiers can be exponential; there is no polynomial guarantee.

## Approximation and baselines

Beam search keeps the best W nonterminal labels per visit depth, sorted by
(optimistic utility, utility, −cost, −travel, −finish). It validates every
terminal candidate it considers and retains the best across depths. It drops
other candidates irreversibly and makes no optimality or infeasibility claim.
With a depth ≤n, O(Wn) candidates per depth, O(n) bound per candidate and sort,
time is O(n³ + Wn³ + Wn² log(Wn)), working space O(n² + Wn²) including copied
paths and distance matrices. Greedy keeps one child using current objective
rather than the optimistic bound; it may strand mandatory nodes. Exhaustive
enumeration uses the same legal extensions without dominance or bound pruning.
It is a baseline for small instances and proves optimality on exhaustion.

## Independent MILP

The optional SciPy/HiGHS formulation uses binary x_ij for each allowed arc,
binary y_i for each selected destination and integer T_i for time of service.
Fix y_s=y_t=1 and y_i=1 for mandatory nodes. Require exactly y_i incoming and
outgoing arcs, except zero incoming to s and zero outgoing from t. Set
a_i y_i ≤ T_i ≤ min(b_i−d_i,H−d_i) y_i for selectable nodes; impossible nodes
are unselectable. Arc precedence is

```math
T_j\ge T_i+d_i+\tau_{ij}-M_{ij}(1-x_{ij})
```

with M_ij = upper_bound(T_i)+d_i+τ_ij, sufficient because T_j≥0.
Positive stays rule out even zero-travel disconnected cycles. The flow balances
therefore force a single s–t path. Impose Σc_ij x_ij≤B. Optimize four times,
fixing each proven integer optimum as an equality before the next phase.
The fourth phase minimizes T_t. Integer times are valid because all inputs are
integer and an earliest schedule is integer. The actual path is reconstructed
from selected arcs and checked independently. No numerical exact arithmetic
claim is made for HiGHS: very large integer coefficients can cause numerical
problems. Use reasonable resource scales.

## Multiple objectives

The budget sweep is an epsilon-constraint method: solve the lexicographic
objective at each user-specified maximum cost. It yields optimum utility
under each tested budget if all solves complete. It is a sampled trade-off,
not the full three-dimensional Pareto frontier. Travel time and final elapsed
time are distinct tie-breakers. Changing objectives or adding state-dependent
travel, dates, visa rules or repeated destinations requires a different model.

## Status and counters

| Status | Interpretation |
|---|---|
| optimal | Exact/exhaustive exhausted search, or MILP completed all phases |
| infeasible | Exact/exhaustive exhausted without route, or MILP proved impossibility |
| limit | State cap or MILP elapsed limit; incumbent may be absent |
| feasible | Approximation found validated route |
| no_solution_found | Approximation found no route; infeasibility unproven |

Expanded counts nonterminal labels processed. Generated counts unvisited
destination attempts (including missing edges). Infeasible counts rejected
extensions; bound_pruned counts relaxed failures or strict incumbent bounds;
dominated counts discarded labels; beam_pruned counts width truncations.
Their sum is not a percentage of unique states. Reference counters are
unavailable and reported blank in benchmark data. Custom state limits are
deterministic; measured seconds and MILP time limits are not.
