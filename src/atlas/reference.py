"""Independent arc-flow MILP using SciPy/HiGHS (optional dependency)."""
from time import perf_counter
from .model import Problem, validate
from .search import Result, Stats


def reference(problem: Problem, *, time_limit: float = 30) -> Result:
    import numpy as np
    from scipy.optimize import Bounds, LinearConstraint, milp
    from scipy.sparse import lil_matrix

    if not 0 < time_limit < float("inf"):
        raise ValueError("time_limit must be finite and positive")
    start = perf_counter()
    p = problem
    ds = p.destinations
    n = len(ds)
    ids = {d.name:i for i,d in enumerate(ds)}
    a,b = ids[p.start],ids[p.end]
    arcs = [(ids[u],ids[v],e) for (u,v),e in p.edges.items() if u!=p.end and v!=p.start]
    m = len(arcs)
    # [arc selections, destination selections, service start times]
    size = m+2*n
    rows, lows, highs = [],[],[]
    lo = np.zeros(size)
    hi = np.ones(size)
    for i,d in enumerate(ds):
        hi[m+n+i] = max(0,min(p.horizon,d.closes)-d.stay)
        if d.mandatory or i in {a,b}:
            lo[m+i] = 1
        if d.opens > hi[m+n+i] or d.stay > min(p.horizon,d.closes):
            if lo[m+i]:
                return Result("reference","infeasible",None,Stats(),perf_counter()-start)
            hi[m+i] = 0

    def row(coeff, lower=-np.inf, upper=np.inf):
        rows.append(coeff)
        lows.append(lower)
        highs.append(upper)

    for i,d in enumerate(ds):
        if i != a:
            row({**{k:1 for k,(_,v,_) in enumerate(arcs) if v==i},m+i:-1},0,0)
        if i != b:
            row({**{k:1 for k,(u,_,_) in enumerate(arcs) if u==i},m+i:-1},0,0)
        row({m+n+i:1,m+i:-d.opens},0)
        row({m+n+i:1,m+i:-hi[m+n+i]},upper=0)
    for k,(u,v,e) in enumerate(arcs):
        dur = ds[u].stay+e.time
        big_m = hi[m+n+u]+dur
        row({m+n+v:1,m+n+u:-1,k:-big_m},dur-big_m)
    row({k:e.cost for k,(_,_,e) in enumerate(arcs)},upper=p.budget)

    objectives=[]
    for weights in (
        {m+i:-d.utility for i,d in enumerate(ds)},
        {k:e.cost for k,(_,_,e) in enumerate(arcs)},
        {k:e.time for k,(_,_,e) in enumerate(arcs)},
        {m+n+b:1},
    ):
        c = np.zeros(size)
        for j,value in weights.items():
            c[j]=value
        objectives.append(c)

    incumbent = None
    for c in objectives:
        remaining = time_limit-(perf_counter()-start)
        if remaining<=0:
            return Result("reference","limit",incumbent,Stats(),perf_counter()-start)
        matrix = lil_matrix((len(rows),size))
        for i,coeff in enumerate(rows):
            for j,value in coeff.items():
                matrix[i,j]=value
        res = milp(c,integrality=np.ones(size),bounds=Bounds(lo,hi),
                   constraints=LinearConstraint(matrix.tocsr(),lows,highs),
                   options={"time_limit":remaining,"mip_rel_gap":0})
        if res.x is not None:
            links = {u:v for k,(u,v,_) in enumerate(arcs) if res.x[k]>.5}
            route=[a]
            while route[-1]!=b:
                nxt=links[route[-1]]
                if nxt in route:
                    raise AssertionError("reference returned cycle")
                route.append(nxt)
            candidate=validate(p,(ds[i].name for i in route))
            if incumbent is None or candidate.score>incumbent.score:
                incumbent=candidate
        if res.status==2:
            if incumbent is not None:
                raise AssertionError("reference lost a feasible incumbent")
            return Result("reference","infeasible",None,Stats(),perf_counter()-start)
        if res.status==1:
            return Result("reference","limit",incumbent,Stats(),perf_counter()-start)
        if res.status!=0:
            raise RuntimeError(f"HiGHS failure: {res.message}")
        optimum=int(round(res.fun))
        row({j:float(v) for j,v in enumerate(c) if v},optimum,optimum)
    return Result("reference","optimal",incumbent,Stats(),perf_counter()-start)
