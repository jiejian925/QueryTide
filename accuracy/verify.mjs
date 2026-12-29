// Free checks of the held-out questions and the query pairs. Each returns a list of faults, empty when all is well.
import assert from "node:assert/strict";
import { questions } from "./questions.mjs";
import { correct } from "./score.mjs";
import { raw } from "./unseen.mjs";
import { kinds } from "./pairs.mjs";
import { statement } from "../web/analysis.mjs";
import { inspect } from "../web/guard.mjs";

const plain = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const wordsOf = (text) => new Set(plain(text).split(" "));
const overlap = (a, b) => {
  const x = wordsOf(a), y = wordsOf(b), both = [...x].filter((w) => y.has(w)).length;
  return both / (x.size + y.size - both);
};
const faultsOf = (list, check) =>
  list.flatMap((q) => {
    try {
      check(q);
      return [];
    } catch (e) {
      return [q.id + " " + e.message.split("\n")[0]];
    }
  });

/** The mix of the exam, and no question that repeats or nearly repeats a tuned one or another held-out one. */
export function composition(unseen, models) {
  const faults = [], count = (f) => unseen.filter(f).length;
  if (unseen.length !== 100) faults.push("expected 100 questions, found " + unseen.length);
  for (const dataset of Object.keys(models)) if (count((q) => q.dataset === dataset) !== 25) faults.push(dataset + " needs 25 questions");
  if (count((q) => !q.accepted) < 60) faults.push("at least 60 questions must have no answer in the data");
  unseen.forEach((q, i) => {
    const twin = [...questions, ...unseen.slice(0, i)].find((o) => o.dataset === q.dataset && overlap(o.question, q.question) > 0.7);
    if (twin) faults.push(q.id + " repeats " + twin.id);
  });
  return [
    ...faults,
    ...faultsOf(unseen.filter((q) => !q.accepted), (q) => {
      const { tables, coverage } = models[q.dataset];
      const names = Object.entries(tables).flatMap(([table, columns]) => [table, ...columns]);
      const found = q.lacks && names.find((name) => q.lacks.test(name.toLowerCase()));
      if (found) throw Error("may have an answer in " + found);
      if (!q.lacks && !(q.outside < Number(coverage[0].slice(0, 4)) || q.outside > Number(coverage[1].slice(0, 4)))) throw Error("asks for a year that is covered");
    }),
  ];
}

/** Both calculations agree to nine digits. The scorer's wider tolerance is only for an AI answer that may be rounded. */
const equal = (a, b) => a === b || (typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b)));
const same = (a, b) => a.length === b.length && a.every((v, i) => equal(v, b[i]));

/** The accepted SQL passes the site's own query checks and returns what the calculation from raw rows returns. */
export function agreement(answerable, models, database) {
  const tables = {};
  return faultsOf(answerable, (q) => {
    const sql = q.accepted[0], model = models[q.dataset], db = database(q.dataset);
    statement(model, { sql, fields: ["x"], measures: [] });
    inspect(model, sql);
    const answer = db.prepare(sql).all().map(Object.values), calculated = q.calculate((tables[q.dataset] ??= raw(db))), left = [...calculated];
    const agrees = answer.length > 0 && answer.length === left.length && answer.every((row, i) => {
      const at = q.ordered ? (same(row, left[i]) ? i : -1) : left.findIndex((other) => other && same(row, other));
      if (at >= 0) left[at] = null;
      return at >= 0;
    });
    if (!agrees) throw Error("the two calculations differ: " + JSON.stringify(answer).slice(0, 200) + " and " + JSON.stringify(calculated).slice(0, 200));
    if (!correct(answer, answer, q)) throw Error("the scorer refuses the accepted answer");
  });
}

/**
 * Send every question through the real Worker with a recorder in place of the AI provider.
 * What would reach the AI holds the asked question, and no other held-out question, accepted SQL or answer.
 */
export async function separation(unseen, pairs, plan, database) {
  const provider = globalThis.fetch, faults = [], secrets = [];
  for (const q of unseen) {
    secrets.push([q.id, plain(q.question)]);
    if (q.accepted) secrets.push([q.id, plain(q.accepted[0])]);
  }
  for (const p of pairs) secrets.push([p.id, plain(p.question)], [p.id, plain(p.right)], [p.id, plain(p.broken)]);
  for (const q of unseen.filter((q) => q.accepted && database(q.dataset)))
    // Short numbers such as 29 or 2013 occur in any text and prove nothing.
    for (const value of database(q.dataset).prepare(q.accepted[0]).all().flatMap(Object.values)) if (typeof value === "number" && String(value).length >= 7) secrets.push([q.id, plain(String(value))]);
  const reached = new Set();
  let sent;
  globalThis.fetch = async (url, { body }) => {
    sent = JSON.parse(body).messages;
    return Response.json({ choices: [{ message: { content: '{"action":"clarify","message":"recorded"}' } }] });
  };
  try {
    for (const q of unseen) {
      sent = null;
      await plan(q);
      // The Worker itself turns some questions away, which is part of what the exam scores.
      if (sent) {
        reached.add(q.dataset);
        const [guidance, asked] = sent.map((m) => m.content);
        if (JSON.stringify(JSON.parse(asked)) !== JSON.stringify({ question: q.question })) faults.push(q.id + " is sent with something besides the question");
        const context = " " + plain(guidance.replaceAll("\\n", " ")) + " ";
        for (const [id, secret] of secrets) if (context.includes(" " + secret + " ")) faults.push(id + " is in the " + q.dataset + " AI context");
      }
    }
  } finally {
    globalThis.fetch = provider;
  }
  for (const { dataset } of unseen) if (!reached.has(dataset)) faults.push(dataset + " sent nothing to the AI, so its context is unchecked");
  return [...new Set(faults)];
}

/** Run both queries of every pair through today's checks. "Trusted" is what the page marks as a reviewed formula. */
export function comparePairs(pairs, models, database) {
  const outcome = (p, sql) => {
    try {
      statement(models[p.dataset], { sql, fields: [], measures: [p.measure] });
      return inspect(models[p.dataset], sql, [p.measure]).reviewed[p.measure] ? "trusted" : "ran";
    } catch (e) {
      return "refused";
    }
  };
  const rows = (p, sql) => database(p.dataset).prepare(sql).all().map(Object.values);
  const runs = pairs.map((p) => ({ id: p.id, kind: p.kind, dataset: p.dataset, question: p.question, right: outcome(p, p.right), broken: outcome(p, p.broken) }));
  const faults = faultsOf(pairs, (p) => {
    const right = rows(p, p.right);
    if (!right.length) throw Error("the right query returns nothing");
    if (correct(rows(p, p.broken), right)) throw Error("the broken query returns the right result");
  });
  const line = (name, list) => {
    const n = (side, ...states) => list.filter((r) => states.includes(r[side])).length + " of " + list.length;
    return "| " + [name, n("broken", "ran", "trusted"), n("broken", "trusted"), n("right", "refused")].join(" | ") + " |";
  };
  const report = [
    "# Broken and right queries", "",
    "| Mistake | Broken ones that ran | Broken ones that look trusted | Right ones refused |", "|---|---:|---:|---:|",
    ...Object.entries(kinds).map(([kind, name]) => line(name, runs.filter((r) => r.kind === kind))),
    line("All", runs),
  ].join("\n");
  return { faults, runs, report };
}
