"""Input schema and independent schedule/constraint validation."""
from dataclasses import dataclass
from types import MappingProxyType
from typing import Iterable, Mapping


def nonnegative(value: int, name: str) -> None:
    if type(value) is not int or value < 0:
        raise ValueError(f"{name} must be a nonnegative integer")


@dataclass(frozen=True)
class Destination:
    name: str
    utility: int
    stay: int
    opens: int
    closes: int
    mandatory: bool = False

    def __post_init__(self):
        if not isinstance(self.name, str) or not self.name.strip():
            raise ValueError("destination name must be nonempty")
        for key in ("utility", "stay", "opens", "closes"):
            nonnegative(getattr(self, key), key)
        if self.stay == 0 or self.opens + self.stay > self.closes:
            raise ValueError("window must accommodate a positive stay")
        if type(self.mandatory) is not bool:
            raise ValueError("mandatory must be a boolean")


@dataclass(frozen=True)
class Edge:
    time: int
    cost: int

    def __post_init__(self):
        nonnegative(self.time, "travel time")
        nonnegative(self.cost, "travel cost")


@dataclass(frozen=True)
class Problem:
    destinations: tuple[Destination, ...]
    edges: Mapping[tuple[str, str], Edge]
    start: str
    end: str
    horizon: int
    budget: int

    def __post_init__(self):
        object.__setattr__(self, "destinations", tuple(self.destinations))
        object.__setattr__(self, "edges", MappingProxyType(dict(self.edges)))
        nonnegative(self.horizon, "horizon")
        nonnegative(self.budget, "budget")
        names = {d.name for d in self.destinations}
        if len(names) != len(self.destinations):
            raise ValueError("duplicate destination")
        if self.start == self.end or not {self.start, self.end} <= names:
            raise ValueError("distinct known start/end required")
        for (a, b), edge in self.edges.items():
            if a == b or a not in names or b not in names or not isinstance(edge, Edge):
                raise ValueError("invalid directed edge")

    @classmethod
    def from_dict(cls, data: dict) -> "Problem":
        try:
            if not isinstance(data, dict) or set(data) != {"destinations", "edges", "start", "end", "horizon", "budget"}:
                raise ValueError("unexpected or missing problem fields")
            for field in ("destinations", "edges"):
                if not isinstance(data[field], list) or any(
                    not isinstance(record, dict) for record in data[field]
                ):
                    raise ValueError(f"{field} must be an array of objects")
            ds = tuple(Destination(**d) for d in data["destinations"])
            edges = {}
            for record in data["edges"]:
                a, b = record["from"], record["to"]
                if (a,b) in edges or set(record) != {"from","to","time","cost"}:
                    raise ValueError("duplicate or invalid edge record")
                edges[a,b] = Edge(record["time"], record["cost"])
            return cls(ds, edges, data["start"], data["end"], data["horizon"], data["budget"])
        except (KeyError, TypeError) as exc:
            raise ValueError("invalid problem schema") from exc


@dataclass(frozen=True)
class Visit:
    name: str
    arrival: int
    begin: int
    depart: int


@dataclass(frozen=True)
class Itinerary:
    visits: tuple[Visit, ...]
    utility: int
    cost: int
    travel: int
    finish: int

    @property
    def route(self) -> tuple[str, ...]:
        return tuple(v.name for v in self.visits)

    @property
    def score(self) -> tuple[int, int, int, int]:
        return self.utility, -self.cost, -self.travel, -self.finish


def validate(problem: Problem, route: Iterable[str]) -> Itinerary:
    """Recompute the earliest feasible schedule from raw input and route only.

    Raises ValueError on every constraint violation. Endpoints' stays and
    utility count, waiting consumes time, and cost is paid on directed edges.
    """
    route = tuple(route)
    ds = {d.name: d for d in problem.destinations}
    if len(route) < 2 or route[0] != problem.start or route[-1] != problem.end:
        raise ValueError("wrong endpoints")
    if len(set(route)) != len(route) or not set(route) <= ds.keys():
        raise ValueError("duplicate or unknown destination")
    if any(d.mandatory and d.name not in route for d in ds.values()):
        raise ValueError("missing mandatory destination")
    clock = cost = travel = utility = 0
    visits = []
    for i, name in enumerate(route):
        if i:
            edge = problem.edges.get((route[i-1], name))
            if edge is None:
                raise ValueError("missing directed edge")
            clock += edge.time
            travel += edge.time
            cost += edge.cost
        d = ds[name]
        begin = max(clock, d.opens)
        depart = begin + d.stay
        if depart > min(d.closes, problem.horizon):
            raise ValueError("time window or horizon violated")
        visits.append(Visit(name, clock, begin, depart))
        clock = depart
        utility += d.utility
        if cost > problem.budget:
            raise ValueError("budget exceeded")
    return Itinerary(tuple(visits), utility, cost, travel, clock)
