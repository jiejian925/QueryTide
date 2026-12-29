// The scorer must accept right answers in any common form and reject wrong ones.
import assert from "node:assert/strict";
import { correct } from "./score.mjs";
import { questions } from "./questions.mjs";
import { summary } from "./report.mjs";
import { readFileSync } from "node:fs";
import { readBySite, warningsOf } from "./verify.mjs";
const like = (id) => questions.find((q) => q.id === id);
const cases = [
  [true, [["AIR", 0.634]], [["AIR", 0.634086193407939]]],
  [true, [["AIR", 63.4]], [["AIR", 0.634086193407939]]],
  [false, [["AIR", 0.644]], [["AIR", 0.634086193407939]]],
  [false, [["AIR", 60]], [["AIR", 0.634086193407939]]],
  [true, [[1, 6.13]], [[1, 6.12997]]],
  [false, [[1, 6.14]], [[1, 6.12997]]],
  [false, [[100]], [[1]]],
  [false, [[1200]], [[1201]]],
  [true, [["DRY", 0.24], ["WET", 0.35]], [[0, 0.24], [1, 0.35]], like("flights-07")],
  [false, [["wet", 0.24], ["dry", 0.35]], [[0, 0.24], [1, 0.35]], like("flights-07")],
  [true, [["SP", "2018-Q1", 0.1], ["RJ", "2018-Q2", 0.2]], [["SP", 1, 0.1], ["RJ", 2, 0.2]], like("delivery-13")],
  [false, [["RJ", 1, 0.1], ["SP", 1, 0.2]], [["SP", 1, 0.1], ["RJ", 1, 0.2]], like("delivery-13")],
  ...["2018-06", "2018-06-01", 6, "06", "June"].map((m) => [true, [[m, 0.1]], [["2018-06", 0.1]], like("delivery-02")]),
  [true, [[10, -0.17]], [[10, -0.16706]]],
  [true, [["AMERICA", 20], ["ASIA", 19.7]], [["AMERICA", 0.20004], ["ASIA", 0.19695]]],
  [false, [["AMERICA", 20.2]], [["AMERICA", 0.20004]]],
  [false, [[0.01]], [[0.0086]]],
  [true, [[3, 5]], [["1994-03", 5]], like("commerce-11")],
  [false, [["1995-03", 5]], [["1994-03", 5]], like("commerce-11")],
  [false, [["2018-07", 0.1]], [["2018-06", 0.1]], like("delivery-02")],
];
for (const [want, rows, answer, options] of cases) assert.equal(correct(rows, answer, options), want, JSON.stringify([rows, answer]));
console.log(cases.length + " scoring checks passed");

// The approved exam asks for correct, wrong, declined and error, and for the wrong answers shown without a warning.
// Tokens cover every call, because a retried question is paid for twice. A call without a count must show, or the cost reads too low.
const call = { prompt_tokens: 1000, completion_tokens: 50 };
const run = (dataset, answerable, outcome, silent) => ({ id: dataset, dataset, answerable, outcome, silent, seconds: 2 });
const report = summary([
  run("commerce", true, "wrong", true),
  run("commerce", true, "wrong", false),
  run("delivery", false, "wrong", true),
  run("flights", true, "declined"),
  run("racing", false, "correct"),
  run("racing", true, "error"),
  { ...run("flights", true, "correct"), sql: ["select 1"], warnings: [] },
  { ...run("flights", true, "correct"), sql: ["select 1"], warnings: ["The query uses the order date."] },
], [call, call, call, {}], "Test");
for (const line of [
  "| Wrong and shown without a warning | 2 of 8 |",
  // A warning on many right answers would teach people to ignore it.
  "| Right answers that ask to be checked | 1 of 2 |",
  "| AI calls | 4 |",
  "| AI calls with no token count, so not in the next line | 1 |",
  "| Tokens in and out | 3000 / 150 |",
  "| commerce | 0 | 2 | 1 | 0 | 0 |",
  "| With an answer in the data | 2 | 2 | 1 | 1 | 1 |",
  "| Without one | 1 | 1 | 1 | 0 | 0 |",
]) assert(report.split("\n").includes(line), line + "\n" + report);
console.log("Report checks passed");

// The approved receipt flags a date other than the metric's own. An accepted answer names no measure, so its formula must be recognized.
const models = JSON.parse(readFileSync("hosted/_models.json")).models, names = JSON.parse(readFileSync("hosted/_names.json"));
const late = { dataset: "commerce", question: "What was the late rate by ship mode in 1997?" };
const lateBy = (from, day) => `select l_shipmode,avg(l_receiptdate>l_commitdate) from ${from} where ${day}>='1997-01-01' and ${day}<'1998-01-01' group by 1`;
const kinds = (sql) => warningsOf(late, sql, readBySite(late, sql, models), models, names).map((w) => w.kind);
assert.deepEqual(kinds(lateBy("lineitem", "l_receiptdate")), []);
assert.deepEqual(kinds(lateBy("lineitem join orders on o_orderkey=l_orderkey", "o_orderdate")), ["date"]);
console.log("Dates of accepted answers passed");
