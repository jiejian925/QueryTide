// The scorer must accept right answers in any common form and reject wrong ones.
import assert from "node:assert/strict";
import { correct } from "./score.mjs";
import { questions } from "./questions.mjs";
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
