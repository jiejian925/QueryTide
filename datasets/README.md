# Two open datasets, two SQL engines

The new databases occupy **60,645,376 bytes combined**. Both ship in the app archive. No database server, API key, download or import is required for replay. The original delivery demo remains available.

| Database | Engine | Source tables | Base rows | Size |
|---|---|---:|---:|---:|
| [NYC flights](flights.sqlite) | SQLite | 5 | 336,776 flights | 41.50 MB |
| [Formula 1](racing.duckdb) | DuckDB | 47 | 27,797 race results | 19.15 MB |

## Explore

Run the [app](../README.md) and use the **Database** selector. Changing databases resets active context and opens a replay example. Each model has a separate YAML catalog, date coverage, example questions and permitted filters. Inspect query shows the actual joins, parameters and metric definition. Numeric rates are fractions in SQL and CSV, percentages on screen.

### NYC flights · 2013

![NYC flight dashboard](flights.png)

Try **Weather** to compare delays at JFK. The five left joins link carrier to airline, origin and destination to two airport aliases, tail number to aircraft, and origin plus scheduled UTC hour to weather. The weather category uses recorded precipitation. A missing dimension is grouped as Unknown. Missing arrival delay is excluded from the rate. Of 336,776 flights, 327,346 have a recorded delay and 80,100 arrived at least 15 minutes late (24.47%). Do not infer the reason for a missing delay or a causal effect of rain.

[nycflights13](https://github.com/tidyverse/nycflights13/blob/main/DESCRIPTION) by Hadley Wickham and Posit, [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The five [Rdatasets](https://vincentarelbundock.github.io/Rdatasets/) CSVs were imported into SQLite with typed fields, blank values mapped to NULL, source row identifiers and uniqueness indexes. [Catalog](flights.yml).

### Formula 1 · 1950–2026

![Formula 1 dashboard](racing.png)

Try **Pit stops**. Each race result joins to race, driver, constructor and circuit. Stops are grouped by race and driver before a left join. A driver can have multiple result rows in a historical Grand Prix. The key is race ID plus displayed result order. A stop band describes a driver in a race. No record does not imply zero stops. Circuit type comes from the historical race record. The circuit lookup links the venue. Podium rate counts recorded positions 1–3 divided by all Grand Prix result entries, including nonfinishers and shared drives. Sprints are excluded. The full file has 3,537 podium entries. The opening chart covers just 2017–2026.

Data by [F1DB contributors](https://github.com/f1db/f1db), [release v2026.23.0](https://github.com/f1db/f1db/releases/tag/v2026.23.0), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The official CSV archive was checksum-verified and converted to DuckDB. The f1db prefix was removed and hyphens in table names became underscores. Columns are stored as text to preserve mixed codes and formatting. Explicit casts handle numeric comparisons. Six of the 47 tables are exposed through the [catalog](racing.yml).

## Reproduce the checks

From the application root, run `python -m datasets.verify`. The [saved report](verification.json) records exact comparisons for six flight analyses and five racing analyses. The verifier copies the participating tables to the opposite engine in memory and runs identical SQL with identical parameters. It compares the entire ordered output, including rates. It separately counts the base rows, joined rows and distinct fact keys, then checks reference totals. Verification needs additional temporary memory. The size target applies to the two files on disk.

The two new domains share a compiler. The original delivery engine retains its own query contract. These checks cover the bundled queries on SQLite and DuckDB only. No cross-database joins are needed. Tok live testing is documented in [the benchmark report](../BENCHMARK.md).

Use `GET /catalog?dataset=flights` or `GET /catalog?dataset=racing` and pass the same dataset in the JSON body of `POST /ask`. Omitting dataset selects delivery. Follow-up IDs must belong to the same session and dataset. Only catalog metrics, dimensions and one optional categorical filter are supported. The application refuses more than 100 groups to avoid presenting partial totals.

## Rebuild from upstream

Use a separate copy of the project without the two database files. Run `python -m datasets.build` from the project root. It downloads the [six source files](sources.json), checks SHA-256 and creates the databases without overwriting existing files. The flight CSV mirror can change. A changed hash requires source review. The included snapshots let you work offline.
