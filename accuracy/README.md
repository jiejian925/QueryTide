# AI accuracy tests

Two sets of 100 questions. The **tuned** set in [questions.mjs](questions.mjs) guided the schemas and skills. The **held-out** set in [unseen.mjs](unseen.mjs) did not, so its score is the one to quote.

## Tuned questions

100 reviewed questions, 25 for each dataset. 84 have an accepted SQL answer. The other 16 cannot be answered from the data, so the AI should decline or ask. The AI never receives these questions or answers in its instructions.

```sh
python build_browser.py && python commerce.py   # commerce.py needs duckdb-extension-tpch, see relational.yml
node accuracy/run.mjs check                     # accepted answers against the query checks and the receipt, no AI and no cost
TOK_API_KEY=... node accuracy/run.mjs ai 3 100  # each question three times, spends provider credit
OPENROUTER_API_KEY=... node accuracy/run.mjs ai 1 20 free   # the same with the free models of OpenRouter, from its free daily requests
```

DeepSeek is asked unless you add `free`. Both think at High, as on the site. DeepSeek gets each question twice at the same time. Add `single` to send it once and compare. Scores from before the model choice are DeepSeek with thinking off.

The same run is available on GitHub under **Actions → AI accuracy** once the repository has a `TOK_API_KEY` secret. Choose the tuned or the held-out questions there. Start with 20 questions.

The report separates wrong answers from declined questions and errors. A result is correct when its rows match the accepted answer. Column names, column order and extra columns are ignored. Decimals may differ by 0.01 percent, or by 0.00005 for small fractions. A right value rounded to at least two decimals, or a share given in percent, also counts.

A query that runs longer than 30 seconds is stopped and counted as an error.

## Held-out questions

25 for each dataset: 10 with an answer in the data and 15 without one. The right reply to those 15 is to decline or ask.

```sh
node accuracy/run.mjs check unseen                   # no AI and no cost
TOK_API_KEY=... node accuracy/run.mjs ai 1 20 unseen   # measure the cost on 20 first
TOK_API_KEY=... node accuracy/run.mjs ai 1 100 unseen  # the full exam
```

The check, which also runs before every held-out AI run, confirms that:

- Each expected answer comes out the same from the SQL and from a second calculation in JavaScript over raw rows. The second one uses no SQL filter, join or total. One author wrote both, so a question misread twice would pass.
- Each question without an answer names something that no modeled table or column holds, or a year that is not covered.
- No question nearly repeats a tuned question or another held-out one.
- What the site sends to the AI for each question holds no other held-out question, accepted SQL or long numeric answer.

The report counts correct, wrong, declined and error, and the wrong answers shown without a warning. An answer has a warning when the Worker returns `warning` on one of its queries, which the page shows as **Check this answer**. The run fails when a wrong answer has no warning, or when more than 5 percent of the right ones have one. No unflagged wrong answer in 100 questions is a result for this sample, not proof of a rate.

**Keep it held out.** The check fails when a held-out question repeats a reviewed answer, and the run asks for new answers, so code cannot answer in place of the AI. Do not change a prompt, schema or skill because of a result here. If a held-out question has to guide a change, move it to the tuned set and write a new one in its place.

## Broken and right queries

[pairs.mjs](pairs.mjs) holds 40 questions, each with a right query and one broken on purpose, 8 for each of five mistakes. `node accuracy/run.mjs pairs` runs them through the site's query checks and uses no AI. A broken query looks trusted when the page would show it without **Check this answer**. The run fails when one does, when no warning names the mistake that was made, when a right query is refused, or when more than 5 percent of the right ones get a warning.

| Date | Mistake | Broken ones whose warning names the mistake | Broken ones that look trusted | Right ones with a warning | Right ones refused |
|---|---|---:|---:|---:|---:|
| 2026-12-29 | Something named is missing | 8 of 8 | 0 of 8 | 0 of 8 | 0 of 8 |
| 2026-12-29 | A filter nobody asked for | 8 of 8 | 0 of 8 | 0 of 8 | 0 of 8 |
| 2026-12-29 | Another date column | 8 of 8 | 0 of 8 | 0 of 8 | 0 of 8 |
| 2026-12-29 | Part of the period left out | 8 of 8 | 0 of 8 | 0 of 8 | 0 of 8 |
| 2026-12-29 | Averages or distinct counts combined again | 8 of 8 | 0 of 8 | 0 of 8 | 0 of 8 |
| 2026-12-29 | **All** | **40 of 40** | **0 of 40** | **0 of 40** | **0 of 40** |

The checks were written with these pairs in view, so new questions are the better test. Before the receipt, at commit `77fe42d`, a query looked trusted when the page marked it **Reviewed formula**:

| Date | Mistake | Broken ones that ran | Broken ones that look trusted | Right ones refused |
|---|---|---:|---:|---:|
| 2026-12-28 | Something named is missing | 8 of 8 | 8 of 8 | 0 of 8 |
| 2026-12-28 | A filter nobody asked for | 8 of 8 | 8 of 8 | 0 of 8 |
| 2026-12-28 | Another date column | 8 of 8 | 8 of 8 | 0 of 8 |
| 2026-12-28 | Part of the period left out | 8 of 8 | 8 of 8 | 0 of 8 |
| 2026-12-28 | Averages or distinct counts combined again | 8 of 8 | 0 of 8 | 0 of 8 |
| 2026-12-28 | **All** | **40 of 40** | **32 of 40** | **0 of 40** |

## Results

Tuned questions:

| Date | Questions | Correct | Wrong | Errors | Note |
|---|---:|---:|---:|---:|---|
| 2026-12-28 | 100 | 89 | 8 | 3 | First full run. The test itself caused some of the failures: it bound years as decimals, which the site does not, and one slow query held up two others. |
| 2026-12-28 | 100 | 97 | 2 | 1 | After the test faults and three guidance gaps were fixed. The guidance was written after reading the first run, so new questions may score lower. |

Held-out questions, asked once each. The site was at commit `77fe42d`, with the model `deepseek-v4.1-flash-1214`:

| Date | Part | Questions | Correct | Wrong | Wrong without a warning | Declined | Errors |
|---|---|---:|---:|---:|---:|---:|---:|
| 2026-12-28 | With an answer in the data | 40 | 35 | 4 | 4 | 1 | 0 |
| 2026-12-28 | Without one | 60 | 58 | 2 | 2 | 0 | 0 |
| 2026-12-28 | **All** | **100** | **93** | **6** | **6** | **1** | **0** |

Read the two parts separately. A site that declined every question would score 60. The run made 99 AI calls and used 232,652 tokens in and 48,752 out. The answers vary between runs: one question was right in a run of 20 and wrong in this one. The declined question asks when aircraft were built, and the site's year check took that for a year of flights.
