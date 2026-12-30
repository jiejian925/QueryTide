/*
 * node accuracy/run.mjs check              Run every accepted answer through the query checks. No AI, no cost.
 * node accuracy/run.mjs ai [repeats] [limit]   Ask the real AI. Needs TOK_API_KEY and spends provider credit.
 * Add "free" to ask the free models of OpenRouter instead, which needs OPENROUTER_API_KEY and uses the free daily requests. "deepseek" is the default.
 * Add "unseen" to either for the held-out questions of unseen.mjs. "tuned", the default, names the others.
 * Add "single" to send each DeepSeek question once instead of twice, for a comparison. That run is saved as report-single.md and runs-single.json.
 * node accuracy/run.mjs pairs              Run the broken and right queries of pairs.mjs. No AI, no cost.
 * Build the databases first with build_browser.py and commerce.py.
 */
import { DatabaseSync } from "node:sqlite";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { questions as tuned } from "./questions.mjs";
import { unseen } from "./unseen.mjs";
import { pairs } from "./pairs.mjs";
import { agreement, comparePairs, composition, readBySite, separation, tooMany, warningsOf } from "./verify.mjs";
import { correct } from "./score.mjs";
import { summary } from "./report.mjs";
import { statement } from "../web/analysis.mjs";

const words = process.argv.slice(2), isSet = (w) => w === "tuned" || w === "unseen";
const sets = words.filter(isSet), heldOut = sets[0] === "unseen";
const keys = { deepseek: "TOK_API_KEY", free: "OPENROUTER_API_KEY" };
const single = words.includes("single");
const isModel = (w) => Object.hasOwn(keys, w), chosen = words.filter(isModel), model = chosen[0] || "deepseek";
const [mode = "check", repeats = "1", limit = "100", ...extra] = words.filter((w) => !isSet(w) && !isModel(w) && w !== "single");
// A typing mistake must never start a paid run, or a paid run of the other questions.
if (!["check", "pairs", "ai"].includes(mode) || extra.length || sets.length > 1 || chosen.length > 1 || ![repeats, limit].every((n) => /^[1-9]\d*$/.test(n)))
  throw Error("Use check, pairs or ai [repeats] [limit], then tuned or unseen, then deepseek or free, then single");
const questions = heldOut ? unseen : tuned;
const models = JSON.parse(readFileSync("hosted/_models.json")).models;
const names = JSON.parse(readFileSync("hosted/_names.json"));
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
const save = (name, content) => {
  mkdirSync(".querytide/accuracy", { recursive: true });
  writeFileSync(".querytide/accuracy/" + name, content + "\n");
};
const stop = (faults) => {
  for (const f of faults) console.error(f);
  if (faults.length) process.exit(1);
};
const answers = (q) => q.accepted.map((sql) => database(q.dataset).prepare(sql).all().map(Object.values));

if (mode === "pairs") {
  const usable = pairs.filter(available), { faults, runs, report } = comparePairs(usable, models, names, database);
  save("pairs.md", report);
  save("pairs.json", JSON.stringify(runs, null, 1));
  console.log(report);
  if (usable.length < pairs.length) console.log("\n" + (pairs.length - usable.length) + " pairs skipped: the Commerce database is not built");
  stop(faults);
  process.exit(0);
}
if (mode === "check" && !heldOut) {
  let failed = 0;
  const flagged = new Set(), asked = questions.filter((q) => q.accepted && available(q));
  for (const q of asked)
    for (const sql of q.accepted)
      try {
        for (const w of warningsOf(q, sql, readBySite(q, sql, models), models, names)) {
          flagged.add(q.id);
          console.error(q.id, "asks to be checked:", w.text);
        }
        const rows = database(q.dataset).prepare(sql).all().map(Object.values);
        if (!rows.length || !correct(rows, rows, q)) throw Error("empty answer or scorer mismatch");
      } catch (e) {
        failed++;
        console.error(q.id, e.message);
      }
  console.log(questions.length + " questions, " + failed + " accepted answers refused, " + flagged.size + " of " + asked.length + " ask to be checked");
  stop(tooMany([...flagged], asked.length));
  process.exit(failed ? 1 : 0);
}

