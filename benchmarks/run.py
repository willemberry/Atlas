"""Generate raw measurements and aggregate tables/figures; no network."""
import csv
import json
import platform
import statistics
import sys
from pathlib import Path
from dataclasses import asdict

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import scipy
from atlas import solve, validate
from atlas.reference import reference
from benchmarks.instances import random_problem

OUT=Path(__file__).resolve().parent
SIZES=(6,9,12,16,22,30)
SEEDS=(11,29,47)
CAP=20000
WIDTH=64
METHODS=("exact","exhaustive","reference","beam","greedy")


def run():
    rows=[]
    for n in SIZES:
        for seed in SEEDS:
            p=random_problem(n,seed)
            methods=[m for m in METHODS if not (m=="exhaustive" and n>9 or m=="reference" and n>12)]
            results={}
            for m in methods:
                r=reference(p,time_limit=10) if m=="reference" else solve(p,m,width=WIDTH,max_states=CAP)
                if r.itinerary:
                    assert r.itinerary==validate(p,r.itinerary.route)
                results[m]=r
            proven=[r.itinerary.score for r in results.values() if r.status=="optimal"]
            if proven:
                assert len(set(proven))==1
            optimal=proven[0] if proven else None
            for m,r in results.items():
                i=r.itinerary
                if i and optimal:
                    assert i.score<=optimal
                row=dict(size=n,seed=seed,algorithm=m,status=r.status,seconds=r.seconds,
                         feasible=i is not None,utility=i.utility if i else None,cost=i.cost if i else None,
                         travel=i.travel if i else None,finish=i.finish if i else None,
                         optimum_utility=optimal[0] if optimal else None,
                         utility_gap_pct=100*(optimal[0]-i.utility)/max(1,optimal[0]) if i and optimal else None,
                         lex_optimal=i.score==optimal if i and optimal else None)
                row.update({k:None if m=="reference" else v for k,v in asdict(r.stats).items()})
                rows.append(row)
            print(n,seed,[(m,r.status,round(r.seconds,3)) for m,r in results.items()],flush=True)
    with (OUT/"results.csv").open("w",newline="") as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0])); w.writeheader(); w.writerows(rows)
    cpu=platform.processor()
    if Path("/proc/cpuinfo").exists():
        cpu=next((l.split(":",1)[1].strip() for l in Path("/proc/cpuinfo").read_text().splitlines() if l.startswith("model name")),cpu)
    (OUT/"environment.json").write_text(json.dumps(dict(
        platform=platform.platform(),cpu=cpu,python=sys.version,scipy=scipy.__version__,
        matplotlib=matplotlib.__version__,sizes=SIZES,seeds=SEEDS,max_states=CAP,
        beam_width=WIDTH,reference_time_limit_seconds=10),indent=2)+"\n")
    summary=[]
    for n in SIZES:
        for m in METHODS:
            group=[r for r in rows if r["size"]==n and r["algorithm"]==m]
            if not group: continue
            gaps=[r["utility_gap_pct"] for r in group if r["utility_gap_pct"] is not None]
            summary.append(dict(size=n,algorithm=m,median_ms=statistics.median(r["seconds"] for r in group)*1000,
                feasible=sum(r["feasible"] for r in group),runs=len(group),
                proven=sum(r["status"]=="optimal" for r in group),
                median_expanded=statistics.median(r["expanded"] for r in group) if m!="reference" else None,
                median_pruned=statistics.median(r["infeasible"]+r["bound_pruned"]+r["dominated"]+r["beam_pruned"] for r in group) if m!="reference" else None,
                mean_gap=statistics.mean(gaps) if gaps else None,known_gap_count=len(gaps)))
    (OUT/"summary.json").write_text(json.dumps(summary,indent=2)+"\n")
    lines=["| n | Solver | Median ms | Feasible | Proven | Median expanded | Median pruned | Mean utility gap (known runs) |",
           "|---:|---|---:|---:|---:|---:|---:|---:|"]
    for r in summary:
        gap="—" if r["mean_gap"] is None else f'{r["mean_gap"]:.2f}% ({r["known_gap_count"]})'
        lines.append(f'| {r["size"]} | {r["algorithm"]} | {r["median_ms"]:.2f} | {r["feasible"]}/{r["runs"]} | {r["proven"]} | {r["median_expanded"] if r["median_expanded"] is not None else "—"} | {r["median_pruned"] if r["median_pruned"] is not None else "—"} | {gap} |')
    (OUT/"summary.md").write_text("\n".join(lines)+"\n")
    fig,ax=plt.subplots(1,2,figsize=(10,4),layout="constrained")
    for m in METHODS:
        v=[r for r in summary if r["algorithm"]==m]
        ax[0].plot([r["size"] for r in v],[r["median_ms"] for r in v],marker="o",label=m)
        v=[r for r in v if r["mean_gap"] is not None]
        if v: ax[1].plot([r["size"] for r in v],[r["mean_gap"] for r in v],marker="o",label=m)
    ax[0].set(yscale="log",xlabel="Destinations (including endpoints)",ylabel="Median wall time (ms)",title="Computational expense")
    ax[1].set(xlabel="Destinations",ylabel="Mean gap (%)",title="Utility gap vs proven optima")
    for a in ax:
        a.grid(alpha=.25); a.legend(fontsize=8)
    fig.savefig(OUT/"performance.png",dpi=150)
    plt.close(fig)


if __name__=="__main__":
    run()
