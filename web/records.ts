import {resultShape} from "./analysis.mjs";
import init from "sql.js";
const ensure = (ok: any, msg: string) => {
  if (!ok) throw Error(msg);
};
import { compile, finish } from "./compiler.mjs";
import { buildFixture, spread, used } from "./fixture.mjs";
const cache: Record<string, Promise<any>> = {};
/** Two tabs that load the same file at once can fail in the browser's cache, so a failed load is tried again without it. */
async function load(path: string) {
  for (const cache of ["default", "no-store"] as const)
    try {
      const r = await fetch(path, { cache });
      if (r.ok) return await r.arrayBuffer();
    } catch {
      // The next try reads the file from the site.
    }
  throw Error("Could not load detailed data. Retry this question.");
}
async function openRecords(db: string, relational=false) {
  ensure(["delivery", "flights", "racing"].includes(db), "Unknown dataset");
  const [SQL, packed, schema] = await Promise.all([
    init({ locateFile: () => "/sql-wasm.wasm" }),
    load(relational ? "/warehouse/"+db : "/"+db+".records.bin"),
    load("/" + db + ".schema.json"),
  ]);
  const bytes = await new Response(
    new Response(packed).body!.pipeThrough(new DecompressionStream("gzip")),
  ).arrayBuffer();
  const engine = new SQL.Database(new Uint8Array(bytes));
  engine.run("PRAGMA query_only=ON");
  return { engine, schema: JSON.parse(new TextDecoder().decode(schema)) };
}
export async function execute(db: string, plans: any[], metrics: any = {}) {
  ensure(
    Array.isArray(plans) && plans.length > 0 && plans.length <= 6,
    "Ask up to six linked questions at once.",
  );
  const relational=plans.every(p=>p.generated);
  const cacheKey=db+(relational?"-warehouse":"");
  const { engine, schema } = await (cache[cacheKey] ??= openRecords(db,relational).catch((e) => {
    delete cache[cacheKey];
    throw e;
  }));
  const measures = { ...schema.measures };
  for (const [k, m] of Object.entries<any>(metrics)) {
    if (
      /^[a-z][a-z0-9_]{0,47}$/.test(k) &&
      !Object.hasOwn(measures, k) &&
      !schema.columns.includes(k)
    ) {
      const ids: any = {
        delivery: ["orders", "late_orders", "late_rate"],
        flights: ["arrivals", "delayed", "delay_rate"],
        racing: ["entries", "podiums", "podium_rate"],
      };
      measures[k] =
        schema.measures[
          ids[db][m.op === "count" ? 0 : m.op === "ratio" ? 2 : 1]
        ];
    }
  }
  return plans.map((p) => {
    const compiled = relational ? p.generated : compile({ ...schema, measures }, p);
    const {sql, args} = compiled;
    const start = performance.now(),
      stmt = engine.prepare(sql);
    const rows: any[] = [];
    try {
      stmt.bind(args);
      while (stmt.step()) rows.push(stmt.getAsObject());
    } finally {
      stmt.free();
    }
    if(relational)resultShape(compiled,rows);
    return finish(compiled, p, rows, start);
  });
}
const all = (engine: any, sql: string, args: any[] = []) => {
  const stmt = engine.prepare(sql);
  try {
    stmt.bind(args);
    const rows: any[] = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    return rows;
  } finally {
    stmt.free();
  }
};
/** Runs a query on a small sample, in tables without types, as the release check does. */
async function sampler(columns: Record<string, string[]>) {
  const memory = new (await init({ locateFile: () => "/sql-wasm.wasm" })).Database();
  const tables = Object.entries(columns);
  for (const [t, cols] of tables) memory.run(`create table "${t}"(${cols.map((c) => `"${c}"`).join(",")})`);
  return {
    run(sample: any, sql: string) {
      for (const [t, cols] of tables) {
        memory.run(`delete from "${t}"`);
        for (const row of sample[t]) memory.run(`insert into "${t}" values(${cols.map(() => "?")})`, cols.map((c) => row[c]));
      }
      return all(memory, sql).map((x) => Object.values(x));
    },
    close: () => memory.close(),
  };
}
const flat = (sql?: string) => sql?.replace(/\s+/g, " ").trim();
/**
 * Compare corrected queries with the flagged ones and make a test for each. Commerce lives in the cloud, so its rows
 * come with the request. `caught` says whether the test tells the two queries apart.
 */
export async function compare(db: string, { shape, queries, compiled, wrong, results, real }: any) {
  const engine = results ? undefined : (await (cache[db + "-warehouse"] ??= openRecords(db, true).catch((e) => {
    delete cache[db + "-warehouse"];
    throw e;
  }))).engine;
  const list = [];
  for (const [i, { sql }] of queries.entries()) {
    const after = results?.[i] || { rows: all(engine, compiled[i].sql, compiled[i].args) };
    if (!results) {
      resultShape(compiled[i], after.rows);
      Object.assign(after, finish(compiled[i], queries[i], after.rows, performance.now()));
    }
    const flagged = flat(wrong[i]) === flat(sql) ? undefined : wrong[i];
    let before: any;
    if (engine && wrong[i])
      try {
        before = { rows: all(engine, "SELECT * FROM (\n" + wrong[i] + "\n) LIMIT 501") };
      } catch {
        // A flagged query may not have worked at all.
      }
    const test = async (other?: string) => {
      const parts = used(shape, sql, other);
      const rows = Object.fromEntries(
        parts.tables.map((t: string) => [t, real ? real[t] : all(engine, spread(t, parts.columns[t], all(engine, "select max(rowid) as n from " + t)[0].n))]),
      );
      const sample = await sampler(parts.columns);
      try {
        return buildFixture(shape, sql, other, rows, sample.run);
      } finally {
        sample.close();
      }
    };
    const caught = flagged ? await test(flagged).catch(() => undefined) : undefined;
    list.push({ after, before, caught: !!caught, same: !!wrong[i] && !flagged, test: caught || (await test()) });
  }
  return list;
}
