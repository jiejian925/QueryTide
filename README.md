<p align="center">
  <img src="media/cover.png" width="100%" alt="QueryTide — AI BI Platform by Jie Jian. Ask a question. Trace every number.">
</p>

<p align="center">
  <strong><a href="https://querytide.vibrantgoldfish3.chatgpt.site">Open QueryTide</a></strong> &nbsp; · &nbsp;
  <a href="CLOUD.md">Web edition</a> &nbsp; · &nbsp;
  <a href="STUDIO-CICD.md">Developer Studio</a> &nbsp; · &nbsp;
  <a href="BENCHMARK.md">Benchmark report</a> &nbsp; · &nbsp;
  <a href="datasets/README.md">Data sources</a>
</p>

**QueryTide** turns questions into charts you can audit. Choose a dataset, ask DeepSeek or Particle-1 a question, or build your own query. The live model writes SQLite queries from versioned YAML and analysis skills. [Global Commerce](https://querytide.vibrantgoldfish3.chatgpt.site/?dataset=commerce) runs on eight cloud tables. [Read about the architecture and cost comparison](ARCHITECTURE.md). The words of a question such as **Arrival delay rate by month at all airports in 2013** are its controls. Change one and the answer changes. The bar above shows every day or season against the average. Drag over it to choose dates. Press a month or an airport to break it down. **Show SQL** opens the calculation behind a chart.

> **Try it in your browser**<br>
> [Open the web app](https://querytide.vibrantgoldfish3.chatgpt.site) without an account. Change the measure, grouping, filter or dates in the question without an API key. Select **More → Benchmarks → Hard** to compare recorded answers with independent calculations. The [standalone demo](Delivery-Lens.html) is also available for offline viewing.

![Tour of the answers for synthetic delivery orders, NYC flights and Formula 1 race results](media/tour.gif)

<details>
<summary>Prefer still images? Open the gallery</summary>

[Delivery orders](dashboard.png) · [NYC flights](datasets/flights.png) · [Formula 1](datasets/racing.png) · [Mobile](mobile.png)

</details>

## One question, several queries

> Which Chinese drivers raced in F1, and in which seasons?

**Guanyu Zhou raced in 2022, 2023 and 2024.** QueryTide can identify the driver and build a season chart from separate SQL statements in one request. The Formula 1 example also lets you inspect the 68 individual Grand Prix result rows. [Try it in Formula 1](https://querytide.vibrantgoldfish3.chatgpt.site/?dataset=racing).

Use **More → Records** to explore individual orders, scheduled flights or race results without using the AI quota.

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

The hosted [Model Studio](https://querytide.vibrantgoldfish3.chatgpt.site/?dataset=commerce#studio) opens four project folders from one protected GitLab main branch. Compare a draft with the merged revision and production, then open a merge request. GitLab runs schema and SQL checks. A separate release promotes AI schemas and skills. [Admin connection and CI/CD guide](STUDIO-CICD.md).

The screenshot below shows the standalone dashboard sandbox.

[![Model Studio showing the delivery model on the main branch](media/studio.png)](STUDIO.md)

[Try the five-minute walkthrough](STUDIO.md) · [Connect hosted GitLab](STUDIO-CICD.md#connect-once) · [Workflow research](STUDIO.md#workflow-research)

## How the platform works

```mermaid
flowchart LR
    Q[Question] --> P[Hosted planner]
    Y[Released YAML metrics + skills] --> P
    P --> V{Valid plan?}
    V -->|Yes| C[Validated SQL compiler]
    V -->|No| A[Clarify or decline]
    C --> D[(Browser SQLite or reference engine)]
    D --> UI[Chart + table + SQL]
    R[Saved plan] --> V
    classDef mint fill:#dcf8ec,stroke:#059981,color:#093f3a
    classDef ocean fill:#103d3d,stroke:#103d3d,color:#fff
    class P,C,UI ocean
    class Y,R,D mint
```

The hosted planner receives the question, released context and prior plan. Database rows stay out of the prompt. DeepSeek answers by default. When it cannot, the free Particle-1 answers instead through OpenRouter. Its host keeps questions and may train on them. Visitors share an allowance of ten live requests per IP every six hours across both models and all enabled datasets. Query builder and saved examples use no AI quota. The standalone HTML contains precomputed answers and makes no model calls.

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

This optional development setup runs the original Python reference engine. Visitors only need the hosted website. The React frontend is prebuilt. Use Python 3.12 for the local server and Git 2.28 or newer for Model Studio. If you downloaded a source archive, start in the extracted folder.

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

## Where to work

Branches and merge requests live on GitLab. Each merge to `main` is copied to GitHub by `ci/publish.sh`. Do not merge on GitHub. Model files are in `querytide/`, and `models` is a link to it.
