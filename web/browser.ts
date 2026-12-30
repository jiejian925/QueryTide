import init from "sql.js";
import { parse } from "yaml";
import { createTwoFilesPatch } from "diff";
import { requestPlan } from "./plan";
import type { Step } from "./plan";
import { definitionsOf, matching } from "./view";
const check = (ok: any, msg: string) => {
  if (!ok) throw Error(msg);
};
const data: Record<string, Promise<any>> = {},
  engines: Record<string, Promise<any>> = {};
/** Load once and share it. A load that failed is forgotten, so the next try loads again. */
function once(kept: Record<string, Promise<any>>, db: string, load: () => Promise<any>) {
  if (!kept[db]) {
    const found = (kept[db] = load());
    found.catch(() => kept[db] === found && delete kept[db]);
  }
  return kept[db];
}
const file = async (path: string) => {
  const r = await fetch(path);
  check(r.ok, "Could not load " + path + ". Try again.");
  return r;
};
const context = (db: string) => once(data, db, async () => (await file("/" + db + ".json")).json());
const database = (db: string) =>
  once(engines, db, async () => {
    const [SQL, r] = await Promise.all([
      init({ locateFile: () => "/sql-wasm.wasm" }),
      file("/" + db + ".bin"),
    ]);
    const bytes = await new Response(
      r.body!.pipeThrough(new DecompressionStream("gzip")),
    ).arrayBuffer();
    const engine = new SQL.Database(new Uint8Array(bytes));
    engine.run("PRAGMA query_only=ON");
    return engine;
  });
