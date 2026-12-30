"""Fixed-seed instances with a feasible guaranteed backbone."""
from random import Random
from atlas import Destination, Edge, Problem


def random_problem(n, seed):
    rng=Random(seed)
    names=[f"v{i}" for i in range(n)]
    ds=[Destination(name,0 if i in (0,n-1) else rng.randint(1,20),
                    1 if i in (0,n-1) else rng.randint(1,3),0,60,i in (1,2))
        for i,name in enumerate(names)]
    # First two mandatory nodes form a feasible backbone.
    edges={(names[i],names[j]):Edge(rng.randint(1,5),rng.randint(1,12))
           for i in range(n-1) for j in range(1,n) if i!=j and rng.random()<.76}
    for i,j in [(0,1),(1,2),(2,n-1)]:
        edges[names[i],names[j]]=Edge(2,3)
    for i in range(3,n-1):
        d=ds[i]
        opens=rng.randint(0,12)
        ds[i]=Destination(d.name,d.utility,d.stay,opens,rng.randint(opens+d.stay+4,42))
    return Problem(tuple(ds),edges,names[0],names[-1],min(60,3*n+9),max(12,3*n))
