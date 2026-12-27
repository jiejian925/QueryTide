"""Portable, parameterized analytics over two independent relational schemas."""
from contextlib import closing
from datetime import date
from hashlib import sha256
import json
from pathlib import Path
import sqlite3
from time import monotonic

import duckdb
import yaml
from pydantic import model_validator

from engine.model import Strict, UniqueLoader

ROOT = Path(__file__).resolve().parent
FILES = {"flights": ROOT / "flights.sqlite", "racing": ROOT / "racing.duckdb"}
# All fragments are developer-controlled. YAML and requests select identifiers only.
SOURCES = {
    "flights": """flights f
LEFT JOIN airlines a ON f.carrier=a.carrier
LEFT JOIN airports o ON f.origin=o.faa
LEFT JOIN airports t ON f.dest=t.faa
LEFT JOIN planes p ON f.tailnum=p.tailnum
LEFT JOIN weather w ON f.origin=w.origin AND f.time_hour=w.time_hour""",
    "racing": """races_race_results f
JOIN races r ON f.raceId=r.id
JOIN drivers d ON f.driverId=d.id
JOIN constructors c ON f.constructorId=c.id
JOIN circuits t ON r.circuitId=t.id
LEFT JOIN (SELECT raceId, driverId, COUNT(*) AS stops
           FROM races_pit_stops GROUP BY raceId, driverId) s
  ON s.raceId=f.raceId AND s.driverId=f.driverId"""
}
DATE = {"flights": "printf('%04d-%02d-%02d', f.year, f.month, f.day)", "racing": "r.date"}
FILTER = {"flights": "f.origin", "racing": "r.circuitType"}
ELIGIBLE = {"flights": "f.arr_delay IS NOT NULL", "racing": "1=1"}
EVENT = {"flights": "f.arr_delay >= 15", "racing": "CAST(f.positionNumber AS INTEGER) BETWEEN 1 AND 3"}
GROUP = {
    "flights": {"month": "printf('%04d-%02d-01',f.year,f.month)",
                "origin": "o.faa", "carrier": "a.carrier", "aircraft": "p.engine",
                "destination_zone": "t.tzone",
                "weather": "CASE WHEN w.precip > 0 THEN 'Wet' WHEN w.precip=0 THEN 'Dry' END"},
    "racing": {"season": "r.year", "circuit_type": "r.circuitType",
               "constructor": "c.name", "driver_origin": "d.nationalityCountryId",
               "pit_band": """CASE WHEN s.stops IS NULL THEN 'No record'
                 WHEN s.stops=1 THEN '1 stop' WHEN s.stops=2 THEN '2 stops' ELSE '3+ stops' END"""}
}


class JoinedPlan(Strict):
    metric: str
    group_by: str
    start: str
    end_exclusive: str
    filter_value: str | None

    @model_validator(mode="after")
    def validate_dates(self):
        for value in (self.start, self.end_exclusive):
            if date.fromisoformat(value).isoformat() != value:
                raise ValueError("Expected ISO date")
        if self.start >= self.end_exclusive:
            raise ValueError("Invalid range")
        return self


def load(name):
    spec = yaml.load((ROOT / f"{name}.yml").read_text(), Loader=UniqueLoader)
    if spec["dataset"] != name or set(spec["dimensions"]) != GROUP[name].keys():
        raise ValueError("Dataset mismatch")
    metrics = spec["metrics"]
    for key, m in metrics.items():
        if not key.isidentifier() or m["op"] not in {"count","event","ratio"}:
            raise ValueError("Invalid metric")
        if m["op"] == "ratio" and (metrics[m["numerator"]]["op"], metrics[m["denominator"]]["op"]) != ("event","count"):
            raise ValueError("Expected event/count")
    return spec


MODELS = {name: load(name) for name in FILES}


def context(name, spec=None):
    spec = spec or MODELS[name]
    return dict(catalog={k: spec[k] for k in ("dataset","grain","dimensions","metrics","filter","values")},
                snapshot=dict(version=spec["version"],first_day=spec["coverage"][0],stop_day=spec["coverage"][1]),
                comparison_skill={"instructions":spec["skill"]}, plan_schema=JoinedPlan.model_json_schema(),
                examples=[r[1] for r in spec["examples"]], chips=[r[0] for r in spec["examples"]],
                title=spec["title"], backend=spec["backend"])


def replay(name, question, spec=None):
    spec = spec or MODELS[name]
    for _, prompt, metric, group, value, *start in spec["examples"]:
        if prompt.casefold() == question.strip().casefold():
            return JoinedPlan(metric=metric, group_by=group, filter_value=value,
                              start=(start or spec["coverage"])[0], end_exclusive=spec["coverage"][1])
    return None


def compile_query(name, plan, spec=None):
    spec = spec or MODELS[name]
    if not (spec["coverage"][0] <= plan.start < plan.end_exclusive <= spec["coverage"][1]):
        raise ValueError("Date outside coverage")
    if plan.metric not in spec["metrics"] or plan.group_by not in spec["dimensions"]:
        raise ValueError("Unknown identifier")
    if plan.filter_value is not None and plan.filter_value not in spec["values"]:
        raise ValueError("Unsupported filter")
    m = spec["metrics"][plan.metric]
    count = "COUNT(*)"
    event = f"SUM(CASE WHEN {EVENT[name]} THEN 1 ELSE 0 END)"
    if m["op"] == "ratio":
        expr = f'{event} AS "{m["numerator"]}", {count} AS "{m["denominator"]}", 1.0*{event}/NULLIF({count},0)'
    else:
        expr = event if m["op"] == "event" else count
    sql = f"""SELECT COALESCE({GROUP[name][plan.group_by]}, 'Unknown') AS bucket,
       {expr} AS "{plan.metric}"
FROM {SOURCES[name]}
WHERE {ELIGIBLE[name]} AND {DATE[name]} >= ? AND {DATE[name]} < ?"""
    params = [plan.start, plan.end_exclusive]
    if plan.filter_value is not None:
        sql += f" AND {FILTER[name]} = ?"
        params.append(plan.filter_value)
    return sql + "\nGROUP BY 1 ORDER BY 1 LIMIT 101", params


def connect(name):
    if name == "flights":
        db = sqlite3.connect(FILES[name].as_uri()+"?mode=ro", uri=True)
        db.execute("PRAGMA query_only=ON")
        deadline = monotonic()+8
        db.set_progress_handler(lambda: int(monotonic()>deadline), 10000)
        return db
    return duckdb.connect(str(FILES[name]), read_only=True,
                          config={"enable_external_access":False,"threads":2,"memory_limit":"256MB"})


def query(name, plan, spec=None):
    spec = spec or MODELS[name]
    sql, args = compile_query(name, plan, spec)
    with closing(connect(name)) as db:
        result = db.execute(sql, args)
        fields = [f[0] for f in result.description]
        rows = [dict(zip(fields,row)) for row in result.fetchall()]
    if len(rows)>100:
        raise ValueError("Too many groups. Narrow the date range.")
    return dict(rows=rows, sql=sql, parameters=args, definition=spec["metrics"][plan.metric],
                data_version=spec["version"], plan=plan.model_dump(), backend=spec["backend"],
                context_hash=sha256(json.dumps(spec,sort_keys=True).encode()).hexdigest(),
                change_pp=None, warnings=[], chart="table" if len(rows)>12 else "bar")