/** Each reviewed answer adds its test to checks.json. The server and the pipeline have the same limits. */
const sizeOf = (name: string) => (name === "checks.json" ? 500000 : 65536);
const yaml = (v: string) => parse(v, { maxAliasCount: 0, schema: "core" });
function model(ctx: any, files: any) {
  const base = ctx.catalog,
    name = base.dataset;
  check(
    Object.keys(files).length === Object.keys(ctx.files).length,
    "Check the model file list",
  );
  for (const k of Object.keys(ctx.files)) {
    const t = files[k];
    check(
      typeof t === "string" &&
        t.trim() &&
        new TextEncoder().encode(t).length <= sizeOf(k),
      "Check " + k,
    );
    check(
      !/glpat-|sk-(or-v1-)?[a-z0-9]{16}|github_pat_|PRIVATE KEY/i.test(t),
      "Remove credentials before saving",
    );
  }
  const spec = yaml(files[name + ".yml"]),
    orig = yaml(ctx.files[name + ".yml"]);
  for (const k of new Set([...Object.keys(spec), ...Object.keys(orig)]))
    if (!["metrics", "skill"].includes(k))
      check(
        JSON.stringify(spec[k]) === JSON.stringify(orig[k]),
        "This database fixes " + k,
      );
  const metrics = spec.metrics,
    event = name === "delivery" ? "count_late" : "event";
  for (const [k, m] of Object.entries<any>(base.metrics))
    check(metrics[k]?.op === m.op, "Keep built-in metric " + k);
  for (const [k, m] of Object.entries<any>(metrics)) {
    check(
      /^[a-z][a-z0-9_]{0,47}$/.test(k) &&
        !["bucket", "change_pp", "constructor"].includes(k) &&
        !base.dimensions.includes(k),
      "Invalid metric " + k,
    );
    check(
      ["count", event, "ratio"].includes(m.op) &&
        typeof m.description === "string" &&
        k.endsWith("_rate") === (m.op === "ratio"),
      "Check definition for " + k,
    );
    if (m.op === "ratio")
      check(
        metrics[m.numerator]?.op === event &&
          metrics[m.denominator]?.op === "count",
        "Ratios need event and count metrics",
      );
  }
  let comparison_skill: any = { instructions: spec.skill };
  if (name === "delivery") {
    const parts = files["compare-delivery.md"].split(/^---\s*$/m);
    check(parts.length >= 3 && !parts[0].trim(), "Check skill front matter");
    const head = yaml(parts[1]);
    check(head?.description && head.name, "Missing skill metadata");
    comparison_skill = {
      ...head,
      instructions: parts.slice(2).join("---").trim(),
    };
  }
  check(
    typeof comparison_skill.instructions === "string" &&
      comparison_skill.instructions.trim(),
    "Missing skill instructions",
  );
  return {
    ...ctx,
    catalog: { ...base, metrics },
    comparison_skill:
      comparison_skill.enabled === false ? null : comparison_skill,
  };
}
/** The measure of a plan, after every field of the plan is checked against the catalog. */
function checked(c: any, p: any) {
  const { dataset: db, metrics, dimensions } = c.catalog;
  check(
    p &&
      typeof p.metric === "string" &&
      Object.hasOwn(metrics, p.metric) &&
      dimensions.includes(p.group_by),
    "Select a catalog metric and dimension",
  );
  const f = db === "delivery" ? "state" : "filter_value",
    v = p[f];
  check(
    Object.keys(p).every((k) =>
      ["metric", "group_by", "start", "end_exclusive", f].includes(k),
    ),
    "Unsupported filter",
  );
  check(
    v === null || (c.states || c.catalog.values).includes(v),
    "Unknown filter value",
  );
  const date = (x: string) =>
    /^\d{4}-\d\d-\d\d$/.test(x) &&
    Number.isFinite(Date.parse(x)) &&
    new Date(x).toISOString().slice(0, 10) === x;
  check(
    date(p.start) &&
      date(p.end_exclusive) &&
      p.start < p.end_exclusive &&
      p.start >= c.snapshot.first_day &&
      p.end_exclusive <= c.snapshot.stop_day,
    "Choose dates within the snapshot",
  );
  return { db, m: metrics[p.metric], v };
}
async function read(db: string, sql: string, parameters: any[]) {
  const stmt = (await database(db)).prepare(sql);
  const rows: any[] = [];
  try {
    stmt.bind(parameters);
    while (stmt.step()) rows.push(stmt.getAsObject());
  } finally {
    stmt.free();
  }
  return rows;
}
const daily: Record<string, Promise<any[]>> = {};
/** The counts of every day behind a plan, over the whole snapshot. Every measure of the catalog comes from them. */
export function days(c: any, p: any) {
  const { db, v } = checked(c, p);
  // Each dimension splits the same records, so any one of them gives the same daily counts.
  return (daily[db + "/" + (v || "")] ??= read(
    db,
    "SELECT day, SUM(events) AS events, SUM(total) AS total\nFROM facts WHERE dimension = ?" +
      (v ? " AND segment = ?" : "") +
      "\nGROUP BY day ORDER BY day",
    [c.catalog.dimensions[0], ...(v ? [v] : [])],
  ));
}
export async function query(c: any, p: any, a?: any) {
  const t = performance.now(),
    { db, m, v } = checked(c, p),
    ratio = m.op === "ratio";
  const cols = ratio
    ? 'SUM(events) AS "' +
      m.numerator +
      '", SUM(total) AS "' +
      m.denominator +
      '", 1.0 * SUM(events) / NULLIF(SUM(total),0)'
    : m.op === "count"
      ? "SUM(total)"
      : "SUM(events)";
  const sql =
    "SELECT bucket, " +
    cols +
    ' AS "' +
    p.metric +
    '"\nFROM facts WHERE dimension = ? AND day >= ? AND day < ?' +
    (v ? " AND segment = ?" : "") +
    "\nGROUP BY bucket ORDER BY bucket LIMIT 101";
  const parameters = [p.group_by, p.start, p.end_exclusive, ...(v ? [v] : [])];
  let rows = await read(db, sql, parameters);
  check(rows.length <= 100, "Over 100 groups. Narrow the date range.");
  if (a) {
    const { operation: op, limit, minimum, chart } = a;
    check(
      ["line", "bar", "horizontal", "diverging"].includes(chart) &&
        ["series", "highest", "lowest", "change"].includes(op),
      "Unsupported chart or operation",
    );
    check(
      !minimum || (ratio && Number.isInteger(minimum) && minimum > 0),
      "Invalid denominator threshold",
    );
    check(
      limit == null ||
        (["highest", "lowest"].includes(op) &&
          Number.isInteger(limit) &&
          limit > 0 &&
          limit <= 100),
      "Invalid ranking limit",
    );
    if (minimum) rows = rows.filter((r) => r[m.denominator] >= minimum);
    if (["highest", "lowest"].includes(op))
      rows.sort(
        (x, y) => (op === "highest" ? -1 : 1) * (x[p.metric] - y[p.metric]),
      );
    if (limit) rows = rows.slice(0, limit);
    if (op === "change") {
      check(
        ratio && ["season", "month", "purchase_month"].includes(p.group_by),
        "Change requires a rate over time",
      );
      const ix = (b: string) =>
        b.length === 4 ? +b : +b.slice(0, 4) * 12 + Number(b.slice(5, 7));
      rows = rows.slice(1).flatMap((r, i) =>
        ix(r.bucket) - ix(rows[i].bucket) === 1
          ? [
              {
                ...r,
                change_pp: +((r[p.metric] - rows[i][p.metric]) * 100).toFixed(
                  6,
                ),
              },
            ]
          : [],
      );
    }
  }
  check(rows.length, "No matching groups. Try a wider range.");
  return {
    rows,
    sql,
    parameters,
    definition: m,
    plan: p,
    analysis: a,
    action: "query",
    dataset: db,
    data_version: c.snapshot.version,
    backend: "SQLite · WebAssembly",
    ...account,
    warnings:
      ratio && rows.some((r) => r[m.denominator] < 30)
        ? ["Some groups contain fewer than 30 records."]
        : [],
    total_ms: Math.round(performance.now() - t),
    id: crypto.randomUUID(),
  };
}
async function validate(ctx: any, files: any) {
  const c = model(ctx, files),
    test = yaml(files["preview.yml"]);
  const result = await query(c, test.plan);
  check(
    test.expected_groups === result.rows.length,
    "Expected " + test.expected_groups + " groups, got " + result.rows.length,
  );
  for (const [b, n] of Object.entries<any>(test.expected_values || {})) {
    const actual = result.rows.find((r) => r.bucket === b)?.[test.plan.metric];
    check(
      typeof n === "number" &&
        Math.abs(actual - n) <= Math.max(1e-10, Math.abs(n) * 1e-8),
      "Check " + b + " · expected " + n + ", got " + actual,
    );
  }
  return result;
}
const token: Record<string, string> = {};
const account: any = {};
async function workspace(db: string, ctx: any) {
  const r = await fetch("/state/" + db, { cache: "no-store" });
  check(r.ok, "Could not read this workspace");
  let project = await r.json();
  const tag = r.headers.get("etag");
  if (!project)
    project = {
      refs: { main: "initial" },
      versions: {
        initial: {
          files: ctx.files,
          date: "Seed",
          message: "Initialize " + db,
        },
      },
      tracked: {},
    };
  return {
    project,
    save: async () => {
      const result = await fetch("/state/" + db, {
        method: "PUT",
        headers: {
          "X-QueryTide": "studio",
          "Content-Type": "application/json",
          "X-Revision": tag || "new",
        },
        body: JSON.stringify(project),
      });
      check(
        result.ok,
        result.status === 409
          ? "Workspace changed. Refresh before retrying."
          : "Could not save workspace. Check storage and connection.",
      );
    },
  };
}
/** The owner's corrected queries on the real data, beside the flagged ones, with a small test for each. */
export const compare = (db: string, review: any): Promise<any> => {
  const job = queue.then(() => batch(db, [], undefined, review));
  queue = job.catch(() => {});
  return job;
};
let runner: Worker | undefined;
let queue: Promise<any> = Promise.resolve();
/** One batch at a time. All of them share one worker, whose next message must belong to the batch that waits. */
function runBatch(db: string, plans: any[], metrics: any): Promise<any[]> {
  const job = queue.then(() => batch(db, plans, metrics));
  queue = job.catch(() => {});
  return job;
}
async function batch(db: string, plans: any[], metrics: any, review?: any): Promise<any> {
  if (typeof Worker === "undefined") {
    const records = await import("./records");
    return review ? records.compare(db, review) : records.execute(db, plans, metrics);
  }
  return new Promise<any[]>((resolve, reject) => {
    const worker = (runner ??= new Worker("/records.js"));
    const stop = () => {
      worker.terminate();
      runner = undefined;
      reject(Error(review ? "The comparison took too long. Try a simpler query." : "Query could not finish. Try a narrower date range."));
    };
    const timer = setTimeout(stop, 45000);
    worker.onerror = () => {
      clearTimeout(timer);
      stop();
    };
    worker.onmessage = ({ data }) => {
      clearTimeout(timer);
      if (data.error) reject(Error(data.error));
      else resolve(data.results);
    };
    worker.postMessage({ db, plans, metrics, review });
  });
}
let snapshot: any;
const current = async (db: string) => {
  const ctx = await context(db);
  const { project: p } = await workspace(db, ctx);
  return { ...model(ctx, p.versions[p.refs.main].files), backend: "SQLite · WebAssembly" };
};
async function catalog(db: string) {
  const [found, profile] = await Promise.all([current(db), fetch("/account").then((r) => r.json())]);
  Object.assign(account, profile);
  return (snapshot = { ...found, ...account });
}
const recent: Record<string, { at: number; found: Promise<any> }> = {};
/** The catalog of any dataset for a board, which must not replace the one of this page. Its tiles run together and share it. */
function catalogOf(db: string) {
  if (!(recent[db]?.at > Date.now() - 5000)) {
    const found = current(db);
    recent[db] = { at: Date.now(), found };
    found.catch(() => delete recent[db]);
  }
  return recent[db].found;
}
/** Statements the server has checked, in the form that the record worker runs. */
const runnable = (queries: any[]) =>
  queries.map((p) => ({
    ...p,
    generated: {
      sql: "SELECT * FROM (\n" + p.sql.trim().replace(/;$/, "") + "\n) AS answer LIMIT 501",
      args: p.parameters || [],
      fields: p.fields,
      measures: p.measures,
      n: 500,
      lineage: [],
    },
  }));
