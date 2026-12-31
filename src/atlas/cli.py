"""JSON input/output CLI; solver output includes explicit proof status."""
import argparse
import json
from dataclasses import asdict, replace
from pathlib import Path
from .model import Problem
from .search import solve


def _unique_object(pairs):
    """Reject ambiguous JSON objects rather than silently using the last key."""
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError(f"duplicate JSON key: {key}")
        obj[key] = value
    return obj


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("instance",type=Path)
    ap.add_argument("--algorithm",choices=["exact","beam","greedy","exhaustive","reference"],default="exact")
    ap.add_argument("--width",type=int,default=128)
    ap.add_argument("--max-states",type=int)
    ap.add_argument("--time-limit",type=float,default=30,help="reference solver wall-clock limit")
    ap.add_argument("--budgets",type=int,nargs="+",help="solve independently at each budget")
    args=ap.parse_args(argv)
    try:
        p=Problem.from_dict(json.loads(args.instance.read_text(encoding="utf-8"), object_pairs_hook=_unique_object))
        def run(q):
            if args.algorithm=="reference":
                from .reference import reference
                return reference(q,time_limit=args.time_limit)
            return solve(q,args.algorithm,width=args.width,max_states=args.max_states)
        if args.budgets:
            result=[{"budget":b,**asdict(run(replace(p,budget=b)))} for b in sorted(set(args.budgets))]
        else:
            result=asdict(run(p))
        print(json.dumps(result,indent=2))
    except (ValueError,OSError,ImportError) as exc:
        ap.error(str(exc))


if __name__=="__main__":
    main()
