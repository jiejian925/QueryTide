// The planner chooses identifiers. Only this module emits SQL.
import init from "sql.js";
const ensure = (ok: any, msg: string) => {
  if (!ok) throw Error(msg);
};
import { compile, finish } from "./compiler.mjs";
const cache: Record<string, Promise<any>> = {};
async function openRecords(db: string) {
  ensure(["delivery", "flights", "racing"].includes(db), "Unknown dataset");
  const [SQL, r, s] = await Promise.all([
    init({ locateFile: () => "/sql-wasm.wasm" }),
    fetch("/" + db + ".records.bin"),
    fetch("/" + db + ".schema.json"),
  ]);
  ensure(r.ok && s.ok, "Could not load detailed data. Retry this question.");
  const bytes = await new Response(
    r.body!.pipeThrough(new DecompressionStream("gzip")),
  ).arrayBuffer();
  const engine = new SQL.Database(new Uint8Array(bytes));
  engine.run("PRAGMA query_only=ON");
  return { engine, schema: await s.json() };
}
export async function execute(db: string, plans: any[], metrics: any = {}) {
  ensure(
    Array.isArray(plans) && plans.length > 0 && plans.length <= 6,
    "Ask up to six linked questions at once.",
  );
  const { engine, schema } = await (cache[db] ??= openRecords(db).catch((e) => {
    delete cache[db];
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
    const compiled = compile({ ...schema, measures }, p);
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
    return finish(compiled, p, rows, start);
  });
}
