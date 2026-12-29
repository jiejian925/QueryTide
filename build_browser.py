"""Prepare the hosted edition from the same audited facts and saved plans."""

import gzip, json, shutil, sqlite3, subprocess
from pathlib import Path
from contextlib import closing
from app import catalog, DB
import planner, duckdb
from datasets import analytics as a
from studio.projects import seed
from studio.gitlab import ci_yaml
from detail_data import build as build_detail

out = Path("hosted")
out.mkdir(exist_ok=True)
from commerce import profile
profile(out)
subprocess.run(["bash","cloud/model-build.sh"],check=True)
(out / "credits.txt").write_text(
    Path("datasets/README.md").read_text()
    + "\n"
    + Path("THIRD_PARTY.md").read_text()
    + "\n"
    + Path("static/font-license.txt").read_text()
)
for name in [
    "index.html",
    "style.css",
    "studio.css",
    "benchmark.json",
    "archivo.woff2",
    "font-license.txt",
]:
    shutil.copyfile(Path("static") / name, out / name)
(out / "pipeline.yml").write_text(ci_yaml())
shutil.copyfile(
    "web/node_modules/sql.js/dist/sql-wasm-browser.wasm", out / "sql-wasm.wasm"
)
for name in ("delivery", "flights", "racing"):
    ctx = catalog(name)
    ctx.update(live=True, model="DeepSeek Flash", files=seed(name))
    if name == "delivery":
        ctx["plans"] = [
            planner.replay(q, None).model_dump(mode="json") for q in ctx["examples"]
        ]
        source = "delivery"
        dims = {
            "state": "state",
            "purchase_month": "strftime(purchase_date,'%Y-%m-01')",
        }
        date, flt, evt, cond = "purchase_date", "state", "late", "true"
        db = duckdb.connect(str(DB), read_only=True)
    else:
        ctx["plans"] = [
            dict(action="query", plan=a.replay(name, q).model_dump())
            for q in ctx["examples"]
        ]
        source, dims, date, flt, evt, cond = [
            m[name] for m in [a.SOURCES, a.GROUP, a.DATE, a.FILTER, a.EVENT, a.ELIGIBLE]
        ]
        db = a.connect(name)
        if name == "flights":
            db.set_progress_handler(
                None, 0
            )  # offline snapshot build over all source rows
    (out / f"{name}.json").write_text(json.dumps(ctx))
    build_detail(name, db, source, date, dims, out)
    # One record per day, filter and dimension value. Ratios always use sums.
    with closing(db), closing(sqlite3.connect(":memory:")) as target:
        target.execute(
            "CREATE TABLE facts(dimension TEXT,day TEXT,segment TEXT,bucket TEXT,events INTEGER,total INTEGER)"
        )
        for key, col in dims.items():
            sql = f"""SELECT {date}, {flt}, {col}, SUM(CASE WHEN {evt} THEN 1 ELSE 0 END),COUNT(*)
            FROM {source} WHERE {cond} GROUP BY 1,2,3"""
            target.executemany(
                "INSERT INTO facts VALUES (?,?,?,?,?,?)",
                (
                    (key, str(d), s, str(b) if b is not None else "Unknown", e, n)
                    for d, s, b, e, n in db.execute(sql).fetchall()
                ),
            )
        target.commit()
        data = gzip.compress(target.serialize(), mtime=0)
        (out / f"{name}.bin").write_bytes(data)
        print(name, len(data))
subprocess.run(
    [
        "node_modules/.bin/esbuild",
        "online.ts",
        "--bundle",
        "--jsx=automatic",
        "--minify",
        "--platform=browser",
        "--outfile=../hosted/app.js",
    ],
    cwd="web",
    check=True,
)
subprocess.run(
    [
        "node_modules/.bin/esbuild",
        "records-worker.ts",
        "--bundle",
        "--minify",
        "--platform=browser",
        "--outfile=../hosted/records.js",
    ],
    cwd="web",
    check=True,
)
