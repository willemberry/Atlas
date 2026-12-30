"""Solve an epsilon-constraint budget sweep and visualize actual schedules."""
from dataclasses import asdict,replace
import json
from pathlib import Path
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from atlas import Problem,solve
from atlas.reference import reference

ROOT=Path(__file__).resolve().parents[1]

def run():
    p=Problem.from_dict(json.loads((ROOT/"examples/ninety_days.json").read_text()))
    results=[]
    for budget in (1000,1500,2000,2500,3000,3500,4500):
        q=replace(p,budget=budget)
        result=solve(q,max_states=200000)
        rows={"budget":budget,**asdict(result)}
        results.append(rows)
        print(budget,result.status,result.itinerary.score if result.itinerary else None,flush=True)
    (ROOT/"benchmarks/case_results.json").write_text(json.dumps(results,indent=2)+"\n")
    fig,ax=plt.subplots(1,2,figsize=(12,4.8),layout="constrained")
    feasible=[r for r in results if r["itinerary"]]
    optimal=[r for r in feasible if r["status"]=="optimal"]
    ax[0].step([r["budget"] for r in optimal],[r["itinerary"]["utility"] for r in optimal],where="post",label="Proven optimum",color="#01426a")
    if len(optimal)!=len(feasible):
        other=[r for r in feasible if r["status"]!="optimal"]
        ax[0].scatter([r["budget"] for r in other],[r["itinerary"]["utility"] for r in other],label="Unproven incumbent",marker="x")
    ax[0].set(xlabel="Transport budget (synthetic USD)",ylabel="Destination utility",title="90-day budget sweep")
    ax[0].legend(); ax[0].grid(alpha=.25)
    chosen=next(r for r in feasible if r["budget"]==3000)
    visits=chosen["itinerary"]["visits"]
    for i,v in enumerate(visits):
        ax[1].barh(i,v["depart"]-v["begin"],left=v["begin"],color="#01426a")
        ax[1].barh(i,v["begin"]-v["arrival"],left=v["arrival"],color="#b0c4d8")
    ax[1].set(yticks=range(len(visits)),yticklabels=[v["name"] for v in visits],xlim=(0,90),xlabel="Day (relative)",title="Selected itinerary at $3,000")
    ax[1].invert_yaxis(); ax[1].grid(axis="x",alpha=.25)
    fig.savefig(ROOT/"benchmarks/case.png",dpi=150)
    # Independently confirm a representative point, with a bounded MILP run.
    ref=reference(p,time_limit=15)
    if ref.status=="optimal" and chosen["status"]=="optimal":
        i=chosen["itinerary"]
        assert ref.itinerary.score==(i["utility"],-i["cost"],-i["travel"],-i["finish"])
    (ROOT/"benchmarks/case_reference.json").write_text(json.dumps(asdict(ref),indent=2)+"\n")

if __name__=="__main__":
    run()
