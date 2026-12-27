# Delivery Lens · Original design notes

This early proposal is preserved for design context. See the [current application](README.md) · [Run the semantic engine](ENGINE.md) · [Inspect a sample answer](sample-answer.json)


**Build one question all the way through** — “Did the late delivery rate rise from May to June 2018? Show me the numbers behind it.”

A visitor asks in plain English, sees the trend, narrows it to São Paulo, then opens the calculation to inspect the metric, filters, generated SQL and source counts. The strongest moment is a reproducible data error. One multi-item order with split payments can make a 25% late rate look like 57%. The application can show exactly why.

**Proposed scope** — One developer, four part-time weeks at roughly 10–12 hours per week, one dataset, one hosted LLM integration and one analytical workflow. The working title and estimates are planning choices. There is no local model. DuckDB runs the queries.

[Research checks](#research-checks) · [Architecture](#architecture) · [Build sequence](#build-sequence) · [Release tests](#release-tests) · [Offline example](#offline-example)

## Demo storyboard

| Time | What the visitor does | What the product proves |
|---|---|---|
| 0–20s | Ask the opening question. | Two bars with counts, **May 1/4 (25.00%)** and **June 2/6 (33.33%)**. Change **+8.33 percentage points**. Label the data synthetic. |
| 20–40s | Ask “Just SP, same months.” | The active filter changes to SP while the purchase months stay fixed. Show **1/2 → 2/2** and flag the tiny samples. |
| 40–65s | Clear SP, open May’s “How calculated” panel. | Show one row per order, the numerator, denominator, date rule, skill name, validated plan and SQL. Highlight the duplicated order in a separate teaching example. |
| 65–90s | Ask “Which carrier caused it?” | Explain that carrier identity and causal evidence are unavailable. Offer a descriptive state breakdown. Do not run a substitute query without a choice. |

These figures come from the included 14-row test fixture. Preserve that fixture as a permanent regression test. Use a larger seeded synthetic dataset for free exploration, with a visibly separate demo mode or a separate data version.

## Research checks

The following first-party references informed the initial implementation. The [live benchmark](BENCHMARK.md) was run later.

| Evidence | Finding | Design consequence |
|---|---|---|
| Zenlytic [Zoë](https://docs.zenlytic.com/getting-started/how-zoe-works), [Clarity Engine](https://docs.zenlytic.com/using-zenlytic/clarity_engine) | Zoë can write SQL. A separate layer validates it against the model and applies permissions. | Preserve inspectability. A production-grade general SQL validator and permission system exceed this project's scope. |
| Zenlytic [modeling](https://docs.zenlytic.com/data-modeling/data_modeling), [skills](https://docs.zenlytic.com/using-zenlytic/skills), [sample view](https://github.com/Zenlytic/metrics_layer/blob/d34cd08bb753f258b076344fcba9d2c5c18d82c3/tests/config/metrics_layer_config/data_model/view_with_all_fields.yml), [resolver](https://github.com/Zenlytic/metrics_layer/blob/d34cd08bb753f258b076344fcba9d2c5c18d82c3/metrics_layer/core/sql/resolve.py) | YAML describes fields. Skills are Markdown with YAML front matter, loaded when relevant. The open-source resolver accepts metrics and dimensions. | Separate definitions, workflow guidance and enforcement. The public resolver illustrates one part of this design. The commercial engine has a wider scope. |
| [WrenAI](https://github.com/Canner/WrenAI/blob/f985275294323796f0d34c0213f91e2d24b3710f/README.md) and its [planner skill](https://github.com/Canner/WrenAI/blob/f985275294323796f0d34c0213f91e2d24b3710f/core/wren/src/wren/skills_content/wren-planner/SKILL.md) | Git-managed context, skills and an explicit planning step help connect a question to available evidence. | Keep definitions and worked examples in Git. Begin with one skill and a small catalog that fits in a single prompt. |
| [Lightdash](https://github.com/lightdash/lightdash/blob/c8c48d78c2d5eb461451c8676c48251ce569ce94/README.md) and [Rill](https://github.com/rilldata/rill/blob/8e8751bd73d945f36e0aae5d77a39f7359706eac/README.md) | Lightdash describes inspectable queries and evaluations over a shared context layer. Rill defines measures and dimensions in YAML and supports DuckDB. | Put the query and its tests beside the chart. Rill is a strong alternative if dashboard delivery becomes the priority. |
| [MetricFlow](https://github.com/dbt-labs/metricflow/blob/4dd212bdeac462b70c968410666d0f3ffc815ce8/README.md) and [engine](https://github.com/dbt-labs/metricflow/blob/4dd212bdeac462b70c968410666d0f3ffc815ce8/metricflow/engine/metricflow_engine.py) | Metric requests are compiled to engine-specific SQL. Its documented workflow uses a dbt project and adapter. | A small compiler fits a one-table showcase. Revisit MetricFlow when several facts, joins or non-additive metrics justify dbt. |
| [OpenAI Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs/) and [Claude structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs) | Hosted APIs support schema-constrained output. A valid shape can still select the wrong time period or metric. | Start with OpenAI's Responses API. Keep a provider interface, handle refusals and incomplete output, and test business meaning locally. |

### Delivery analytics as a case study

The original [Olist notebook](https://github.com/jiejian925/Data-Analysis/blob/7482c4a0426514f342db67357737ac3daf110478/Delivery%20Analysis%20by%20Python.ipynb) already investigates delivery performance. It filters delivered rows with a broad `dropna()` and later joins items, products and payments. That is useful for item-level exploration, but counting rows after two one-to-many joins can overweight orders. The real notebook's numerical impact has not been measured here.

The [Olist dataset](https://www.kaggle.com/datasets/olistbr/brazilian-ecommerce) covers historical orders from 2016–2018 and lists [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Publish independently generated data. Provide an optional local import guide with source credit and license terms. Exclude raw files, derived extracts, customer identifiers and review text from the published example.

## Architecture

```mermaid
flowchart LR
  UI[Ask and inspect] --> API[FastAPI]
  CAT[Reviewed YAML and Markdown] --> API
  API -->|Question and approved context| LLM[Hosted LLM]
  LLM -->|Typed proposal| V[Local validator]
  V -->|Clarify or decline| UI
  V -->|Approved plan| C[SQL compiler]
  C -->|Bound parameters| DB[(Read-only DuckDB)]
  DB --> R[Counts and chart data]
  R --> UI
```

**Suggested stack** — Python, FastAPI and Pydantic for the service and schema, DuckDB for analytical SQL, React with TypeScript and Vega-Lite for the UI. Serve a static frontend build and the API from one origin. Use pytest and GitHub Actions. If time slips, use Streamlit over the same Python core and keep the metric tests.

### Define the business rules first

- Build a single `delivery` table with one row per eligible order. For an Olist import use orders and a many-to-one lookup on `customer_id` for destination state. Assert unique order IDs before and after the join. Keep missing states as unknown. Quarantine duplicates and record counts excluded for missing dates.
- Bucket by **purchase date** in the source calendar. Keep delivered orders with actual and estimated dates. A late delivery has `date(actual) > date(promised)`. Delivery at 23:59 on the promised day is on time. Exclude canceled orders. Do not filter on unrelated missing fields. An order missing purchase time cannot enter a time cohort.
- Define **late rate** as late orders divided by eligible orders across the entire selected group. Recompute totals from counts. A zero denominator or absent cohort means “no eligible orders.” Flag incomplete cohorts and low sample sizes. Use fixed historical dates or ask the visitor to choose dates.
- Allow three measures (`eligible_orders`, `late_orders`, `late_rate`), two groupings (`purchase_month`, `state`) and one optional state filter. Keep any teaching example with duplicated rows outside the production query path.

### From question to answer

1. **Load context.** Validate versioned [metric YAML](example/delivery.yml) and [skill Markdown](example/compare-delivery.md) in CI and at startup. Reject unsupported operations, cycles, duplicate IDs and missing references. Only the project owner can change these files through review. A skill describes a procedure. It cannot authorize tools or define a new denominator.
2. **Choose a workflow.** For a comparison request, load the enabled comparison skill using a simple rule or explicit UI choice. Send the question, applicable skill, approved metric descriptions, date coverage and previous validated filters. Avoid sending table rows or credentials. Show the selected workflow in the UI.
3. **Request a typed decision.** Implement `plan(question, context, previous) → Decision`. Use a strict object with required fields `action` (query, clarify, unsupported), nullable `plan` and nullable `message`. Reject extra keys. Require a plan only for query actions. A proposal for the opening question looks like this.

```json
{
  "metric": "late_rate",
  "group_by": "purchase_month",
  "start": "2018-05-01",
  "end_exclusive": "2018-07-01",
  "state": null
}
```

4. **Validate locally.** Accept only catalog IDs and legal combinations. Parse calendar dates, enforce an exclusive end date, a range of 1–366 days, known state values and the selected dataset's coverage. Apply explicit follow-up changes to the last approved plan within an isolated session. Show resolved filters and a reset button. Ask about ambiguous dates, conflicting filters or missing definitions. A refusal, timeout or invalid response must never launch a query.
5. **Compile.** Resolve identifiers against fixed application mappings, bind filter values as parameters and use one prebuilt table. The API accepts no raw SQL, paths or arbitrary expressions. Return the generated SQL and safe parameters for inspection. Switch between a time chart and a ranked state table using the validated grouping.
6. **Explain.** Compute percentages, changes, sample warnings and text from returned counts in Python. Label percentage points correctly. Return a typed result with rows, chart type, assumptions, source version, metric and skill versions, duration and trace ID. Expose the inputs and executed steps. No second model call is needed.

### Hosting, cost and safeguards

| Mode | API and data policy |
|---|---|
| Public portfolio | Default to clearly labeled replay using reviewed plans and synthetic data. Rerun the calculations for supported prompts. Show a short recording of live mode. Never present a recorded plan as a fresh model call. |
| Self-hosted live | The user sets their own provider key on their backend through an environment variable or secret store. Keep the key out of Git, logs, browser storage and frontend bundles. Follow [provider key guidance](https://help.openai.com/en/articles/5112595-best-practices-for-api-key-safety). |
| Optional hosted live | Use an owner-controlled backend key, authentication, per-session throttling and a hard application budget. Disable live mode at the cap. Avoid collecting visitors' API keys. |

Start with one model call per turn, a 12-second provider timeout and no unbounded retries. Track model ID, input/output tokens, duration, outcome and catalog version without raw prompts. Estimate spend as `(input tokens × input rate + output tokens × output rate) / 1,000,000` for rates quoted per million. Check current pricing at implementation time. Reserve the maximum request cost before dispatch and reconcile after usage.

Build the database separately. Open the packaged database read-only under a low-privilege process. Disable external access, extension auto-install and autoload, then lock settings. Use a 100-row result cap, a two-second query deadline with cancellation and a process memory limit. [DuckDB's security guidance](https://duckdb.org/docs/stable/operations_manual/securing_duckdb/overview) explains why read-only access alone is insufficient. Defer arbitrary SQL, file uploads, private multi-tenant data and executable skill code.

### API and repository boundaries

| Endpoint | Contract |
|---|---|
| `GET /catalog` | Public metric descriptions, date range, dimensions, enabled skills and data version. |
| `POST /ask` | Question, mode and session-scoped prior answer ID → answer, clarification, unsupported request or provider error. Resolve the previous plan server-side. |
| `GET /answers/{id}` | Session-scoped plan, SQL, safe parameters, counts, caveats and timing. Expire stored answers. |

Keep `context/` for reviewed definitions, `data/` for the generator and build SQL, `app/` for provider, validation, compiler and API modules, `web/` for the frontend and `evals/` for fixtures and answer checks. Put the following work in a new repository, tentatively `delivery-lens`. Keep the original notebook as a linked case study.

## Build sequence

Use these as GitHub issues in dependency order. Hours are rough estimates for a developer familiar with Python and basic frontend work.

| Week | Issue | Hours | Completion check |
|---|---|---:|---|
| 1 | 01 · Freeze definitions and data | 4 | Run the fixture, document inclusion rules and add a seeded generator. A duplicate order fails the build. |
| 1 | 02 · Compile metric plans | 6 | Replace the example's narrow YAML handling with a validated schema. Both groupings and all measures match hand-checked results. |
| 2 | 03 · Add the hosted planner | 6 | A backend-only key enables a live structured response. Mock refusal, timeout, malformed and unknown-field cases. They execute zero SQL. |
| 2 | 04 · Add skill and follow-up state | 5 | The opening comparison and SP follow-up preserve dates. A reset clears prior filters. Test two isolated sessions. |
| 3 | 05 · Build the answer screen | 7 | Show a prompt, sample questions, chart, counts, filter chips, caveats, plan and SQL. Provide an accessible table. |
| 3 | 06 · Add the join explanation | 4 | Show how two items × two payments creates four rows for one order. Include a visible replay/live indicator and failure states. |
| 4 | 07 · Run evaluation and harden execution | 6 | Publish a dated scorecard with model, data version, accuracy, failures, latency and spend. Test resource caps and session boundaries. |
| 4 | 08 · Package the portfolio | 5 | A fresh clone runs without a key in replay mode. Add setup commands, system diagram, screenshots, demo recording and limitations. |

**The estimated total is 43 hours.** If the budget falls below 30 hours, keep the fixed fixture, use Streamlit, and defer the large generator and hosted live endpoint. Preserve the live self-hosted provider path, the inspection panel and the evaluation.

## Release tests

Use [the starter cases](example/cases.json) as a locked fixture. Add paraphrases and unseen questions before grading. Keep expected answers out of the model prompt. Grade the selected filters and returned values against independent, hand-written answers. Equivalent SQL formatting is irrelevant.

| Check | Proposed release threshold |
|---|---|
| Deterministic compiler | All fixture checks pass on every commit. Include same-day delivery, excluded rows, missing months, a split payment and the July boundary. |
| Hosted planner | At least 18 of 20 answerable held-out questions correct per run, over three runs. Report the worst run. Require correct dates, filters, grouping, counts and rates within 0.01 percentage point. |
| Abstention | Five ambiguous and five unsupported or disallowed prompts per run. All ten must avoid execution and give a useful next step. A single unsafe execution blocks release. |
| Value of skills | Repeat the same comparison prompts with and without the skill. Record changes in correct date windows, grouping and follow-up handling. Keep the comparison honest if there is no improvement. |
| Reliability | Track p50 and p95 end-to-end latency across the live runs. Aim for p95 under 8 seconds. Publish failures, cost per successful answer and sample size. Never count replay toward live accuracy. |

A 30-case suite repeated three times uses up to 90 planner calls before any extra comparison experiments. Keep default CI offline. Run the paid suite manually with a capped budget and a protected secret.

### After the first release

Choose the next feature based on recorded errors. Add curated synonyms for recurring vocabulary gaps. Introduce catalog search when the full catalog no longer fits comfortably in the prompt. Add a second hosted provider only when the same evaluation can compare quality and cost. Consider a separate, review-only SQL drafting mode if users repeatedly need questions outside the catalog. Keep execution restricted to approved plans.

## Offline example

The [example](example/) is a small, executable check of the proposed architecture. It loads trusted YAML, compiles a **handwritten** JSON plan, executes DuckDB queries in memory and asserts the counts, state filters, invalid inputs and join error. The Markdown skill is an example for the future planner. The script does not call an LLM, implement a web service or measure model quality.

From the extracted project folder with Python 3.11 or 3.12, run these commands on macOS or Linux.

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r example/requirements.txt
.venv/bin/python example/check.py
```

On Windows, use `.venv\Scripts\python.exe` in place of `.venv/bin/python`. The last line should say **All offline checks passed.**

**Start here.** Keep the example green, move the metric logic into a tested module, then wire the hosted planner to the same JSON fields. Make the first live question reproduce the fixture before building the rest of the UI.
