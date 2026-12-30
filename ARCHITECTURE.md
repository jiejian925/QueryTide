# QueryTide · Live analytics review

[Open Global Commerce](https://querytide.vibrantgoldfish3.chatgpt.site/?dataset=commerce) · [Model review](https://gitlab.com/jie-group3/Jie-project/-/merge_requests/2)

## Decision

Keep the existing Sites database and object store for this release. Visitors need no local database, account or upload. The AI provider receives the relevant model files, the question and limited prior context. The application executes generated SQL and computes the answer and chart from returned rows. The test questions and their results are never sent to the AI. Reviewed answers travel with a release, and only code reads them.

### Cloud options

| Option | Public pricing and data availability | Decision |
|---|---|---|
| [Cloudflare D1](https://developers.cloudflare.com/d1/platform/pricing/) | The existing eight-table database uses about 290 MB in the SQLite build. Published Free limits include 5 GB and 5 million rows read daily. Workers Paid includes 25 billion reads monthly. | Keep the current connection. Large scans are a constraint. Two complete scans of the 2,699,249 order lines alone exceed the published Free daily read allowance. |
| [R2 Standard](https://developers.cloudflare.com/r2/pricing/) | The three compressed relational snapshots total about 21 MB. The published monthly allowance is 10 GB-month, one million writes and ten million reads. | Reuse R2. A browser worker reads one selected snapshot and runs SQLite in memory. These are public demonstration datasets. Do not apply this approach to confidential data. |
| [BigQuery on demand](https://cloud.google.com/bigquery/pricing) | The published allowances include 10 GiB storage and 1 TiB query processing monthly. The common US on-demand price above that allowance is $6.25/TiB. | A good alternative for analytical traffic. For a hypothetical 500 MB billed per query, 2,000 questions fit under 1 TiB. At 5,000 such queries the excess is about $7.96. Rounding, other projects, multiple statements and region affect those estimates. |
| [BigQuery public data](https://cloud.google.com/bigquery/public-data) | Public datasets charge users for query processing. The public-data documentation does not establish a hosted copy of this exact scale 0.45 fixture. | An account inventory still requires authenticated access. An unrelated public dataset changes the benchmark. |
| [Snowflake sample data](https://docs.snowflake.com/en/user-guide/sample-data-tpch) | SNOWFLAKE_SAMPLE_DATA provides TPC-H at SF1, SF10, SF100 and SF1000. | Convenient hosted samples. Scale and output values differ and warehouse compute can cost extra. |

Sites manages the actual bindings. Standard Cloudflare list prices do not establish the bill for this account. No GCP project, credentials, storage or billing settings were created or changed. Provider token fees are separate. An IP quota cannot guarantee a global spending cap.

### When to switch Commerce to BigQuery

If repeated timeouts or row scans justify it, load each source table separately into the same dataset and region. Partition orders by order date and lineitem by receipt date. Cluster on join keys based on observed query scans. Preserve the composite product and supplier cost key. Use a read-only dataset viewer identity with job submission rights in a separate billing project. Require dry runs and maximumBytesBilled, query quotas and explicit date predicates on large requests. Billing alerts alone do not cap spend. Switch the dialect in the model and compare independent results before rollout. The quoted $40 credit has not been relied on or verified.

## Competitor research and application

| Reference | What matters in practice | QueryTide decision |
|---|---|---|
| [Databricks Genie](https://docs.databricks.com/aws/en/genie-agents/best-practices) | Structured context, narrowly defined business terms and explicit clarification policies improve consistency. | Implemented scope notes and targeted clarification instructions. Date coverage is checked before spending an AI request. Each response includes a revision. |
| [Snowflake Cortex Analyst](https://docs.snowflake.com/en/user-guide/views-semantic/verified-query-repository) | Reviewed natural-language questions paired with verified SQL provide an accuracy baseline. Snowflake can use verified queries to guide generation. | Adapted as test-only cases. GitLab runs independent small fixtures. The full-data suite runs offline. The planner never receives the reference queries. |
| [dbt Semantic Layer](https://docs.getdbt.com/docs/use-dbt-semantic-layer/dbt-sl) | Definitions live in one governed project, and automation resolves joins. | Each schema describes physical columns, grain, measures and join keys. The model writes its own joins. A checker refuses joins that would count a row more than once. See [Query checks](#query-checks). |
| [Lightdash](https://docs.lightdash.com/llms.txt) | Skills can be downloaded, validated and versioned as code. | One skills.md per database follows the same branch as its YAML. A signed protected-branch release can update guidance without shipping a replacement UI. |

### Query checks

Each `schema.yml`, or table file of Commerce, lists the unique keys of its tables. Before a query runs, [guard.mjs](web/guard.mjs) reads the SQL and works out whether a join can repeat the rows behind a SUM, AVG or COUNT. An unsafe query goes back to the AI once with the reason. If the second attempt is unsafe too, nothing runs. SQL that the parser cannot read is refused in the same way. An average of a repeated value, such as the seats of an aircraft over its flights, runs only when its measure name says it is per row of the table that does not repeat, as in `average_seats_per_flight`. The wording of the question is not enough, because its "per flight" may belong to another measure. CI confirms that every listed key is unique in the real data.

Common Commerce questions run on daily totals instead of 2.7 million order lines. After the join check, [rollup.mjs](web/rollup.mjs) moves a SELECT to a totals table only when the joins, filters, groups and formulas are ones the table stores exactly. Every other query runs unchanged. **Show SQL** opens the query that ran and says "Read from daily totals". CI compares 11 query shapes with the detailed tables.

Every AI answer has a receipt. [receipt.mjs](web/receipt.mjs) reads the measure, date column, period, filters, grouping and tables from the SQL, and separates what code checked from what the AI chose. Metrics with a `sql` line are exact formulas, and the receipt says whether the query uses one unchanged. That covers the calculation only, so it is one line of the receipt and no longer a badge.

Code compares the query with the question in five ways:

1. A value, year or period that the question names must be in the query.
2. A filter must come from the question, from the earlier answer of a follow-up, or from a declared default.
3. The date column must be the default of the metric, unless the question names another one.
4. A period must be complete.
5. Averages and distinct counts must not be combined again in a second step.

A July rule that only picks the busiest airport does not limit the total around it to July, whether the rule stands in an inner query or on another copy of the same table. "Per month" and "monthly" ask for a split as "by month" does. "Top 10" sets the length of a list and gives no reason for another limit of 10.

On a mismatch the AI gets one more try with the reason. When the answer still does not fit, or the second try fails, the page shows **Check this answer** and names the mismatch. A comparison that fails shows a warning too. At most three AI calls go into one answer: the first, one after an error and one after a mismatch. A corrected query for flights, racing or delivery first runs in the browser. When it fails there, the page shows the first answer with its warning and asks nothing more. A saved answer keeps its warning. It is compared again with the question as typed now, because SHIP is a way to ship and "ship" is not. The AI receives the question, its own query and the reason, and never a table row.

The `scope` block of each schema declares the date columns, what a country can belong to, the everyday words for tables and columns, the words such as "from" and "to" that say which end of a flight is meant, and the default filters. Each metric names its default `date`. The site uses this block for the checks and leaves it out of the AI prompt. A release without one is checked with the block that the site was built with. For Commerce the block is put together from `model.yml` and the table files. [period.mjs](web/period.mjs) reads dates in questions and [words.mjs](web/words.mjs) lists the common words that name no data.

The rules of a query keep their AND, OR and NOT. A rule in the ON part of a LEFT JOIN counts as a filter only when the result needs the joined row. Each result of an answer is compared on its own, so one that is right does not cover for another. A date rule that cannot be worked out day by day is reported and not guessed.

The comparison reads words, not meaning, so no warning is not a proof. It does not catch a join on an unrelated column, or a word that has another meaning in the data than in the question. "What did customers rate our delivery?" can pass with the late rate, for example. [The accuracy tests](accuracy/README.md) measure how often a wrong answer has no warning, with 100 held-out questions and 40 queries broken on purpose. All 40 now get a warning that names the mistake, and none of the 40 right ones does.

### Validation and limitations

Commerce uses synthetic TPC-H-derived data. In the live delivery test, mixing receipt and order dates changed France's annual amount from 607,470,092.41 to 614,932,793.28. The revised skill keeps a common receipt basis across a delivery comparison unless the user names a different date. Calendar 2025 has no coverage. The 1997 answer is 2,526 SHIP deliveries, with revenue for all shipping modes. A separate question ranked five customer regions within each of two years using a window function.

The model can still choose the wrong metric, ask an unnecessary clarification or produce an expensive query. A read-only SQL filter and output limits do not prove analytical correctness or bound database scans. Never expose private data through this demo. The four CI fixtures verify definitions and expected results. They do not certify a live LLM accuracy percentage.
