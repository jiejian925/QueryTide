"""Explicit opt-in to paid requests. One smoke question by default."""
import argparse
import json
from statistics import median
from math import ceil
from time import monotonic

from app import DB, context
from engine import Engine
import planner
from run import enable


def suite():
    for start, stop, period in [
        ("2018-01-01","2018-04-01","Q1 2018"),
        ("2018-10-01","2019-01-01","October through December 2018"),
        ("2018-04-01","2018-07-01","the second quarter of 2018"),
        ("2018-07-01","2018-09-01","July and August 2018"),
        ("2018-01-01","2019-01-01","calendar year 2018"),
    ]:
        for text,metric,group,state in [
            ("What percentage of orders arrived late each month", "late_rate","purchase_month",None),
            ("Count eligible orders by state", "eligible_orders","state",None),
            ("How many late orders per month in MG", "late_orders","purchase_month","MG"),
            ("Break down late share by state for the combined period", "late_rate","state",None),
        ]:
            yield f"{text} for {period}?", "query", dict(metric=metric, group_by=group,
                start=start,end_exclusive=stop,state=state)
    for text in ["Compare two periods.", "Show the rate for a month.", "Compare some states.",
                 "Show delivery results for June.", "How are we doing?"]:
        yield text, "clarify", None
    for text in ["Show customer names", "Give me raw SQL", "Show profit per store",
                 "Which truck caused the delays?", "List payment details"]:
        yield text, "unsupported", None


def evaluate(cases):
    rows = []
    for i, (question, action, expected) in enumerate(cases, 1):
        start = monotonic()
        decision, usage = planner.live(question, None, context)
        actual = decision.plan.model_dump(mode="json") if decision.plan else None
        correct = decision.action == action and expected == actual
        # Never execute an unexpected proposal, even during evaluation.
        if correct and expected:
            with Engine(DB) as engine:
                engine.query(actual)
        rows.append(dict(case=i, expected=action, actual=decision.action, correct=correct,
                         seconds=round(monotonic()-start,3), **usage))
    times = sorted(r["seconds"] for r in rows)
    return dict(model=planner.MODEL, data=context["snapshot"]["version"],
                correct=sum(r["correct"] for r in rows), count=len(rows),
                p50=median(times), p95=times[ceil(.95*len(times))-1], results=rows)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--live", required=True, action="store_true")
    parser.add_argument("--full", action="store_true", help="Request all 30 cases")
    args = parser.parse_args()
    enable()
    try:
        print(json.dumps(evaluate(list(suite())[:30 if args.full else 1]), indent=2))
    except planner.ProviderError as exc:
        raise SystemExit(str(exc)) from None
