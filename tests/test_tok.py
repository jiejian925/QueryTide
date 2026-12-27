import httpx
import json
import pytest
import app
import tok
import planner
from pathlib import Path


def test_tok_request():
    def handler(request):
        assert str(request.url)=="https://tok.my/v1/chat/completions"
        assert request.headers["Authorization"]=="Bearer test-token"
        assert json.loads(request.content)["model"]==tok.MODEL
        text=json.dumps(dict(action="query",plan=planner.YEAR_PLAN,message=None,
            analysis=dict(operation="series",chart="line")))
        return httpx.Response(200,json={"choices":[dict(finish_reason="stop",message=dict(content=text))]})
    d,_,a=tok.request("test-token","Test",None,app.context,httpx.MockTransport(handler))
    assert d.plan.metric=="late_rate" and a.chart=="line"


def test_bad_tok():
    def fail(request):
        return httpx.Response(200,json={"choices":[dict(finish_reason="length")]})
    with pytest.raises(planner.ProviderError):
        tok.request("test-token","Test",None,app.context,httpx.MockTransport(fail))


def test_benchmark_recording():
    data=json.loads(Path("static/benchmark.json").read_text())
    assert len(data)==30
    for name in ("delivery","flights","racing"):
        for level in ("Medium","Hard"):
            assert len([r for r in data if r["difficulty"]==level and r["dataset"]==name])==5
    assert all(item["expected"] and item["answer"]["model"]==tok.MODEL for item in data)


def test_threshold_before_rank():
    answer=dict(rows=[dict(bucket="A",rate=.9,n=1),dict(bucket="B",rate=.6,n=50)],
                plan=dict(metric="rate"),definition=dict(denominator="n"))
    tok.transform(answer,tok.Analysis(operation="highest",limit=1,minimum=5,chart="horizontal"))
    assert [r["bucket"] for r in answer["rows"]]==["B"]
