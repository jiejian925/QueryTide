<p align="center">
  <img src="media/cover.png" width="100%" alt="QueryTide — AI BI Platform by Jie Jian. Ask a question. Trace every number.">
</p>

<p align="center">
  <strong><a href="Delivery-Lens.html">Download the interactive demo</a></strong> &nbsp; · &nbsp;
  <a href="#run-it-locally">Quick start</a> &nbsp; · &nbsp;
  <a href="STUDIO.md">Developer Studio</a> &nbsp; · &nbsp;
  <a href="BENCHMARK.md">Benchmark report</a> &nbsp; · &nbsp;
  <a href="datasets/README.md">Data sources</a>
</p>

**QueryTide** is an AI business intelligence project. Its dashboard, **Delivery Lens**, turns a business question into an interactive chart you can audit. The model picks a metric and a time window. Python checks the plan, builds parameterized SQL and runs it locally. Open **Inspect SQL** to see exactly what the chart counted.

> **Try it in 30 seconds**<br>
> Open [Delivery-Lens.html](Delivery-Lens.html) in a browser. On GitHub, choose **Download raw file** first. Select **Benchmarks → Hard** and pick a question. You can inspect the model's answer, reference values and SQL offline, without an account or API key.

![Dashboard tour cycling through synthetic delivery orders, NYC flights and Formula 1 race results](media/tour.gif)

<details>
<summary>Prefer still images? Open the dashboard gallery</summary>

[Delivery orders](dashboard.png) · [NYC flights](datasets/flights.png) · [Formula 1](datasets/racing.png) · [Mobile](mobile.png)

</details>

## One question, all the way to the rows

> Rank the three worst months by late rate in SP during 2018, highest first.

**June led at 21.64%.** In the synthetic delivery data, 79 of 365 eligible São Paulo orders arrived after the promised date. July followed at 9.29% and January at 8.73%.

[![Benchmark drill-down showing the three ranked months, independent reference values and generated SQL](media/trace.png)](results/delivery-06.json)

Follow the [metric definition](example/delivery.yml) → [query compiler](engine/__init__.py) → [recorded answer](results/delivery-06.json) → [independent calculation](grade.py).

## Why I built it

While revisiting my [Brazilian e-commerce analysis](https://github.com/jiejian925/Data-Analysis), I wanted a BI assistant that could explain what **one order** means after several joins.

Consider four orders, one late. The late order has two items and two payments. Join both child tables directly and that one order appears four times. The chart still looks plausible.

| What the query counts | Late | Total | Late rate |
|---|---:|---:|---:|
| Rows after both joins | 4 | 7 | 57.14% |
| Unique eligible orders | 1 | 4 | **25.00%** |

Run [the regression example](example/check.py) to reproduce the error. The same issue appears in racing, where one driver can make several pit stops. Delivery Lens groups stops by race and driver before joining them to race results.

## Three ways to explore

| Dataset | Question to try | Design decision |
|---|---|---|
| [12,000 synthetic orders](example/delivery.yml) · DuckDB | Which months had the highest late share? | Recalculate rates from counts, even when group sizes differ. |
| [336,776 NYC flights](datasets/flights.yml) · SQLite | How often were arrivals delayed during wet weather at JFK? | Match weather by origin and scheduled hour. Keep missing observations visible. |
| [27,797 Formula 1 results](datasets/racing.yml) · DuckDB | How does podium share vary by pit stop count? | Preserve each result and distinguish missing records from zero stops. |

All **11 cross-engine comparisons** produced identical ordered results on SQLite and DuckDB. [Inspect the verification report](datasets/verification.json).

## Review a metric like a code change

Each database has its own Git history. In **Developer → Model Studio**, change a YAML metric or an AI skill on a branch, preview the SQL on local data and compare the result with production. Push the model to GitLab for review. A release checks the exact commit, its CI job and the expected values before the dashboard changes.

[![Model Studio with a delivery metric on a feature branch and a simulated GitLab connection](media/studio.png)](STUDIO.md)

[Try the five-minute walkthrough](STUDIO.md) · [Connect GitLab](STUDIO.md#connect-one-project-to-gitlab) · [Workflow research](STUDIO.md#workflow-research)

## How the platform works

```mermaid
flowchart LR
    Q[Question] --> P[Hosted planner]
    Y[YAML metrics + skills] --> P
    P --> V{Valid plan?}
    V -->|Yes| C[Python SQL compiler]
    V -->|No| A[Clarify or decline]
    C --> D[(DuckDB or SQLite)]
    D --> UI[Chart + table + SQL]
    R[Saved plan] --> V
    classDef mint fill:#dcf8ec,stroke:#059981,color:#093f3a
    classDef ocean fill:#103d3d,stroke:#103d3d,color:#fff
    class P,C,UI ocean
    class Y,R,D mint
```

Live mode sends the question, approved context and prior plan to the selected provider. Database rows stay local. Replay mode runs saved plans against the bundled databases. The standalone HTML contains precomputed answers and makes no model calls.

## How well did the model do?

I ran **30 questions** through DeepSeek via Tok, split evenly between medium and hard tasks. The grader checked the plan, the ordered groups and the values against independent Python calculations.

| | First attempt | After retries |
|---|---:|---:|
| Delivery orders | 10 / 10 | 10 / 10 |
| NYC flights | 8 / 10 | 10 / 10 |
| Formula 1 | 10 / 10 | 10 / 10 |
| **Total** | **28 / 30** | **30 / 30** |

Two flight requests failed before execution. Both passed on a second attempt with larger token and timeout allowances. These scores describe one curated run of 32 requests. [See the failures, methodology and limitations](BENCHMARK.md).

## Run it locally

The React frontend is prebuilt. Use Python 3.12 for the local server and Git 2.28 or newer for Model Studio. If you downloaded a source archive, start in the extracted folder.

```bash
# From the root of the extracted QueryTide project
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python run.py
```

Open [the dashboard](http://127.0.0.1:8765) or [Model Studio](http://127.0.0.1:8765/#studio). On Windows PowerShell, activate with `.venv\Scripts\Activate.ps1`.

<details>
<summary><strong>Connect a hosted model</strong></summary>

Stop the replay server and choose one command. Enter your provider key at the hidden terminal prompt, then select **Replay → Live** in the app. Live requests may incur charges.

```bash
python run.py --live --provider tok
# or
python run.py --live --provider openai
```

The server is designed for local use. Keep keys out of the browser, Git and chat. See the [provider and privacy guide](GUIDE.md) before enabling live mode.

</details>

<details>
<summary><strong>Run the tests and database checks</strong></summary>

```bash
python -m pip install -r requirements-dev.txt
python -m pytest -q
python example/check.py
python -m datasets.verify
```

[Semantic engine](ENGINE.md) · [React source](web/main.tsx) · [FastAPI endpoints](app.py) · [Benchmark cases](benchmark.py) · [Data licenses](datasets/README.md)

</details>

---

Built by [Jie Jian](https://github.com/jiejian925) · Python · FastAPI · React · TypeScript · DuckDB · SQLite

[Third-party notices](THIRD_PARTY.md)
