/*
 * node accuracy/run.mjs check              Run every accepted answer through the query checks. No AI, no cost.
 * node accuracy/run.mjs ai [repeats] [limit]   Ask the real AI. Needs TOK_API_KEY and spends provider credit.
 * Build the databases first with build_browser.py and commerce.py.
 */
import { DatabaseSync } from "node:sqlite";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { questions } from "./questions.mjs";
import { correct } from "./score.mjs";
import { statement } from "../web/analysis.mjs";
import { inspect } from "../web/guard.mjs";

const [mode = "check", repeats = "1", limit = "100"] = process.argv.slice(2);
const models = JSON.parse(readFileSync("hosted/_models.json")).models;
const open = {};
const file = (name) => (name === "commerce" ? ".querytide/commerce/commerce.sqlite" : ".querytide/replicas/" + name + ".sqlite");
const database = (name) => (open[name] ??= new DatabaseSync(file(name), { readOnly: true }));
const reader = `const { file, sql, args, whole } = JSON.parse(process.argv[1]);
const { DatabaseSync } = require("node:sqlite");
const bound = args.map((x) => (whole && x === (x | 0) ? BigInt(x) : x));
process.stdout.write(JSON.stringify(new DatabaseSync(file, { readOnly: true }).prepare(sql).all(...bound)));`;
/**
 * Run AI SQL in its own process, stopped after 30 seconds as on the hosted database, so a slow query cannot delay other questions.
 * The browser engine binds whole numbers as integers. Node binds every number as a decimal, which never equals text such as '2019'.
 */
const query = (name, sql, args) =>
  new Promise((done, bad) =>
    execFile(process.execPath, ["--no-warnings", "-e", reader, JSON.stringify({ file: file(name), sql, args, whole: name !== "commerce" })],
      { env: {}, timeout: 30000, killSignal: "SIGKILL", maxBuffer: 1e8 },
      (e, out, err) => (e ? bad(Error(e.killed ? "Query timed out after 30 seconds" : err.match(/Error: (.*)/)?.[1] || "Query failed")) : done(JSON.parse(out)))),
  );
const available = (q) => q.dataset !== "commerce" || existsSync(".querytide/commerce/commerce.sqlite");
const answers = (q) => q.accepted.map((sql) => database(q.dataset).prepare(sql).all().map(Object.values));

if (mode === "check") {
  let failed = 0;
  for (const q of questions.filter((q) => q.accepted && available(q)))
    for (const sql of q.accepted)
      try {
        statement(models[q.dataset], { sql, fields: ["x"], measures: [] });
        inspect(models[q.dataset], sql);
        const rows = database(q.dataset).prepare(sql).all().map(Object.values);
        if (!rows.length || !correct(rows, rows, q)) throw Error("empty answer or scorer mismatch");
      } catch (e) {
        failed++;
        console.error(q.id, e.message);
      }
  console.log(questions.length + " questions, " + failed + " accepted answers refused");
  process.exit(failed ? 1 : 0);
}

if (!process.env.TOK_API_KEY) throw Error("Set TOK_API_KEY");
const { default: worker } = await import("../dist/server/index.js");
const origin = "https://accuracy.invalid", admin = "accuracy@example.test";
async function ask(q) {
  const env = {
    ADMIN_EMAIL: admin,
    TOK_API_KEY: process.env.TOK_API_KEY,
    BUCKET: { get: async () => null },
    DB: { prepare: (sql) => ({ bind: (...args) => ({ all: async () => ({ results: await query("commerce", sql, args) }) }) }) },
  };
  const start = performance.now();
  const response = await worker.fetch(
    new Request(origin + "/plan", {
      method: "POST",
      headers: { Origin: origin, "X-QueryTide": "studio", "oai-authenticated-user-id": "accuracy", "oai-authenticated-user-email": admin },
      body: JSON.stringify({ dataset: q.dataset, question: q.question }),
    }),
    env,
  );
  const body = await response.json(), seconds = (performance.now() - start) / 1000;
  const out = { id: q.id, seconds, usage: body.usage };
  if (!response.ok) return { ...out, outcome: "error", detail: body.detail };
  if (body.decision.action === "clarify") return { ...out, outcome: q.accepted ? "declined" : "correct", detail: body.decision.message };
  const queries = body.decision.queries;
  out.sql = queries.map((x) => x.sql);
  out.parameters = queries.map((x) => x.parameters);
  out.reviewed = queries.every((x) => x.measures.length && x.measures.every((m) => x.reviewed[m]));
  if (!q.accepted) return { ...out, outcome: "wrong", detail: "Answered a question the data cannot support" };
  const accepted = answers(q);
  let hit = false;
  for (const x of queries) {
    const s = statement(models[q.dataset], x);
    const rows = (await query(q.dataset, s.sql, s.args)).map(Object.values);
    hit ||= accepted.some((a) => correct(rows, a, q));
  }
  return { ...out, outcome: hit ? "correct" : "wrong" };
}
// Take the same number from each dataset when only some questions run.
const each = Math.ceil(Number(limit) / 4);
const jobs = questions
  .filter((q) => available(q) && Number(q.id.split("-")[1]) <= each)
  .flatMap((q) => Array.from({ length: Number(repeats) }, () => q));
const runs = [];
await Promise.all(
  Array.from({ length: 3 }, async () => {
    for (let q; (q = jobs.shift()); ) {
      const r = await ask(q).catch((e) => ({ id: q.id, outcome: "error", detail: e.message }));
      runs.push(r);
      console.log(r.id, r.outcome, r.seconds?.toFixed(1) ?? "", r.detail || "");
    }
  }),
);
const count = (f) => runs.filter(f).length, share = (n, of) => (of ? ((100 * n) / of).toFixed(1) + "%" : "none");
const seconds = runs.map((r) => r.seconds).filter(Boolean).sort((a, b) => a - b);
const tokens = (k) => runs.reduce((n, r) => n + (r.usage?.[k] || 0), 0);
const reviewed = runs.filter((r) => r.reviewed);
const report = [
  "# Live AI accuracy", "",
  "| Measure | Result |", "|---|---:|",
  "| Runs | " + runs.length + " |",
  "| Correct | " + share(count((r) => r.outcome === "correct"), runs.length) + " |",
  "| Wrong answer | " + share(count((r) => r.outcome === "wrong"), runs.length) + " |",
  "| Declined an answerable question | " + share(count((r) => r.outcome === "declined"), runs.length) + " |",
  "| Error | " + share(count((r) => r.outcome === "error"), runs.length) + " |",
  "| Wrong with only reviewed formulas | " + reviewed.filter((r) => r.outcome === "wrong").length + " of " + reviewed.length + " |",
  "| Median time | " + (seconds[Math.floor(seconds.length / 2)] ?? 0).toFixed(1) + " s |",
  "| 95th percentile time | " + (seconds[Math.floor(seconds.length * 0.95)] ?? 0).toFixed(1) + " s |",
  "| Tokens in and out | " + tokens("input_tokens") + " / " + tokens("output_tokens") + " |", "",
  "Local database time is included, so these times differ from the hosted site.", "",
  ...runs.filter((r) => r.outcome !== "correct").map((r) => "- " + r.id + " " + r.outcome + (r.detail ? ": " + r.detail : "")),
].join("\n");
mkdirSync(".querytide/accuracy", { recursive: true });
writeFileSync(".querytide/accuracy/report.md", report + "\n");
writeFileSync(".querytide/accuracy/runs.json", JSON.stringify(runs, null, 1));
console.log("\n" + report);
