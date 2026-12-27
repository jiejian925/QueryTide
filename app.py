"""Single-process personal showcase. Serve UI and API from the same origin."""
import os
import secrets
import sqlite3
from datasets import analytics
from pathlib import Path
from threading import Lock
from time import monotonic
from typing import Literal

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field
import duckdb

from studio.api import router as studio_router
from studio.projects import published
import planner
import tok
from engine import Engine
from engine.build import build

ROOT = Path(__file__).resolve().parent
DB = ROOT / "seeded.duckdb"
if not DB.exists():
    build(DB, 42)
with Engine(DB) as engine:
    context = engine.context()
app = FastAPI(docs_url=None, redoc_url=None)
app.include_router(studio_router)
lock = Lock()
answers = {}
calls = 0
LIMIT = int(os.getenv("LIVE_CALL_LIMIT", "30"))


Dataset = Literal["delivery", "flights", "racing"]


class Ask(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)
    dataset: Dataset = "delivery"
    question: str = Field(min_length=1, max_length=800)
    mode: Literal["replay", "live"]
    previous: str | None = None


def using_tok():
    return os.getenv("LENS_PROVIDER")=="tok"


def model():
    return tok.MODEL if using_tok() else planner.MODEL


def enabled():
    return bool(os.getenv("TOK_API_KEY" if using_tok() else "OPENAI_API_KEY") and os.getenv("LENS_LIVE") == "1")


@app.get("/catalog")
def catalog(dataset: Dataset = "delivery"):
    selected = current(dataset,published(dataset))
    return dict(selected,live=enabled(),model=model())


def current(dataset,spec):
    if dataset != "delivery":
        return analytics.context(dataset,spec)
    result=dict(context,examples=planner.QUESTIONS)
    if spec:
        result.update(catalog=spec[0].model_dump(exclude_none=True),comparison_skill=spec[1])
    return result


def lookup(key, session):
    with lock:
        item = answers.get(key)
        if not item or item[0] != session or item[1] < monotonic():
            raise HTTPException(404, "Answer expired. Start a new analysis.")
        return item[2]


@app.get("/answers/{key}")
def answer(key: str, request: Request):
    return lookup(key, request.cookies.get("lens"))


@app.post("/ask")
def ask(body: Ask, request: Request, response: Response):
    global calls
    start = monotonic()
    session = request.cookies.get("lens") or secrets.token_urlsafe()
    prior = lookup(body.previous, session) if body.previous else None
    if prior and prior["dataset"] != body.dataset:
        raise HTTPException(409, "Start a new analysis when changing datasets.")
    previous = prior["plan"] if prior else None
    delivery = body.dataset == "delivery"
    spec = published(body.dataset)
    selected = current(body.dataset,spec)
    usage = {}
    options = None
    if body.mode == "live":
        if not enabled():
            raise HTTPException(403, "Live mode is disabled.")
        if request.headers.get("origin") not in (None, str(request.base_url).rstrip("/")):
            raise HTTPException(403, "Use the local application.")
        with lock:
            if calls >= LIMIT:
                raise HTTPException(429, "Live request limit reached.")
            calls += 1
        try:
            if using_tok():
                decision, usage, options = tok.request(os.environ["TOK_API_KEY"],body.question,previous,selected)
            else:
                decision, usage = planner.live(body.question, previous, selected)
        except planner.ProviderError as exc:
            raise HTTPException(502, str(exc)) from None
    elif not delivery:
        plan = analytics.replay(body.dataset, body.question,spec)
        decision = planner.JoinedDecision(action="query" if plan else "clarify", plan=plan,
            message=None if plan else "Choose a dataset example or switch to Live for free text.")
    else:
        decision = planner.replay(body.question, previous)
    meta = dict(dataset=body.dataset, action=decision.action, mode=body.mode, usage=usage,
                model=model() if body.mode == "live" else None)
    if decision.action != "query":
        return dict(meta, message=decision.message)
    try:
        if delivery:
            with Engine(DB) as engine:
                if spec:
                    engine.catalog,engine.skill = spec
                result = engine.query(decision.plan.model_dump(mode="json"))
        else:
            result = analytics.query(body.dataset, decision.plan,spec)
        if options:
            tok.transform(result, options)
    except ValueError:
        raise HTTPException(422, "Invalid metric, filter, date range or group count. Check the selected catalog.") from None
    except (duckdb.Error, sqlite3.Error):
        raise HTTPException(503, "Query failed or timed out.") from None
    key = secrets.token_urlsafe()
    result.update(meta, id=key, total_ms=round((monotonic()-start)*1000, 1))
    with lock:
        now = monotonic()
        for old in list(answers):
            if answers[old][1] <= now:
                answers.pop(old)
        if len(answers) >= 256:
            answers.pop(next(iter(answers)))
        answers[key] = session, now + 1800, result
    response.set_cookie("lens", session, httponly=True, samesite="strict")
    return result


app.mount("/", StaticFiles(directory=ROOT / "static", html=True))
