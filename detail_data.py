"""Create lazy, read-only SQLite detail snapshots from allowlisted source fields."""

import sqlite3, gzip, json
from pathlib import Path
from datasets import analytics as a


def build(name, db, source, date, dims, out):
    if name == "delivery":
        fields = {
            "order_id": "order_id",
            "day": "purchase_date",
            "purchase_month": dims["purchase_month"],
            "state": "state",
            "late": "late",
        }
        numeric = ["order_id", "late"]
        measures = {
            "orders": "count(*)",
            "late_orders": "sum(late)",
            "late_rate": "avg(late)",
        }
        note = "One synthetic order. late=1 means delivered after promise."
    elif name == "flights":
        fields = {
            "day": date,
            **dims,
            "destination": "f.dest",
            "flight": "f.flight",
            "arrival_delay": "f.arr_delay",
            "departure_delay": "f.dep_delay",
            "distance": "f.distance",
        }
        numeric = ["arrival_delay", "departure_delay", "distance", "flight"]
        measures = {
            "flights": "count(*)",
            "arrivals": "count(arrival_delay)",
            "delayed": "sum(case when arrival_delay>=15 then 1 else 0 end)",
            "delay_rate": "avg(arrival_delay>=15)",
            "mean_delay": "avg(arrival_delay)",
            "mean_departure_delay": "avg(departure_delay)",
            "miles": "sum(distance)",
        }
        note = "One scheduled NYC departure. Airport, carrier and destination are codes. Delays in minutes. Delay rates exclude missing arrival delays. Weather is Dry, Wet or Unknown at origin."
    else:
        fields = {
            "day": date,
            **dims,
            "driver": "d.name",
            "grand_prix": "r.grandPrixId",
            "finish": "f.positionNumber",
            "points": "f.points",
            "grid": "f.gridPositionNumber",
            "laps": "f.laps",
        }
        numeric = ["finish", "points", "grid", "laps"]
        measures = {
            "entries": "count(*)",
            "drivers": "count(distinct driver)",
            "races": "count(distinct day)",
            "wins": "sum(case when finish=1 then 1 else 0 end)",
            "podiums": "sum(case when finish between 1 and 3 then 1 else 0 end)",
            "podium_rate": "avg(case when finish between 1 and 3 then 1.0 else 0.0 end)",
            "total_points": "sum(points)",
            "best_finish": "min(finish)",
            "mean_finish": "avg(finish)",
            "total_laps": "sum(laps)",
        }
        note = "One Grand Prix result, including shared drives and unclassified entries, no sprints. Driver nationality is driver_origin. Use driver for name, season for year. Points are race points only. grand_prix is a lowercase hyphenated ID."
    if name == "racing":
        fields["circuit"] = "t.name"
    if name == "flights":
        fields["airline"] = "a.name"
    target = sqlite3.connect(":memory:")
    relations = None
    if name != "delivery":
        from relations import snapshot
        relations = snapshot(name, db, target, fields, numeric)
    else:
        cols = [f'"{k}" ' + ("numeric" if k in numeric else "text") for k in fields]
        target.execute("create table records(" + ",".join(cols) + ")")
        sql = "SELECT " + ",".join(fields.values()) + " FROM " + source
        rows = db.execute(sql)
        while chunk := rows.fetchmany(5000):
            target.executemany(
                "insert into records values (" + ",".join("?" * len(fields)) + ")", chunk
            )
    target.commit()
    values = {}
    for k in fields:
        if k not in numeric and k not in ("day", "season", "purchase_month", "month"):
            distinct = [
                r[0]
                for r in target.execute(
                    f'select distinct "{k}" from records where "{k}" is not null order by 1 limit 81'
                )
            ]
            if len(distinct) <= 80:
                values[k] = distinct
    profile = dict(
        columns=list(fields),
        relations=relations,
        numeric=numeric,
        measures=measures,
        note=note,
        values=values,
    )
    (out / f"{name}.schema.json").write_text(json.dumps(profile))
    data = gzip.compress(target.serialize(), compresslevel=6, mtime=0)
    (out / f"{name}.records.bin").write_bytes(data)
    print(
        name,
        "detail",
        len(data),
        target.execute("select count(*) from records").fetchone(),
    )
    target.close()
