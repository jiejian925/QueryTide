// Free checks of the held-out questions and the query pairs. Each returns a list of faults, empty when all is well.
import assert from "node:assert/strict";
import { questions } from "./questions.mjs";
import { correct } from "./score.mjs";
import { raw } from "./unseen.mjs";
import { kinds } from "./pairs.mjs";
import { statement } from "../web/analysis.mjs";
import { inspect } from "../web/guard.mjs";
import { receipts } from "../web/receipt.mjs";
import { wordings } from "../web/reviewed.mjs";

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

/** The mix of the exam, and no question that repeats or nearly repeats a tuned, reviewed or other held-out one. */
export function composition(unseen, models) {
  const faults = [], count = (f) => unseen.filter(f).length;
  if (unseen.length !== 100) faults.push("expected 100 questions, found " + unseen.length);
  for (const dataset of Object.keys(models)) if (count((q) => q.dataset === dataset) !== 25) faults.push(dataset + " needs 25 questions");
  if (count((q) => !q.accepted) < 60) faults.push("at least 60 questions must have no answer in the data");
  unseen.forEach((q, i) => {
    const twin = [...questions, ...unseen.slice(0, i)].find((o) => o.dataset === q.dataset && overlap(o.question, q.question) > 0.7);
    if (twin) faults.push(q.id + " repeats " + twin.id);
    // A reviewed answer is known to the site, so its question can no longer test the AI.
    const known = (models[q.dataset]?.reviewed || []).flatMap(wordings).find((text) => overlap(text, q.question) > 0.7);
    if (known) faults.push(q.id + " repeats the reviewed answer to “" + known + "”");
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

/** At most 5 percent of right answers may ask the reader to check them. */
const alarms = 0.05;
export function tooMany(flagged, of) {
  return flagged.length > alarms * of ? [flagged.length + " of " + of + " right answers ask to be checked: " + flagged.join(", ")] : [];
}

/** Read a query as the site does, with the columns and measures that it returns. Throws when the site refuses the query. */
export function readBySite(q, sql, models) {
  const checked = inspect(models[q.dataset], sql);
  // The accepted answers leave their totals unnamed, and the site takes only names that are one word.
  const named = (list) => list.map((k) => k.replaceAll(" ", "_"));
  statement(models[q.dataset], { sql, fields: named(checked.fields), measures: named(checked.measures) });
  return checked;
}
/** What the site would warn about when the AI answers a question with this query. */
export function warningsOf(q, sql, checked, models, names) {
  return receipts(models[q.dataset], names[q.dataset] || [], q.question, null, [{ sql, parameters: [], ...checked }])[0].warnings;
}

/** Run both queries of every pair through the site's checks. "Trusted" is an answer shown without "Check this answer". */
export function comparePairs(pairs, models, names, database) {
  const outcome = (p, sql) => {
    let checked;
    try {
      checked = readBySite(p, sql, models);
    } catch (e) {
      return { state: "refused", warnings: [e.message], found: [] };
    }
    try {
      const found = warningsOf(p, sql, checked, models, names);
      return { state: found.length ? "flagged" : "trusted", warnings: found.map((w) => w.text), found };
    } catch (e) {
      return { state: "unread", warnings: [e.message], found: [] };
    }
  };
  const rows = (p, sql) => database(p.dataset).prepare(sql).all().map(Object.values);
  const runs = pairs.map((p) => {
    const right = outcome(p, p.right), broken = outcome(p, p.broken);
    return { id: p.id, kind: p.kind, dataset: p.dataset, question: p.question, right: right.state, broken: broken.state, named: broken.found.some((w) => w.kind === p.seenAs && w.text.includes(p.named)), rightWarnings: right.warnings, brokenWarnings: broken.warnings };
  });
  const faults = faultsOf(pairs, (p) => {
    const right = rows(p, p.right);
    if (!right.length) throw Error("the right query returns nothing");
    if (correct(rows(p, p.broken), right)) throw Error("the broken query returns the right result");
  });
  for (const r of runs) {
    if (r.broken === "trusted") faults.push(r.id + " is broken and shown without a warning");
    else if (!r.named) faults.push(r.id + " is broken and " + r.broken + ", but nothing names its mistake: " + r.brokenWarnings.join(" "));
    if (r.right === "unread") faults.push(r.id + " is right and its receipt failed: " + r.rightWarnings[0]);
    if (r.right === "refused") faults.push(r.id + " is right and refused");
  }
  faults.push(...tooMany(runs.filter((r) => r.right === "flagged").map((r) => r.id), runs.length));
  const line = (name, list) => {
    const n = (side, state) => list.filter((r) => r[side] === state).length + " of " + list.length;
    return "| " + [name, list.filter((r) => r.named).length + " of " + list.length, n("broken", "trusted"), n("right", "flagged"), n("right", "refused")].join(" | ") + " |";
  };
  const report = [
    "# Broken and right queries", "",
    "| Mistake | Broken ones whose warning names the mistake | Broken ones that look trusted | Right ones with a warning | Right ones refused |", "|---|---:|---:|---:|---:|",
    ...Object.entries(kinds).map(([kind, name]) => line(name, runs.filter((r) => r.kind === kind))),
    line("All", runs),
  ].join("\n");
  return { faults, runs, report };
}
