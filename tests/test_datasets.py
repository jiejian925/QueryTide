import json
import sqlite3
from contextlib import closing

import duckdb
import pytest
from fastapi.testclient import TestClient

import app
from datasets import analytics as data
from datasets.verify import verify


@pytest.mark.parametrize("name", ["flights", "racing"])
def test_reference_results_on_two_backends(name):
    actual = verify(name)
    recorded = json.loads((data.ROOT / "verification.json").read_text())
    expected = next(row for row in recorded["results"] if row["dataset"] == name)
    for field in ("base_rows","joined_rows","eligible","events","comparisons"):
        assert actual[field] == expected[field]


def test_size():
    assert sum(p.stat().st_size for p in data.FILES.values()) < 100_000_000


@pytest.mark.parametrize("name", ["flights", "racing"])
def test_local_validation(name):
    c = data.context(name)
    plan = data.replay(name, c["examples"][0])
    for invalid in [dict(metric="late_orders"), dict(group_by="state"),
                    dict(start="1900-01-01"), dict(filter_value="INVALID")]:
        with pytest.raises(ValueError):
            data.compile_query(name, data.JoinedPlan(**{**plan.model_dump(), **invalid}))
    with closing(data.connect(name)) as db:
        with pytest.raises((sqlite3.OperationalError, duckdb.Error)):
            db.execute("CREATE TABLE should_fail (a INTEGER)")


def test_dataset_boundaries():
    client = TestClient(app.app)
    assert client.get("/catalog?dataset=other").status_code==422
    def ask(dataset, previous=None):
        return client.post("/ask",json=dict(mode="replay",dataset=dataset,
            question=data.context(dataset)["examples"][0],previous=previous))
    result = ask("racing").json()
    assert result["backend"] == "DuckDB" and "JOIN" in result["sql"]
    assert ask("flights",result["id"]).status_code==409
    response = ask("flights").json()
    assert response["backend"]=="SQLite"
    assert sum(r["delayed"] for r in response["rows"])==80100


@pytest.mark.parametrize("name", ["flights","racing"])
def test_mocked_live_catalog(name,monkeypatch):
    import httpx
    import planner
    monkeypatch.setenv("OPENAI_API_KEY","offline-test")
    monkeypatch.setenv("LENS_LIVE","1")
    prompt = data.context(name)["examples"][2]
    plan = data.replay(name,prompt)
    def respond(request):
        body = json.loads(request.content)
        assert json.loads(body["input"])["catalog"]["dataset"] == name
        fields = body["text"]["format"]["schema"]["$defs"]["JoinedPlan"]["properties"]
        assert "state" not in fields and plan.metric in fields["metric"]["enum"]
        payload = json.dumps(dict(action="query",plan=plan.model_dump(),message=None))
        return httpx.Response(200,json=dict(status="completed",output=[
            dict(type="message",content=[dict(type="output_text",text=payload)])]))
    send = planner.live
    monkeypatch.setattr(app, "calls", 0)
    monkeypatch.setattr(planner,"live",lambda *args:send(*args,transport=httpx.MockTransport(respond)))
    r = TestClient(app.app).post("/ask",json=dict(question=prompt,dataset=name,mode="live"))
    assert r.status_code==200
    assert r.json()["plan"]==plan.model_dump()