if (mode === "ai" && !process.env[keys[model]]) throw Error("Set " + keys[model]);
const { default: worker } = await import("../dist/server/index.js");
const origin = "https://accuracy.invalid", admin = "accuracy@example.test";
/** One question through the real Worker, as the site asks it. */
function plan(q) {
  const env = {
    ADMIN_EMAIL: admin,
    // Only the key of the model under test is here, so no question can reach the other one.
    [keys[model]]: process.env[keys[model]] || "none",
    BUCKET: { get: async () => null },
    DB: { prepare: (sql) => ({ bind: (...args) => ({ all: async () => ({ results: await query("commerce", sql, args) }) }) }) },
  };
  return worker.fetch(
    new Request(origin + "/plan", {
      method: "POST",
      headers: { Origin: origin, "X-QueryTide": "studio", "oai-authenticated-user-id": "accuracy", "oai-authenticated-user-email": admin },
      // Fresh, so that the AI answers. A reviewed answer would only prove that code can look it up.
      body: JSON.stringify({ dataset: q.dataset, question: q.question, fresh: true, twice: !single, model }),
    }),
    env,
  );
}
// The Worker reports the tokens of its last call only. A retry and a failed answer can cost credit too.
// Each call is listed before it is sent, so one that times out still counts. Its entry then has no tokens.
const calls = [], provider = globalThis.fetch;
globalThis.fetch = async (...args) => {
  // Reading the free requests that are left is no call to the model.
  if (!args[1]?.body) return provider(...args);
  const call = {};
  calls.push(call);
  const response = await provider(...args);
  Object.assign(call, (await response.clone().json().catch(() => null))?.usage);
  return response;
};
async function ask(q) {
  const start = performance.now();
  const response = await plan(q);
  const body = await response.json(), seconds = (performance.now() - start) / 1000;
  const out = { id: q.id, dataset: q.dataset, answerable: !!q.accepted, seconds };
  if (!response.ok) return { ...out, outcome: "error", detail: body.detail };
  if (body.decision.action === "clarify") return { ...out, outcome: q.accepted ? "declined" : "correct", detail: body.decision.message };
  const queries = body.decision.queries;
  out.sql = queries.map((x) => x.sql);
  out.parameters = queries.map((x) => x.parameters);
  // An answer is silent when the Worker put a warning on none of its queries.
  out.silent = !queries.some((x) => x.warning);
  out.warnings = [...new Set(queries.flatMap((x) => x.warning || []))];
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
if (heldOut) {
  const answerable = questions.filter((q) => q.accepted && available(q));
  const built = (name) => (available({ dataset: name }) ? database(name) : null);
  stop([...composition(questions, models), ...agreement(answerable, models, database), ...(await separation(questions, pairs, plan, built))]);
  const unchecked = questions.filter((q) => q.accepted).length - answerable.length;
  console.log(questions.length + " held-out questions. Two calculations agree on " + answerable.length + " answers. " +
    questions.filter((q) => !q.accepted).length + " have no answer in the data. None is in the AI context.");
  if (unchecked) console.log(unchecked + " answers not checked: the Commerce database is not built");
}
if (mode === "check") process.exit(0);

// Take the same number from each dataset when only some questions run.
const each = Math.ceil(Number(limit) / 4);
const jobs = questions
  .filter((q) => available(q) && Number(q.id.match(/\d+$/)[0]) <= each)
  .flatMap((q) => Array.from({ length: Number(repeats) }, () => q));
const runs = [];
await Promise.all(
  Array.from({ length: 3 }, async () => {
    for (let q; (q = jobs.shift()); ) {
      const r = await ask(q).catch((e) => ({ id: q.id, dataset: q.dataset, answerable: !!q.accepted, outcome: "error", detail: e.message }));
      runs.push(r);
      console.log(r.id, r.outcome, r.seconds?.toFixed(1) ?? "", r.detail || "");
    }
  }),
);
const report = summary(runs, calls, "Live AI accuracy, " + { deepseek: "DeepSeek", free: "OpenRouter" }[model] + " at High thinking" + (single ? ", sent once" : "") + (heldOut ? ", held-out questions" : ""));
save(single ? "report-single.md" : "report.md", report);
save(single ? "runs-single.json" : "runs.json", JSON.stringify(runs, null, 1));
console.log("\n" + report);
const answered = runs.filter((r) => r.outcome === "correct" && r.sql);
// The two limits of the site: no wrong answer without a warning, and few right answers with one.
stop([
  ...runs.filter((r) => r.outcome === "wrong" && r.silent).map((r) => r.id + " is wrong and shown without a warning"),
  ...tooMany(answered.filter((r) => r.warnings.length).map((r) => r.id), answered.length),
]);