/** Run a saved tile again. The AI takes no part in it. */
async function run(board: string, tile: any) {
  const { dataset: db, source: s, title } = tile;
  const id = crypto.randomUUID();
  const c = db === "commerce" ? undefined : await catalogOf(db);
  if (s.kind === "plan") {
    check(
      Object.hasOwn(c.catalog.metrics, s.plan.metric),
      "The definition of " + s.plan.metric.replaceAll("_", " ") + " was withdrawn after this answer was saved, so it did not run.",
    );
    const now = definitionsOf(c, s.plan.metric);
    const changed = Object.entries<any>(tile.definitions)
      .map(([metric, was]) => ({ metric, was, now: now[metric] || null }))
      .filter((x) => JSON.stringify(x.was) !== JSON.stringify(x.now));
    const a = { ...(await query(c, s.plan, s.analysis)), question: title, changed };
    return { a, c, changed, definitions: now, ran: Date.now() };
  }
  let checked: any = { queries: s.queries, changed: [] };
  if (s.kind === "sql") {
    const r = await fetch("/boards/" + board + "/run/" + tile.id, { cache: "no-store" });
    checked = await r.json().catch(() => ({}));
    check(r.ok, checked.detail || "This answer could not run. Try again.");
  }
  const start = performance.now();
  const results =
    checked.results || (await runBatch(db, s.kind === "sql" ? runnable(checked.queries) : checked.queries, c.catalog.metrics));
  const a = {
    id,
    dataset: db,
    action: "query",
    mode: "query",
    model: "SQLite",
    question: s.question,
    previous: s.previous,
    results,
    total_ms: Math.round(performance.now() - start),
    data_version: c?.snapshot.version,
    plan: { question: s.question, queries: checked.queries },
    assumptions: s.assumptions,
    revision: checked.revision,
    sql: results.map((x: any) => x.sql).join(";\n\n"),
    parameters: results.map((x: any) => x.parameters),
    changed: checked.changed,
    shown: { index: s.show, metric: s.metric },
  };
  const match = c && s.kind === "sql" ? await matching(c, results[s.show], query) : undefined;
  return { a, c, match, changed: checked.changed.filter((x: any) => x.shown), ran: checked.ran && checked.results ? checked.ran : Date.now() };
}
async function ask(
  db: string,
  q: string,
  previous: any,
  live: boolean,
  custom?: any,
  fresh = false,
  model = "deepseek",
  tell?: (step: Step) => void,
): Promise<any> {
  const c = snapshot?.catalog.dataset === db ? snapshot : await catalog(db);
  let d: any = custom?.queries ? custom : { plan: custom },
    usage = custom?.usage,
    answered_by = custom?.answered_by,
    cached = custom?.cached,
    review = custom?.review;
  const take = (body: any) => {
    d = body.decision;
    review = body.review;
    if (d?.action === "query" && d.queries) {
      d.revision = body.revision;
      d.queries = runnable(d.queries);
      d.fallback = body.fallback && { ...body.fallback, queries: runnable(body.fallback.queries) };
    }
  };
  if (live && !custom) {
    check(account.live, "The AI is unavailable. Change the words of the question instead.");

    const { ok, body } = await requestPlan({ dataset: db, question: q, previous, fresh, model }, tell);
    if (body.quota)
      account.quota = { ...body.quota, blocked: body.quota.remaining === 0 };
    if (!ok) {
      // A model that just failed may be out of use, and the menu then says so.
      if (body.reason)
        await fetch("/account", { cache: "no-store" })
          .then((x) => x.json())
          .then((x) => Object.assign(account, x))
          .catch(() => {});
      throw Object.assign(Error(body.detail || "Planner unavailable"), { reply: body });
    }
    take(body);
    usage = body.usage;
    cached = body.cached;
    answered_by = body.answered_by;
  } else if (!custom) {
    const index = c.examples.findIndex(
      (v: string) => v.toLowerCase() === q.trim().toLowerCase(),
    );
    d = c.plans[index];
    if (
      q.trim().toLowerCase() === "just sp, same months." &&
      previous &&
      db === "delivery"
    )
      d = { plan: { ...previous, state: "SP" } };
    // With the AI off, a question can still have a reviewed answer.
    if (!d) {
      const r = await fetch("/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-QueryTide": "studio" },
        body: JSON.stringify({ dataset: db, question: q, only: "reviewed" }),
      }).catch(() => undefined);
      if (r?.ok) take(await r.json());
    }
  }
  if (d?.action === "query" && Array.isArray(d.queries)) {
    const start = performance.now();
    let results: any;
    if (live) tell?.({ step: custom ? "first" : "running" });
    try {
      results = await runBatch(db, d.queries, c.catalog.metrics);
    } catch (e) {
      // The corrected queries did not run. The first ones still stand, with their warning.
      if (d.fallback) {
        const { served, ...first } = d.fallback;
        return ask(db, q, previous, live, {
          ...first,
          action: "query",
          revision: d.revision,
          usage,
          cached,
          // Another free model may have written the first ones.
          answered_by: served ? { ...answered_by, served } : answered_by,
        }, false, model, tell);
      }
      // This SQL runs only in the browser, so a saved answer may never have worked.
      const broken = !/^Could not load/.test((e as Error).message);
      if (!cached && !(review && live && broken))
        throw Object.assign(e as Error, {
          reply: {
            detail: (e as Error).message,
            // Data that did not load is no fault of the model, and another one would not help.
            model: broken ? answered_by?.model : undefined,
            sent: true,
            quota: account.quota,
          },
        });
      tell?.({ step: "renew" });
      return ask(db, q, previous, live, undefined, true, model, tell);
    }
    return {
      id: crypto.randomUUID(),
      dataset: db,
      action: "query",
      mode: live ? "live" : "query",
      model: answered_by?.name || "SQLite",
      answered_by,
      review,
      usage,
      cached,
      previous,
      results,
      total_ms: Math.round(performance.now() - start),
      data_version: c.snapshot.version,
      // A follow-up names the reviewed question, because the AI does not get its SQL.
      plan: { ...(review && { question: q, review }), queries: d.queries.map(({generated,...p}:any)=>p) },
      assumptions:d.assumptions, revision:d.revision,
      sql: results.map((x) => x.sql).join(";\n\n"),
      parameters: results.map((x) => x.parameters),
    };
  }
  check(
    d?.plan,
    typeof d?.message === "string"
      ? d.message + (d.note ? " " + d.note : "")
      : "Choose an example, change the words of the question or connect a live model.",
  );
  const result = await query(c, d.plan, d.analysis);
  return {
    ...result,
    mode: live ? "live" : "query",
    model: "SQLite",
    usage,
  };
}
const patch = (base: any, files: any) =>
  Object.keys(base)
    .filter((k) => base[k] !== files[k])
    .map((k) =>
      createTwoFilesPatch("main/" + k, "branch/" + k, base[k], files[k]),
    )
    .join("\n");
