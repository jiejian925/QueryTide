# QueryTide web edition

[Open the hosted dashboard](https://querytide.vibrantgoldfish3.chatgpt.site). Site access is managed separately from the public GitHub repository. Visitors need a modern browser with WebAssembly and gzip decompression support. No installation, database credentials or personal AI key is needed.

## Explore

1. Choose Delivery orders, NYC flights or Formula 1.
2. Choose **Build query** to select a metric, grouping, filter and date range. The end date in the form includes that day. The compiled SQL uses the next day as its exclusive bound.
3. In **Live** mode, submit a question to DeepSeek through Tok. The browser accepts only supported model operations, validates the dates and filter and builds SQL from allowed identifiers. Saved examples, manual queries and recorded benchmark results do not call the AI service.
4. Inspect the SQL, parameters, definitions and data version or export the result as CSV. Benchmarks are historical results and do not measure current provider availability.

## Compound questions and records

Use **Build query → Records** to filter and sort individual records. Each live question can generate one to six independent, parameterized SQLite SELECTs on the selected dataset. Each statement can select individual fields, multiple grouping dimensions, totals and rates. Filters support exact values, lists, ranges, substrings and missing values. Each result defaults to 200 rows and supports up to 1,000. A truncation label appears when more records exist. Each accepted question uses a single request against the IP allowance, regardless of the number of SELECTs.

The model proposes a visualization for each statement. The browser checks actual columns, time axes, row counts and available measures before drawing charts. It opens the first chartable result. Use the result tabs for supporting records, the chart selector for alternatives and **Inspect SQL** for every statement and its parameters. The answer card uses returned values. A clarification or error hides the previous result.

Try these live questions.

- Formula 1 — Which Chinese drivers raced in F1, and in which seasons?
- Flights — Rank the five carriers with the most delayed arrivals among flights departing JFK in January 2013 and list the worst five flights.
- Delivery — Compare monthly late rates for SP and RJ in Q2 2018 and list the first five late SP orders with their IDs and dates.

The racing data counts Grand Prix result rows by recorded nationality. It excludes sprint results and practice-only appearances. The original flight metrics exclude missing arrival delays. The detail dataset also includes scheduled flights with missing delays.

## What runs where

The build joins the reference tables using the same data definitions as the original engine. It generates small summary snapshots and separate row-level SQLite snapshots with allowlisted columns. A browser worker loads the latter on demand and reuses the open database for subsequent questions. The browser loads the selected snapshot and computes rates from summed counts. This supports new combinations of filters and date ranges without transferring the source database files. The complete allowlisted records of each dataset are public. The browser can inspect all snapshot data. Use only shareable facts and definitions.

The Worker exposes a fixed planner endpoint. Only the server sends the provider credential to Tok. The site administrator can check the masked ending in the connection panel. Changing the credential requires access to the hosting provider's secret settings. No full key is returned by the API. Live prompts include the question, schema, skill, dates and prior plan. Keep private information out of questions and published metadata.

A visitor IP has **10 live requests per six hours**, shared across all datasets, sessions and devices using that address. A window begins on the first accepted live request. An accepted request counts even if the provider fails. The next request after the window expires starts a fresh allowance. The eleventh request gets HTTP 429 with Retry-After. Without a trusted edge address the service refuses live requests. Quota records use a salted digest of the edge IP and conditional cloud writes. Expired records are reused when the same IP returns. An IP quota is not a global spending limit. Configure a separate provider budget for public deployments.

## Administrator

The owner identity is checked server-side using Sites authentication. Only the configured administrator can save changes or see unreleased branches. Published definitions and previews are available to viewers. Workspace revisions are stored as conditional snapshots in R2. The GitLab connection uses a separate project token in browser memory and creates real Git commits on feature branches. It never uses the AI key. See [Model Studio](STUDIO.md) for review and release steps.

## Maintainer build

The following is for rebuilding the deployment. Use Python 3.12 and Node 24 in CI.

```sh
python -m pip install -r requirements-dev.txt
npm ci --prefix web
python build_browser.py
bash cloud/test.sh
```

The build generates the site assets under `hosted/` and a deployable Worker in `dist/server/index.js`. Configure an R2 binding named `BUCKET` and secret values named `ADMIN_EMAIL`, `IP_SALT` and `TOK_API_KEY`. Keep the salt stable. Only deploy behind a gateway that authenticates and overwrites the Sites user headers and trusted Cloudflare IP header. The hosted source and GitHub are separate deployments. A GitHub push alone does not publish a new website.

The Node suite runs the browser SQL implementation with all 30 benchmark reference results, model previews and releases. A mock provider and conditional object store exercise administrator checks, anonymous access, races, quotas and resets without incurring AI charges.

## Relational edition and owner setup

The hosted build preserves a fast summary cache. Detail queries use projected source tables for flights and racing. The latter groups pit stops per driver and race before joining. Select **Schema** to inspect lookup keys and fields. Query details include the executed SQL, parameters and referenced tables. The existing delivery model is unchanged.

**Global Commerce** uses synthetic data generated with the [DuckDB TPC-H extension](https://duckdb.org/docs/stable/core_extensions/tpch.html). At scale 0.45 the initial CI run produced 497,920,666 delimited bytes, a 561,004,544-byte SQLite reference and a 290,119,680-byte projected SQLite store. These are build measurements. Hosting storage and latency can differ. The fixture contains 2,699,249 order lines across 675,000 orders. It is an illustrative workload and carries no official benchmark score. The full SQLite reference and the hosted projection have different sizes. The projection omits unused columns, including addresses and comments.

1. Run the Relational checks workflow. CI builds the app, generates the database, loads a separate SQLite database with the hosted import protocol and compares five medium and five hard plans against independent SQL. The test invokes no paid provider. Retrieve **global-commerce-seed** from the successful branch run within seven days.
2. In the Sites checkout, preserve the existing BUCKET and secrets, bind D1 as DB, and include the schema-only migration in `cloud/migrations/0001_commerce.sql` in the site's migration directory. Publish the updated worker using the existing trusted gateway. Never accept client-supplied identity headers from the public internet.
3. Sign in as the configured site owner. Visit `/?dataset=commerce`, expand **Owner · Load Global Commerce** and select the extracted `commerce.ndjson.gz`. Keep the tab open while it streams. For an interrupted load, reselect the identical file. The importer uses the table keys to ignore duplicates and checks every table count before enabling queries. Use an empty dedicated database for a new version.
4. Verify revenue by region, monthly sales and gross profit by supplier. Compare counts with the workflow manifest. Open the SQL inspector to see the composite partsupp join. Check the deployed D1 query duration and usage before wider release. Local SQLite timings do not estimate D1 limits.

Global Commerce uses one row per order line. Revenue is extended price after discount before tax. Gross profit subtracts standard supply cost for the quantity. This model cannot establish historical changes in supply cost. Dates refer to orders. Customer and supplier geography use separate aliases. Minimum group size counts lines. Manual queries bypass the AI planner and still incur database reads. The live planner uses the existing per-IP quota.

### Hosted query performance

For this fixed scale 0.45 edition, build the optional result caches from the same database used for the seed. Run these commands from the repository root after the browser build and full correctness checks. Delete both generated cache files before changing the dataset or running the uncached benchmark again.

```sh
node cloud/warm.mjs .querytide/commerce/commerce.sqlite
node cloud/groups.mjs .querytide/commerce/commerce.sqlite
node cloud/package.mjs
node cloud/verify-hosted.mjs .querytide/commerce/commerce.sqlite
```

The dashboard labels precomputed results. Filtered queries always use D1. Large, uncached joins can exceed the hosted execution limit. The database import is locked after verification.
