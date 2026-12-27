"""Offline design check. All files except the proposed plan are trusted project files."""
import json
from datetime import date
from pathlib import Path
import duckdb
import yaml

ROOT = Path(__file__).resolve().parent
CATALOG = yaml.safe_load((ROOT / "delivery.yml").read_text())
PLAN = json.loads((ROOT / "plan.json").read_text())
DIMENSIONS = {"state": "state", "purchase_month": "date_trunc('month', purchase_date)::DATE"}
OPS = {"count": "count(*)", "count_late": "count(*) FILTER (WHERE late)"}


def compile_plan(p):
    if type(p) is not dict or set(p) != {"metric", "group_by", "start", "end_exclusive", "state"}:
        raise ValueError("Unexpected plan fields")
    if any(type(p[k]) is not str for k in p if k != "state"):
        raise ValueError("Expected string fields")
    g, m = p["group_by"], p["metric"]
    metrics = CATALOG["metrics"]
    if g not in CATALOG["dimensions"] or g not in DIMENSIONS or m not in metrics:
        raise ValueError("Unknown identifier")
    if p["state"] not in (None, "SP", "RJ"):
        raise ValueError("Unknown state")
    start, stop = (date.fromisoformat(p[k]) for k in ("start", "end_exclusive"))
    if not 0 < (stop - start).days <= 366:
        raise ValueError("Invalid date range")
    spec = metrics[m]
    if spec["op"] == "ratio":
        num, den = (OPS[metrics[spec[k]]["op"]] for k in ("numerator", "denominator"))
        value = f"{num} AS late_orders, {den} AS eligible_orders, {num} * 1.0 / nullif({den}, 0) AS late_rate"
    else:
        value = OPS[spec["op"]] + " AS order_count"
    sql = f"""SELECT {DIMENSIONS[g]} AS bucket, {value}
FROM delivery
WHERE purchase_date >= ? AND purchase_date < ?"""
    params = [start, stop]
    if p["state"] is not None:
        sql += " AND state = ?"
        params.append(p["state"])
    return sql + "\nGROUP BY 1 ORDER BY 1 LIMIT 100", params


def run():
    with duckdb.connect(":memory:") as db:
        db.execute((ROOT / "fixture.sql").read_text())
        for key in ("autoload_known_extensions", "autoinstall_known_extensions", "enable_external_access"):
            db.execute(f"SET {key} = false")
        db.execute("SET lock_configuration = true")

        def query(**changes):
            return db.execute(*compile_plan({**PLAN, **changes})).fetchall()

        print(compile_plan(PLAN)[0])
        rows = query()
        assert rows == [(date(2018, 5, 1), 1, 4, 1/4), (date(2018, 6, 1), 2, 6, 2/6)]
        for month, late, eligible, rate in rows:
            print(f"{month:%Y-%m}  {late}/{eligible} = {rate:.2%}")
        print(f"Change = {(rows[1][3] - rows[0][3]) * 100:+.2f} percentage points")
        assert query(group_by="state") == [("RJ", 0, 6, 0), ("SP", 3, 4, .75)]
        assert query(state="SP", metric="late_orders") == [(date(2018,5,1),1), (date(2018,6,1),2)]
        assert query(state="RJ", metric="eligible_orders") == [(date(2018,5,1),2), (date(2018,6,1),4)]
        assert query(start="2018-04-01", end_exclusive="2018-05-01") == []
        # A deliberately incorrect, fixed reference calculation for comparison.
        inflated = db.execute("""
            SELECT count(*) FILTER (WHERE late), count(*)
            FROM delivery JOIN items USING(order_id) JOIN payments USING(order_id)
            WHERE purchase_date >= DATE '2018-05-01' AND purchase_date < DATE '2018-06-01'
        """).fetchone()
        assert inflated == (4, 7)
        print(f"May after the incorrect join = 4/7 = {4/7:.2%}")
        for bad in ({"metric":"sales"}, {"group_by":"street"}, {"state":"XX"},
                    {"end_exclusive":"2018-04-01"}, {"sql":"unexpected field"}):
            try:
                compile_plan({**PLAN, **bad})
            except ValueError:
                continue
            raise AssertionError(f"Accepted invalid plan {bad}")
        cases = json.loads((ROOT / "cases.json").read_text())["cases"]
        for case in cases:
            if case["action"] != "query":
                continue  # Needs a live or mocked planner to judge abstention.
            result = db.execute(*compile_plan(case["plan"])).fetchall()
            actual = json.loads(json.dumps(result, default=str))
            assert actual == case["rows"], (case["id"], actual)
        print("All offline checks passed.")


if __name__ == "__main__":
    run()
