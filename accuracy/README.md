# AI accuracy tests

100 reviewed questions, 25 for each dataset. 84 have an accepted SQL answer. The other 16 cannot be answered from the data, so the AI should decline or ask. The AI never receives these questions or answers in its instructions.

```sh
python build_browser.py && python commerce.py   # commerce.py needs duckdb-extension-tpch, see relational.yml
node accuracy/run.mjs check                     # accepted answers against the query checks, no AI and no cost
TOK_API_KEY=... node accuracy/run.mjs ai 3 100  # each question three times, spends provider credit
```

The same run is available on GitHub under **Actions → AI accuracy** once the repository has a `TOK_API_KEY` secret. Start with 20 questions.

The report separates wrong answers from declined questions and errors. A result is correct when its rows match the accepted answer. Column names, column order and extra columns are ignored. Decimals may differ by 0.01 percent, or by 0.00005 for small fractions. A right value rounded to at least two decimals, or a share given in percent, also counts. No accuracy score has been recorded with these questions yet.
