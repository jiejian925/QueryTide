import json

import httpx
import pytest
from fastapi.testclient import TestClient

import app
import planner


@pytest.fixture(autouse=True)
def offline(monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("LENS_LIVE", raising=False)
    monkeypatch.setattr(app, "calls", 0)


def ask(client, index, previous=None, mode="replay"):
    return client.post("/ask", json=dict(question=planner.QUESTIONS[index], mode=mode, previous=previous))


def test_replay():
    client = TestClient(app.app)
    assert not client.get("/catalog").json()["live"]
    assert ask(client, 0, mode="live").status_code == 403
    assert ask(client, 2).json()["action"] == "clarify"
    for case in planner.CASES:
        previous = ask(client, 1).json()["id"] if case.get("previous") else None
        data = ask(client, case["id"], previous).json()
        assert data["action"] == case["action"]
        if "plan" in case:
            assert data["plan"] == case["plan"]
            assert data["mode"] == "replay"


def test_isolated():
    a, b = TestClient(app.app), TestClient(app.app)
    key = ask(a, 0).json()["id"]
    assert a.get("/answers/" + key).status_code == 200
    assert b.get("/answers/" + key).status_code == 404
    assert ask(b, 2, key).status_code == 404
    assert len(ask(a, 2, key).json()["rows"]) == 12


def enable_mock(monkeypatch, handler):
    monkeypatch.setenv("OPENAI_API_KEY", "mock-key")
    monkeypatch.setenv("LENS_LIVE", "1")
    send = planner.live
    monkeypatch.setattr(planner, "live", lambda *a: send(*a, transport=httpx.MockTransport(handler)))


def message(text):
    return httpx.Response(200, json={"status":"completed", "output":[{"type":"message",
        "content":[{"type":"output_text","text":text}]}], "usage":{"input_tokens":432,"output_tokens":39}})


def test_live(monkeypatch):
    def handler(request):
        body = json.loads(request.content)
        assert body["text"]["format"]["strict"]
        assert not body["store"]
        assert "rows" not in json.loads(body["input"])
        assert request.headers["Authorization"] == "Bearer mock-key"
        return message(json.dumps(dict(action="query", plan=planner.YEAR_PLAN, message=None)))
    enable_mock(monkeypatch, handler)
    monkeypatch.setattr(app, "LIMIT", 1)
    client = TestClient(app.app)
    data = ask(client, 0, mode="live").json()
    assert data["usage"]["input_tokens"] == 432
    assert sum(r["late_orders"] for r in data["rows"]) == 992
    assert ask(client, 0, mode="live").status_code == 429


@pytest.mark.parametrize("kind", ["refusal","timeout","incomplete","bad_json","extra","quota","clarify"])
def test_no_query(monkeypatch, kind):
    def handler(request):
        if kind == "timeout":
            raise httpx.ReadTimeout("mock")
        if kind == "quota":
            return httpx.Response(429)
        if kind == "bad_json":
            return message("oops")
        if kind == "extra":
            return message(json.dumps(dict(action="query", plan=planner.YEAR_PLAN, message=None, sql="x")))
        if kind == "clarify":
            return message(json.dumps(dict(action="clarify", plan=None, message="Which months?")))
        return httpx.Response(200, json={"status":"incomplete" if kind=="incomplete" else "completed",
            "output":[{"type":"message","content":[{"type":"refusal"}]}]})
    enable_mock(monkeypatch, handler)
    monkeypatch.setattr(app, "Engine", lambda *args: pytest.fail("Unexpected execution"))
    response = ask(TestClient(app.app), 1, mode="live")
    assert response.status_code == (200 if kind == "clarify" else 502)
    assert "mock-key" not in response.text


def test_evaluation(monkeypatch):
    from evaluate import suite, evaluate
    cases = list(suite())
    assert len(cases) == 30
    expected = {q: (action, p) for q, action, p in cases}
    def fake(question, previous, context):
        action, plan = expected[question]
        return planner.Decision(action=action, plan=plan, message=None if plan else "Choose a period."), {}
    monkeypatch.setattr(planner, "live", fake)
    assert evaluate(cases)["correct"] == 30
