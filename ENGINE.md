# Delivery Lens semantic engine

The Python engine turns a structured plan into a parameterized DuckDB query. It runs offline. The [dashboard and hosted planner](README.md) wrap this module.

## Quick start

In a fresh checkout or extracted archive, use Python 3.12 and run the following from the folder containing this file.

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-dev.txt
python -m engine build
python -m engine catalog
python -m engine query example/plan.json
python -m pytest -q
```

On Windows PowerShell activate with `.venv\Scripts\Activate.ps1`. For runtime only install requirements.txt. Build once per filename. Use a fresh filename to rebuild.

The fixture spans May 1 through July 1, 2018 inclusive. The example returns May 1/4 and June 2/6. Its change is +8.333333 percentage points. For 12,000 generated purchases across 2018, try the following.

```bash
python -m engine --db seeded.duckdb build --seed 42
python -m engine --db seeded.duckdb query example/plan.json
```

## Python integration

```python
from engine import Engine

with Engine("delivery.duckdb") as engine:
    context = engine.context()
    answer = engine.query({
        "metric": "late_rate", "group_by": "purchase_month",
        "start": "2018-05-01", "end_exclusive": "2018-07-01", "state": "SP"
    })
    print(answer["change_pp"])  # 50.0
```

Use one engine per caller. Pass the query method a dictionary with all five keys. Use null for all states in JSON. Dates are ISO calendar days, end exclusive, within coverage, up to 366 days. Invalid plans raise ValueError. Use the catalog and state list to constrain choices beyond the structural JSON schema. Only reviewed project files and snapshots should be loaded. Never give a model the database connection.

## Editing the model

- [delivery.yml](example/delivery.yml) defines public IDs, descriptions and aggregation operations. The compiler supports count, count_late and a ratio of late to eligible counts. Additional business operations or groupings need reviewed Python and tests. Synonyms guide a future planner. The engine accepts canonical IDs.
- [compare-delivery.md](example/compare-delivery.md) supplies optional planner instructions. Disabling it hides the skill from context. The engine computes percentage-point changes independently for exactly two full adjacent purchase months with data in both.
- [build.py](engine/build.py) materializes one eligible order per row. Delivery on the promised day is on time. Missing dates and undelivered orders are excluded. The snapshot reports source totals, missing dates among delivered orders and eligible totals.
- [Sample response](sample-answer.json) includes raw fractions, counts, generated SQL, bound values, context hash, dataset version and warnings. Months without eligible rows are omitted. Missing comparisons return null. The small-group warning uses an adjustable code threshold of 30 orders.
- [Tests](tests/test_engine.py) cover all eight executable starter cases. The application tests also exercise all four non-query cases in replay. GitHub Actions runs offline tests when this project is pushed as a repository root.

The CLI is for trusted local operators. The read-only connection disables external access and extension autoloading, limits DuckDB memory to 256 MB and requests cancellation after two seconds. These are in-process controls. Add process isolation and resource enforcement before public hosting.