export async function studio(db: string, a: any) {
  const ctx = await context(db),
    { project: p, save } = await workspace(db, ctx),
    { refs, versions } = p;
  let b = a.branch,
    head = refs[b],
    main = refs.main,
    extra: any = {},
    op = a.action;
  const valid = (s: string) =>
    check(
      /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}(\/[a-zA-Z0-9][a-zA-Z0-9_-]{0,47})?$/.test(
        s,
      ) &&
        !["production", "head", "main"].includes(s.toLowerCase()) &&
        !Object.hasOwn(Object.prototype, s),
      "Use a feature branch name",
    );
  check(Object.hasOwn(refs, b), "Unknown branch");
  if (op !== "open")
    check(
      head === a.head && main === a.main,
      "Workspace changed. Refresh before editing.",
    );
  const history = () => {
    let id = head;
    const log = [];
    while (id) {
      const v = versions[id];
      log.push([id, v.date, v.message]);
      id = v.parent;
    }
    return log;
  };
  const behind = () => !history().some((row) => row[0] === refs.main);
  const commit = (files: any, message: string) => {
    const id = crypto.randomUUID();
    versions[id] = {
      parent: head,
      files,
      message,
      date: new Date().toISOString().slice(0, 10),
    };
    refs[b] = head = id;
  };
  const live = versions[main].files,
    files = versions[head].files,
    host = "https://gitlab.com";
  const remote = p.remote,
    project = remote?.id || a.project_id;
  async function api(path = "", body?: any, optional = false) {
    check(
      Number.isSafeInteger(project) && project > 0,
      "Enter a numeric project ID.",
    );
    check(a.token || token[db], "Reconnect your GitLab token.");
    const r = await fetch(host + "/api/v4/projects/" + project + path, {
      method: body ? "POST" : "GET",
      redirect: "error",
      credentials: "omit",
      headers: {
        "PRIVATE-TOKEN": a.token || token[db],
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (optional && r.status === 404) return null;
    check(
      r.ok,
      "GitLab HTTP " + r.status + ". Check your token, permissions and branch.",
    );
    return r.json();
  }
  const enc = encodeURIComponent,
    branch = (name: string, opt = false) =>
      api("/repository/branches/" + enc(name), null, opt);
  const file = (path: string, sha: string) =>
    api("/repository/files/" + enc(path) + "?ref=" + enc(sha), null, true);
  const prefix = "querytide/" + db + "/";
  async function snapshot(sha: string) {
    const data: any = {},
      last: any = {};
    await Promise.all(
      Object.keys(ctx.files).map(async (k) => {
        const r = await file(prefix + k, sha);
        if (!r) return;
        check(r.size <= sizeOf(k), "Model file too large");
        data[k] = new TextDecoder("utf-8", { fatal: true }).decode(
          Uint8Array.from(atob(r.content), (c) => c.charCodeAt(0)),
        );
        last[k] = r.last_commit_id;
      }),
    );
    check(
      !Object.keys(data).length ||
        Object.keys(data).length === Object.keys(ctx.files).length,
      "Incomplete remote model",
    );
    return { data, last };
  }
  if (op === "preview")
    return { result: await validate(ctx, a.files), diff: patch(live, a.files) };
  if (op === "diff") return { diff: patch(live, a.files) };
  if (op === "restore") {
    check(
      history().some((v) => v[0] === a.revision),
      "Unknown revision",
    );
    return { files: versions[a.revision].files };
  }
  if (op === "create") {
    valid(a.new_branch);
    check(!refs[a.new_branch], "Branch already exists");
    b = a.new_branch;
    refs[b] = head;
  } else if (op === "commit") {
    check(
      b !== "main" &&
        a.message.trim() &&
        patch(files, a.files) &&
        !/[\r\n]|glpat-|sk-(or-v1-)?[a-z0-9]{16}/i.test(a.message),
      "Edit a feature branch and enter a safe commit message.",
    );
    await validate(ctx, a.files);
    commit(a.files, a.message);
  } else if (op === "publish") {
    check(
      !remote && !behind() && main !== head,
      "Refresh the production branch before publishing.",
    );
    await validate(ctx, files);
    refs.main = head;
    b = "main";
  } else if (op === "connect") {
    check(
      !remote || a.project_id === remote.id,
      "Disconnect before switching projects.",
    );
    const info = await api();
    check(
      info.id === a.project_id && !info.empty_repo && info.default_branch,
      "Initialize this project with a README first.",
    );
    check(
      !remote || info.default_branch === remote.default,
      "Default branch changed. Disconnect first.",
    );
    p.remote = {
      id: info.id,
      path: info.path_with_namespace,
      url: host + "/" + info.path_with_namespace,
      default: info.default_branch,
    };
    if (a.token) token[db] = a.token;
  } else if (op === "disconnect") {
    delete p.remote;
    delete token[db];
    p.tracked = {};
  } else if (op !== "open") {
    check(
      remote && (await api()).default_branch === remote.default,
      "Check the GitLab project and default branch.",
    );
    const target = remote.default;
    const pipeline = async (sha: string, ref: string) => {
      const list = await api(
        "/pipelines?order_by=id&sort=desc&per_page=1&sha=" +
          enc(sha) +
          "&ref=" +
          enc(ref),
      );
      const x = list[0];
      return x?.sha === sha && x.ref === ref ? x : { status: "none" };
    };
    if (op === "list_remote") {
      extra.remote_branches = (await api("/repository/branches?per_page=100"))
        .filter((x: any) => !x.protected && x.name !== target)
        .map((x: any) => x.name);
    } else if (op === "inspect_release" || op === "release") {
      const sha = (await branch(target)).commit.id,
        pipe = await pipeline(sha, target);
      check(
        pipe.status === "success",
        "Default branch CI must pass for the current commit.",
      );
      for (let page = 1; ; page++) {
        const jobs = await api(
          "/pipelines/" + pipe.id + "/jobs?per_page=100&page=" + page,
        );
        if (
          jobs.some(
            (j: any) => j.name === "querytide_model" && j.status === "success",
          )
        )
          break;
        check(jobs.length === 100, "The querytide_model job must pass.");
      }
      const { data } = await snapshot(sha);
      await validate(ctx, data);
      if (op === "inspect_release")
        return { revision: sha, diff: patch(live, data), pipeline: pipe };
      check(
        a.revision === sha && (await branch(target)).commit.id === sha,
        "Review the new revision first.",
      );
      b = "main";
      head = main;
      commit(data, "Release GitLab " + sha.slice(0, 10));
    } else {
      if (op === "pull" && a.new_branch) {
        b = a.new_branch;
        check(!refs[b], "Switch to the existing branch first.");
        head = main;
      }
      valid(b);
      check(b !== target, "Default branch is read only.");
      const ref = await branch(b, op === "push"),
        tracked = p.tracked[b],
        sha = ref?.commit.id;
      if (op === "pull") {
        const { data } = await snapshot(sha);
        await validate(ctx, data);
        if (refs[b] && tracked?.local !== head) {
          check(a.backup, "Back up unpushed commits before pulling.");
          const name = "recovery/" + head.slice(0, 12);
          check(
            !refs[name] || refs[name] === head,
            "Recovery branch already exists",
          );
          refs[name] = head;
        }
        refs[b] = head;
        if (patch(versions[head].files, data))
          commit(data, "Pull GitLab " + sha.slice(0, 10));
        p.tracked[b] = { sha, local: head };
      } else {
        check(
          !behind() && !ref?.protected && sha === tracked?.sha,
          "Branch changed or protected. Pull updates before syncing.",
        );
        if (op === "push") {
          await validate(ctx, files);
          const start = sha || (await branch(target)).commit.id,
            { data, last } = await snapshot(start);
          check(
            ref || !Object.keys(data).length || !patch(live, data),
            "Release the latest default model first.",
          );
          const actions: any[] = Object.keys(files)
            .filter((k) => files[k] !== data[k])
            .map((k) => ({
              action: last[k] ? "update" : "create",
              file_path: prefix + k,
              content: files[k],
              last_commit_id: last[k],
            }));
          if (a.install_ci) {
            check(
              !(await file(".gitlab-ci.yml", start)),
              "Existing CI preserved. Integrate the job manually.",
            );
            const ci = await fetch("/pipeline.yml");
            check(ci.ok, "Cannot load CI job");
            actions.push({
              action: "create",
              file_path: ".gitlab-ci.yml",
              content: await ci.text(),
            });
          }
          check(actions.length, "No changes to push.");
          const sent = await api("/repository/commits", {
            branch: b,
            actions,
            commit_message: versions[head].message,
            ...(!ref ? { start_sha: start } : {}),
          });
          p.tracked[b] = { sha: sent.id, local: head };
        } else {
          check(tracked?.local === head, "Push the current revision first.");
          const args = { source_branch: b, target_branch: target };
          let mr = (
            await api(
              "/merge_requests?state=opened&" + new URLSearchParams(args),
            )
          ).find((x: any) => x.source_project_id === project);
          if (!mr && op === "review")
            mr = await api("/merge_requests", {
              ...args,
              title: versions[head].message,
            });
          const latest =
            mr && (await api("/merge_requests/" + mr.iid)).head_pipeline;
          const pipe = latest?.sha === sha ? latest : await pipeline(sha, b);
          extra.review = {
            mr: mr?.web_url,
            pipeline: { status: pipe.status, url: pipe.web_url },
          };
        }
      }
    }
  }
  if (!["open", "list_remote", "status", "review"].includes(op)) {
    const v = versions[refs.main],
      m = model(ctx, v.files);
    v.catalog = { catalog: m.catalog, comparison_skill: m.comparison_skill };
    await save();
  }
  const active = versions[head].files;
  return {
    ...extra,
    host,
    remote: p.remote,
    tracked: p.tracked[b],
    credential: !!token[db],
    branch: b,
    branches: Object.keys(refs),
    main: refs.main,
    head,
    files: active,
    behind: behind(),
    history: history().slice(0, 10),
    diff: patch(versions[refs.main].files, active),
  };
}
export const cloud = { ask, catalog, studio, account, query, days, run, compare };
