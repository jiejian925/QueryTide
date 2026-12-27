"""Delivery Lens semantic query engine."""
from datetime import date
from hashlib import sha256
import json
from time import monotonic
from threading import Timer

import duckdb

from .model import EXAMPLE, Plan, load_context

GROUPS = {"state": "state", "purchase_month": "date_trunc('month', purchase_date)::DATE"}
COUNTS = {"count": "count(*)", "count_late": "count(*) FILTER (WHERE late)"}


def compile_query(catalog, plan):
    if plan.group_by not in catalog.dimensions or plan.metric not in catalog.metrics:
        raise ValueError("Unknown metric or dimension")
    spec = catalog.metrics[plan.metric]
    if spec.op == "ratio":
        num, den = spec.numerator, spec.denominator
        n = COUNTS[catalog.metrics[num].op]
        d = COUNTS[catalog.metrics[den].op]
        columns = f'{n} AS "{num}", {d} AS "{den}", {n} * 1.0 / nullif({d}, 0)'
    else:
        columns = COUNTS[spec.op]
    sql = f"""SELECT {GROUPS[plan.group_by]} AS bucket, {columns} AS "{plan.metric}"
FROM delivery WHERE purchase_date >= ? AND purchase_date < ?"""
    args = [plan.start, plan.end_exclusive]
    if plan.state is not None:
        sql += " AND state = ?"
        args.append(plan.state)
    return sql + "\nGROUP BY 1 ORDER BY 1 LIMIT 100", args


def display(value):
    return value.isoformat() if isinstance(value, date) else value


def compare(plan, metric, rows):
    """Only compare two consecutive, complete calendar months."""
    if metric.op != "ratio" or plan.group_by != "purchase_month":
        return None
    a, b = plan.start, plan.end_exclusive
    if a.day != 1 or b.day != 1 or (b.year-a.year)*12 + b.month-a.month != 2:
        return None
    if len(rows) != 2 or any(row[plan.metric] is None for row in rows):
        return None
    return round(100 * (rows[1][plan.metric] - rows[0][plan.metric]), 6)


class Engine:
    """One connection per caller. Use as a context manager."""
    def __init__(self, database, context=EXAMPLE):
        self.catalog, self.skill = load_context(context)
        self.db = duckdb.connect(str(database), read_only=True, config={
            "enable_external_access": False, "autoload_known_extensions": False,
            "autoinstall_known_extensions": False, "memory_limit": "256MB", "threads": 2,
        })
        try:
            self.db.execute("SET lock_configuration=true")
            meta = self.db.execute("SELECT * FROM snapshot")
            self.snapshot = dict(zip([d[0] for d in meta.description], meta.fetchone()))
            self.states = [r[0] for r in self.db.execute(
                "SELECT DISTINCT state FROM delivery ORDER BY state LIMIT 101").fetchall()]
            if len(self.states) > 100:
                raise ValueError("Too many states for this model")
        except Exception:
            self.db.close()
            raise

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.db.close()

    def context(self):
        return {"catalog": self.catalog.model_dump(exclude_none=True),
                "comparison_skill": self.skill, "states": self.states,
                "snapshot": {k: display(v) for k, v in self.snapshot.items()},
                "plan_schema": Plan.model_json_schema()}

    def query(self, request):
        start = monotonic()
        plan = Plan.model_validate(request)
        if plan.state is not None and plan.state not in self.states:
            raise ValueError("Unknown state")
        if plan.start < self.snapshot["first_day"] or plan.end_exclusive > self.snapshot["stop_day"]:
            raise ValueError("Outside snapshot coverage")
        sql, args = compile_query(self.catalog, plan)
        timer = Timer(2, self.db.interrupt)
        timer.start()
        try:
            result = self.db.execute(sql, args)
            names = [d[0] for d in result.description]
            rows = [dict(zip(names, map(display, row))) for row in result.fetchall()]
        finally:
            timer.cancel()
            timer.join()
        spec = self.catalog.metrics[plan.metric]
        warnings = []
        if not rows:
            warnings.append("No eligible orders")
        if spec.op == "ratio" and any(r[spec.denominator] < 30 for r in rows):
            warnings.append("At least one group has fewer than 30 eligible orders")
        monthly = plan.group_by == "purchase_month"
        if monthly:
            a, b = plan.start, plan.end_exclusive
            if a.day != 1 or b.day != 1:
                warnings.append("Includes a partial month")
            if len(rows) < 12*(b.year-a.year) + b.month-a.month + int(b.day != 1):
                warnings.append("Months without eligible orders are omitted")
        digest = sha256(json.dumps(self.context(), sort_keys=True).encode()).hexdigest()
        return {"plan": plan.model_dump(mode="json"), "data_version": self.snapshot["version"],
                "context_hash": digest, "definition": spec.model_dump(exclude_none=True),
                "sql": sql, "parameters": list(map(display, args)), "rows": rows,
                "change_pp": compare(plan, spec, rows), "warnings": warnings,
                "chart": "bar" if monthly else "table",
                "elapsed_ms": round((monotonic()-start)*1000, 2)}
