"""Custom exact and approximate solvers (no optimization library needed)."""
from dataclasses import dataclass
from math import inf
from time import perf_counter

from .model import Problem, Itinerary, validate


@dataclass
class Stats:
    expanded: int = 0
    generated: int = 0
    infeasible: int = 0
    bound_pruned: int = 0
    dominated: int = 0
    beam_pruned: int = 0

    @property
    def pruned(self):
        return self.infeasible + self.bound_pruned + self.dominated + self.beam_pruned


@dataclass(frozen=True)
class Result:
    algorithm: str
    status: str
    itinerary: Itinerary | None
    stats: Stats
    seconds: float


@dataclass(frozen=True)
class Label:
    mask: int
    last: int
    finish: int
    cost: int
    travel: int
    utility: int
    path: tuple[int, ...]

    @property
    def score(self):
        return self.utility, -self.cost, -self.travel, -self.finish

    @property
    def resources(self):
        return self.finish, self.cost, self.travel


class Search:
    def __init__(self, p: Problem):
        self.p = p
        self.ds = p.destinations
        self.n = len(self.ds)
        ids = {d.name:i for i,d in enumerate(self.ds)}
        self.start, self.end = ids[p.start], ids[p.end]
        self.edges = {(ids[a],ids[b]):e for (a,b),e in p.edges.items()}
        self.required = (1 << self.end) | (1 << self.start)
        for i,d in enumerate(self.ds):
            if d.mandatory:
                self.required |= 1 << i
        # Shortest paths ignoring windows, visits, and revisitation are optimistic.
        self.dt = self.distances("time")
        self.dc = self.distances("cost")
        self.stats = Stats()

    def distances(self, field):
        n = self.n
        dist = [[0 if i==j else inf for j in range(n)] for i in range(n)]
        for (i,j),e in self.edges.items():
            dist[i][j] = getattr(e, field)
        for k in range(n):
            for i in range(n):
                for j in range(n):
                    dist[i][j] = min(dist[i][j], dist[i][k]+dist[k][j])
        return dist

    def root(self):
        d = self.ds[self.start]
        finish = d.opens + d.stay
        if finish > self.p.horizon:
            return None
        return Label(1 << self.start,self.start,finish,0,0,d.utility,(self.start,))

    def successors(self, l):
        for j,d in enumerate(self.ds):
            if l.mask & (1 << j):
                continue
            self.stats.generated += 1
            mask = l.mask | (1 << j)
            e = self.edges.get((l.last,j))
            if e is None or (j == self.end and mask & self.required != self.required):
                self.stats.infeasible += 1
                continue
            cost = l.cost + e.cost
            finish = max(l.finish + e.time,d.opens) + d.stay
            if cost > self.p.budget or finish > min(d.closes,self.p.horizon):
                self.stats.infeasible += 1
                continue
            yield Label(mask,j,finish,cost,l.travel+e.time,l.utility+d.utility,l.path+(j,))

    def upper(self,l):
        """Sum utility of individually reachable unvisited destinations.

        Returns -1 if a required destination cannot be reached even in a
        relaxation. Travel and cost bounds may use different relaxed paths.
        """
        total = l.utility
        for j,d in enumerate(self.ds):
            if l.mask & (1 << j):
                continue
            finish = max(l.finish+self.dt[l.last][j],d.opens)+d.stay
            possible = (finish <= min(d.closes,self.p.horizon)
                        and finish+self.dt[j][self.end] <= self.p.horizon
                        and l.cost+self.dc[l.last][j]+self.dc[j][self.end] <= self.p.budget)
            if possible:
                total += d.utility
            elif self.required & (1 << j):
                return -1
        return total

    def rank(self,l):
        return (self.upper(l),*l.score)

    def itinerary(self,l):
        result = validate(self.p,(self.ds[j].name for j in l.path))
        if result.score != l.score:
            raise AssertionError("search state disagrees with independent validator")
        return result


def solve(problem: Problem, algorithm: str = "exact", *, width: int = 128,
          max_states: int | None = None) -> Result:
    """Solve or return an explicitly labeled incomplete result.

    max_states counts expanded nonterminal states, with no wall-clock cutoff.
    Exact/exhaustive prove optimality only on completion.
    """
    if algorithm not in {"exact","exhaustive","beam","greedy"}:
        raise ValueError("unknown algorithm")
    if type(width) is not int or width < 1:
        raise ValueError("width must be positive")
    if max_states is not None and (type(max_states) is not int or max_states < 1):
        raise ValueError("max_states must be positive")
    timer = perf_counter()
    s = Search(problem)
    root = s.root()
    best = None
    limited = False

    def consider(l):
        nonlocal best
        if best is None or l.score > best.score:
            best = l

    def allowed():
        nonlocal limited
        if max_states is not None and s.stats.expanded >= max_states:
            limited = True
            return False
        s.stats.expanded += 1
        return True

    if root and algorithm in {"exact","exhaustive"}:
        stack = [root]
        fronts = {}
        while stack:
            l = stack.pop()
            if l.last == s.end:
                consider(l)
                continue
            if algorithm == "exact":
                upper = s.upper(l)
                # Strict utility comparison preserves lexicographic ties.
                if upper < 0 or (best is not None and upper < best.utility):
                    s.stats.bound_pruned += 1
                    continue
                key = (l.mask,l.last)
                front = fronts.setdefault(key,[])
                if any(all(a<=b for a,b in zip(r,l.resources)) for r in front):
                    s.stats.dominated += 1
                    continue
                front[:] = [r for r in front if not all(a<=b for a,b in zip(l.resources,r))]
                front.append(l.resources)
            if not allowed():
                break
            children = list(s.successors(l))
            if algorithm == "exact":
                children.sort(key=s.rank)
            stack.extend(children)
    elif root:
        level = [root]
        while level and not limited:
            next_level = []
            for l in level:
                if not allowed():
                    break
                for child in s.successors(l):
                    if child.last == s.end:
                        consider(child)
                    elif algorithm == "greedy" or s.upper(child) >= 0:
                        next_level.append(child)
                    else:
                        s.stats.bound_pruned += 1
            # Greedy selects one immediate best utility gain; beam ranks by
            # optimistic remaining utility then current score.
            next_level.sort(key=(lambda l:l.score) if algorithm=="greedy" else s.rank,
                            reverse=True)
            keep = 1 if algorithm == "greedy" else width
            s.stats.beam_pruned += max(0,len(next_level)-keep)
            level = next_level[:keep]
    proof = algorithm in {"exact","exhaustive"}
    status = ("limit" if limited else
              ("optimal" if best else "infeasible") if proof else
              ("feasible" if best else "no_solution_found"))
    return Result(algorithm,status,s.itinerary(best) if best else None,
                  s.stats,perf_counter()-timer)
