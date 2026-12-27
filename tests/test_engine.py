import json
from datetime import date

import duckdb
import pytest
import yaml

from engine import Engine
from engine.build import build, materialize
from engine.model import Catalog, EXAMPLE, UniqueLoader

PLAN = json.loads((EXAMPLE / "plan.json").read_text())
CASES = json.loads((EXAMPLE / "cases.json").read_text())["cases"]
MODEL = (EXAMPLE / "delivery.yml").read_text()


@pytest.fixture(scope="module")
def engine(tmp_path_factory):
    path = tmp_path_factory.mktemp("fixture") / "delivery.db"
    build(path)
    with Engine(path) as e:
        yield e


@pytest.mark.parametrize("case", [c for c in CASES if c["action"] == "query"])
def test_golden(engine, case):
    answer = engine.query(case["plan"])
    assert [list(r.values()) for r in answer["rows"]] == case["rows"]
    assert json.loads(json.dumps(answer)) == answer


def test_change_and_parameters(engine):
    assert engine.query(PLAN)["change_pp"] == pytest.approx(8.333333)
    answer = engine.query(dict(PLAN, state="SP"))
    assert answer["change_pp"] == 50
    assert "SP" not in answer["sql"] and answer["parameters"][-1] == "SP"
    assert engine.snapshot["eligible"] == 11 and engine.snapshot["missing_dates"] == 2


def test_no_denominator(engine):
    answer = engine.query(dict(PLAN, state="RJ", start="2018-07-01", end_exclusive="2018-07-02"))
    assert answer["rows"] == [] and "No eligible orders" in answer["warnings"]
    assert answer["change_pp"] is None


@pytest.mark.parametrize("change", [
    {"metric": "sales"}, {"sql": "unexpected"}, {"state": "XX"}, {"state": 2},
    {"group_by": "customer"}, {"start": "20180501"}, {"start": "2018-05-32"},
    {"end_exclusive": "2018-05-01"}, {"start": "2018-04-30"},
    {"end_exclusive": "2020-01-01"}, {"metric": "late_rate;"}])
def test_bad_plan(engine, change):
    with pytest.raises(ValueError):
        engine.query({**PLAN, **change})


@pytest.mark.parametrize("old,new", [
    ("version: 1", "version: 1\nversion: 2"), ("op: count_late", "op: raw"),
    ("numerator: late_orders", "numerator: late_rate"),
    ("denominator: eligible_orders", "denominator: absent"),
    ("late share", "late_orders"), ("state, purchase_month", "state, state")])
def test_bad_model(old, new):
    with pytest.raises(ValueError):
        Catalog.model_validate(yaml.load(MODEL.replace(old, new), Loader=UniqueLoader))


def test_duplicate():
    with duckdb.connect() as db:
        db.execute("CREATE TABLE orders AS SELECT 1 AS order_id UNION ALL SELECT 1")
        with pytest.raises(ValueError, match="duplicate"):
            materialize(db, "bad", date.today(), date.today())


def test_read_only(engine):
    with pytest.raises(duckdb.Error):
        engine.db.execute("DELETE FROM delivery")
    with pytest.raises(duckdb.Error):
        engine.db.execute("SET enable_external_access=true")


def test_seeded(tmp_path):
    path = tmp_path / "seeded.db"
    build(path, 42)
    with Engine(path) as e:
        assert e.snapshot["eligible"] == 12000
        for group in ("purchase_month", "state"):
            rows = e.query(dict(PLAN, start="2018-01-01", end_exclusive="2019-01-01",
                                group_by=group))["rows"]
            assert sum(row["eligible_orders"] for row in rows) == 12000
            assert all(r["late_rate"] == r["late_orders"]/r["eligible_orders"] for r in rows)
