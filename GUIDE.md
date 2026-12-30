# Delivery Lens

Select **Delivery orders**, **NYC flights** or **Formula 1** from the menu beside the QueryTide name. The [open datasets guide](datasets/README.md) describes the included SQLite and DuckDB files, licensing and join checks. Delivery orders contains 12,000 synthetic Brazilian e-commerce deliveries from 2018. Ask about late deliveries, filter to a state, inspect the calculation and export the results. The first screen runs a saved query against the local database. It never sends a request to an LLM on startup.

![Late delivery rate by month, with June highest](dashboard.png)

## Start locally

Use Python 3.12. Run these commands in the extracted delivery-lens folder.

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python run.py
```

On Windows PowerShell use `.venv\Scripts\Activate.ps1` for activation. Open http://127.0.0.1:8765 in a browser. The delivery database is created automatically. Both open datasets are bundled. The React bundle is included. No Node installation is needed for normal use.

Press the question box to choose a saved question, and select **Show SQL** for the query. **Table** and **Export CSV** show the underlying values. **More** holds the metric catalog, history, theme and spacing. A follow-up joins the chat of the question before it, and **History** lists each chat under its first question. **New analysis** starts another chat. Open **More → Benchmarks** to review [30 graded Tok questions](BENCHMARK.md). [Delivery-Lens.html](Delivery-Lens.html) is a self-contained read-only copy with saved answers and all benchmark charts. It cannot make API calls.

## Live DeepSeek through Tok

In a [Tok model workspace](https://tok.my/) select `deepseek-v4.1-flash-1214`, create a fresh API key, and keep it private. Stop the existing local app and run the following.

```bash
python run.py --live --provider tok
```

Paste the key into the hidden terminal prompt, or set TOK_API_KEY in a private server environment. Open the app and select **Ask** and the model name under **More → AI questions**. Tok uses the fixed HTTPS endpoint https://tok.my/v1/chat/completions with bearer authentication. The key stays on the backend. Questions, catalog definitions, aggregate metadata, analysis guidance and prior approved filters are sent to Tok. No raw table rows are sent. Each live turn can incur a charge. Use a newly issued key if any previous key appeared in chat.

Try “Rank the three worst months by late rate in SP during 2018, highest first.” The returned plan must use approved dimensions, metrics and filters. Ranking, minimum sample size for rates, and consecutive-period rate changes are supported by this adapter. Change values use percentage points. The API may return incomplete plans. Failures stop before execution if the decision cannot be validated.

## Test OpenAI privately

Stop the server with Ctrl+C. Run the following in the same virtual environment.

```bash
python run.py --live
```

Enter an OpenAI API key at the hidden terminal prompt. The launcher can also read OPENAI_API_KEY from the current process environment. Never paste keys into chat, the question box or tracked files. Reload the page and choose **Replay → live**. Ask “What percentage of orders arrived late each month for Q1 2018?” Then try “Just SP, same months.” Check the date range, state, SQL and token usage under **Inspect query**.

- Live calls use the OpenAI Responses API with structured output and store=false. The default model is gpt-4.1-mini. Set OPENAI_MODEL to another available compatible model if needed.
- Each live turn sends the question, prior approved plan if present, catalog, skill and aggregate snapshot metadata. No raw order rows are included. Only the latest valid plan is carried over. Restate the full question after a clarification.
- The server starts in replay mode. The live limit defaults to 30 attempted calls per process and can be changed with LIVE_CALL_LIMIT. This is a request cap, not a billing limit. There are no automatic retries. Restarting resets the cap. Set provider spending controls separately.
- Use this launcher locally. No public authentication or durable quota system is included. Do not expose a live key-backed server publicly. Query responses are kept in memory for up to 30 minutes of access, capped at 256 answers. Refreshing the page clears this edition's history. Use New analysis if the previous answer expired.

## Verification

```bash
python -m pip install -r requirements-dev.txt
python -m pytest -q
python example/check.py
```

The offline suite covers the SQL compiler, both synthetic datasets, all replay cases, session isolation, mocked Responses API success and failure paths, and the evaluation runner. The recorded Tok evaluation is in BENCHMARK.md. OpenAI tests are mocked.

Optional paid tests cover delivery only and run separately from the server. They prompt for a key if the environment variable is absent and bypass the web request counter.

```bash
python evaluate.py --live
python evaluate.py --live --full
```

The first command makes one request. The second makes up to 30 requests covering 20 answerable prompts, five ambiguous prompts and five unsupported requests. It reports exact plan and action agreement, usage and timing. Only matching plans execute. Review the returned actions for cases 21–30 separately. Targets per full run are at least 18/20 correct plans and no attempted queries on cases 21–30. A provider error stops the run. Repeat the full suite three times only if the cost is acceptable.

## Project guide

- [Original design and milestones](PLAN.md) and [engine guide](ENGINE.md)
- [Metric definitions](example/delivery.yml) and [comparison skill](example/compare-delivery.md)
- [FastAPI endpoints](app.py) and [planner adapter](planner.py)
- [React source](web/main.tsx) and [mobile screenshot](mobile.png)

The application uses interactive SVG trends, CSS bars and HTML tables. To rebuild the included frontend after edits, run `npm ci` and `npm run build` inside web/ with Node 24. The style sheet lives in static/. The app includes three preconfigured models. The two open datasets share a portable SQL compiler. The example provides no measured evidence about actual carriers or Olist outcomes.
