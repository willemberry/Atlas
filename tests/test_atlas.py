import json
from dataclasses import replace
from pathlib import Path

import pytest
from atlas import Destination as D, Edge as E, Problem, solve, validate
from atlas.reference import reference
from atlas.cli import main
from benchmarks.instances import random_problem


def example():
    return Problem((D("s",0,1,0,20),D("a",5,3,5,15,True),
                    D("b",5,1,0,20),D("t",0,1,0,20)),
        {("s","a"):E(2,2),("a","t"):E(2,2),("a","b"):E(1,2),
         ("b","t"):E(1,1),("s","b"):E(1,1),("b","a"):E(1,2)},
        "s","t",20,7)


@pytest.mark.parametrize("seed",range(12))
def test_reference_agreement(seed):
    p=random_problem(7,seed)
    exact=solve(p)
    brute=solve(p,"exhaustive")
    ref=reference(p)
    assert exact.status==brute.status==ref.status=="optimal"
    assert exact.itinerary.score==brute.itinerary.score==ref.itinerary.score
    assert exact.itinerary==validate(p,exact.itinerary.route)
    assert solve(p).itinerary==exact.itinerary
    for method in ("beam","greedy"):
        result=solve(p,method,width=4)
        if result.itinerary:
            assert result.itinerary==validate(p,result.itinerary.route)
            assert result.itinerary.score<=exact.itinerary.score


@pytest.mark.parametrize("method",["exact","exhaustive","beam","greedy","reference"])
def test_waiting_and_mandatory(method):
    p=example()
    result=reference(p) if method=="reference" else solve(p,method)
    assert result.itinerary.utility==10
    assert result.itinerary.visits[result.itinerary.route.index("a")].begin>=5
    assert result.itinerary==validate(p,result.itinerary.route)


@pytest.mark.parametrize("change",[{"budget":1},{"horizon":3},{"edges":{("s","t"):E(1,0)}}])
def test_infeasible(change):
    p=replace(example(),**change)
    for method in ("exact","exhaustive"):
        assert solve(p,method).status=="infeasible"
    assert reference(p).status=="infeasible"
    assert solve(p,"beam").status=="no_solution_found"


@pytest.mark.parametrize("route,pattern",[
    (["s","t"],"mandatory"),(["a","t"],"endpoints"),
    (["s","a","a","t"],"duplicate"),(["s","z","t"],"unknown"),
    (["s","a","t","b","t"],"duplicate"),(["s","a","t"],"budget"),
])
def test_validator_errors(route,pattern):
    p=replace(example(),budget=1) if pattern=="budget" else example()
    with pytest.raises(ValueError,match=pattern):
        validate(p,route)


def test_window_and_missing_edge():
    p=example()
    with pytest.raises(ValueError,match="missing directed"):
        validate(replace(p,edges={}),["s","a","t"])
    with pytest.raises(ValueError,match="time window"):
        validate(replace(p,horizon=6),["s","a","t"])


def test_zero_edges_and_ties():
    ds=(D("s",0,1,0,10),D("a",0,1,0,10),D("b",0,1,0,10),D("c",0,1,0,10),D("t",0,1,0,10))
    edges={(u.name,v.name):E(0,0) for u in ds for v in ds if u!=v}
    p=Problem(ds,edges,"s","t",10,0)
    assert solve(p).itinerary.route==("s","t")
    assert reference(p).itinerary.score==solve(p).itinerary.score
    # Multiple paths with the same mask and end can be dominated.
    result=solve(p)
    assert result.stats.dominated>0


def test_objective_order():
    ds=(D("s",0,1,0,20),D("a",5,1,0,20),D("b",5,1,0,20),D("c",5,1,0,20),D("t",0,1,0,20))
    p=Problem(ds,{("s","a"):E(1,3),("a","t"):E(1,0),
                  ("s","b"):E(3,2),("b","t"):E(2,0),
                  ("s","c"):E(1,2),("c","t"):E(1,0)},"s","t",20,3)
    assert solve(p).itinerary.route==("s","c","t")
    assert reference(p).itinerary.score==solve(p).itinerary.score


def test_limit_and_bad_options():
    p=example()
    for method in ("exact","exhaustive","beam","greedy"):
        assert solve(p,method,max_states=1).status=="limit"
    for kwargs in ({"algorithm":"oops"},{"width":0},{"max_states":0}):
        with pytest.raises(ValueError):
            solve(p,**kwargs)
    with pytest.raises(ValueError):
        reference(p,time_limit=0)


@pytest.mark.parametrize("args",[
    ("",2,1,0,4),("a",-1,1,0,4),("a",1,0,0,4),("a",1,3,2,4),
    ("a",1,1,0,4,1),("a",True,1,0,4)
])
def test_bad_destination(args):
    with pytest.raises(ValueError):
        D(*args)


def test_bad_problem():
    p=example()
    for changes in ({"budget":-1},{"start":"t"},{"start":"x"},
                    {"destinations":p.destinations+(p.destinations[0],)},
                    {"edges":{("s","s"):E(1,1)}},
                    {"edges":{("s","x"):E(1,1)}}):
        with pytest.raises(ValueError):
            replace(p,**changes)
    with pytest.raises(ValueError):
        E(0,-1)


def test_json_cli(capsys,tmp_path):
    p=Path("examples/mini.json")
    main([str(p)])
    assert json.loads(capsys.readouterr().out)["status"]=="optimal"
    main([str(p),"--algorithm","beam","--budgets","2","8","8"])
    assert len(json.loads(capsys.readouterr().out))==2
    main([str(p),"--algorithm","reference"])
    assert json.loads(capsys.readouterr().out)["status"]=="optimal"
    data=json.loads(p.read_text())
    for change in ({"extra":1},{"edges":data["edges"]*2},{"destinations":[{}]}):
        with pytest.raises(ValueError):
            Problem.from_dict({**data,**change})
    bad=tmp_path/"bad.json"
    bad.write_text("{}")
    with pytest.raises(SystemExit):
        main([str(bad)])


@pytest.mark.parametrize("seed",range(5))
def test_permutation_oracle(seed):
    from itertools import permutations
    p=random_problem(6,seed)
    candidates=[d.name for d in p.destinations if d.name not in (p.start,p.end)]
    best=None
    for k in range(len(candidates)+1):
        for middle in permutations(candidates,k):
            try:
                candidate=validate(p,(p.start,*middle,p.end))
            except ValueError:
                continue
            if best is None or candidate.score>best.score:
                best=candidate
    assert solve(p).itinerary.score==best.score


def test_impossible_start_and_short_window():
    p=example()
    p=replace(p,horizon=0)
    assert solve(p).status=="infeasible"
    assert reference(p).status=="infeasible"
    p=replace(example(),destinations=tuple(replace(d,opens=15) if d.name=="t" else d for d in example().destinations),
              horizon=14)
    assert reference(p).status=="infeasible"
    assert solve(p).status=="infeasible"
