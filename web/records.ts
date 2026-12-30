import {resultShape} from "./analysis.mjs";
import init from "sql.js";
const ensure = (ok: any, msg: string) => {
  if (!ok) throw Error(msg);
};
import { compile, finish } from "./compiler.mjs";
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
