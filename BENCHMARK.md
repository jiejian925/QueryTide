# Tok live evaluation

The hosted model was **deepseek-v4.1-flash-1214** via [Tok](https://tok.my/). The API accepted a bearer token, returned the model from GET /v1/models and answered requests at POST /v1/chat/completions. No other model was substituted.

| Database | First pass, medium | First pass, hard | After retry | Chart types matched after retry |
|---|---:|---:|---:|---:|
| Delivery orders | 5/5 | 5/5 | 10/10 | 10/10 |
| NYC flights | 4/5 | 4/5 | 10/10 | 10/10 |
| Formula 1 | 5/5 | 5/5 | 10/10 | 10/10 |
| **Total** | **14/15** | **14/15** | **30/30** | **30/30** |

The [first run](results/first-pass.json) had 28 correct responses out of 30 (93.3%). Flights 03, precipitation at JFK, returned an incomplete response. Flights 07, the two lowest-delay months within a holiday window, failed response validation or transport. The adapter combined those two error categories, so the precise cause is unknown. No incorrect numerical results were returned on either request. Both failed before executing SQL. Two single retries raised the token allowance from 1,600 to 4,096 and timeout from 50 to 90 seconds. Both passed. There were 32 live requests total. Successful responses reported 20,166 input tokens and 12,166 output tokens. Billing and failed-call token counts are unknown.

## What was checked

[The cases](benchmark.py) include monthly or categorical breakdowns with date and region filters at medium difficulty. Hard cases combine date boundaries, joins, top or bottom N selection, group-size thresholds or successive percentage-point changes. No reference answer was sent to Tok. These are curated, answerable questions within the supported catalog. They do not measure arbitrary SQL generation, multi-turn reasoning or refusal quality.

1. The application sent only the question and approved context to Tok, requesting JSON. The model selected the metric, dimensions, filters, dates, analysis operation and visualization. Application code compiled SQL, executed locally, applied rankings or changes and rendered the charts.
2. [The independent grader](grade.py) scanned the source tables with separate Python lookups and aggregation. It checked exact plan fields and compared every ordered bucket and requested measure. Floating-point tolerance was 0.0000001. Delivery used the seeded eligible-order snapshot. The grader did not regenerate the source data.
3. Chart type checks accepted lines or columns for time series, horizontal or vertical bars for group comparisons and rankings, and diverging bars for change. The resulting 30 charts include 6 lines, 7 column charts, 14 horizontal bar charts and 3 diverging charts. Browser checks verified the number of displayed marks against reference rows. This tests chart selection and rendering, not a human preference score.
4. Open **Benchmarks** in [the standalone dashboard](Delivery-Lens.html) for every question, result, chart, reference comparison, SQL, bound parameters and returned token counts. [Final JSON](static/benchmark.json) contains the same results.

## Reproduction

Run the app once to build the seeded delivery database. Run `python grade.py` for offline verification of the included responses. To run a **paid** new suite, work in a separate project copy, move the existing results directory aside, then run `python benchmark.py` followed by `python grade.py`. The runner skips existing answer files and uses three concurrent workers. It makes at most 30 calls, with no automatic retries. To recreate the HTML from the local results run `python export_demo.py` after installing development dependencies. The included report describes the original recorded run.
