// The planner chooses identifiers. Only this module emits SQL.
import init from "sql.js";
const ensure = (ok: any, msg: string) => {
  if (!ok) throw Error(msg);
};
const quote = (s: string) => '"' + s + '"';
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
function column(s: any, k: string) {
  ensure(
    typeof k === "string" && s.columns.includes(k),
    "Unknown column. Try a different field.",
  );
  return quote(k);
}
const time = ["day", "month", "season", "purchase_month"];
function compile(s: any, p: any) {
  const fields = p.fields ?? [],
    measures = p.measures ?? [],
    where = p.where ?? [],
    order_by = p.order_by ?? null,
    direction = p.direction ?? "asc",
    limit = p.limit ?? 200;
  ensure(
    Object.keys(p).every((k) =>
      [
        "title",
        "fields",
        "measures",
        "where",
        "order_by",
        "direction",
        "limit",
        "chart",
        "minimum",
        "change",
      ].includes(k),
    ),
    "Unsupported query option. Try rephrasing.",
  );
  ensure(
    Array.isArray(fields) &&
      Array.isArray(measures) &&
      Array.isArray(where) &&
      where.length <= 12,
    "Invalid query plan",
  );
  const keys = [...fields, ...measures];
  ensure(
    keys.length && keys.length <= 16 && new Set(keys).size === keys.length,
    "Select distinct output fields.",
  );
  const select = fields.map((k: string) => column(s, k));
  for (const k of measures) {
    ensure(
      typeof k === "string" && Object.hasOwn(s.measures, k),
      "Unknown measure. Check your metric.",
    );
    select.push(s.measures[k] + " AS " + quote(k));
  }
  const args: any[] = [],
    predicates = where.map((w: any) => {
      const key = column(s, w.field),
        op = String(w.op || "=").toLowerCase();
      if (["is null", "is not null"].includes(op))
        return key + " " + op.toUpperCase();
      ensure(
        ["=", "!=", ">", ">=", "<", "<=", "in", "contains"].includes(op),
        "Invalid filter operator",
      );
      const values = op === "in" ? w.value : [w.value];
      ensure(
        Array.isArray(values) &&
          values.length &&
          values.length <= 50 &&
          values.every(
            (x: any) =>
              typeof x === "number" ||
              (typeof x === "string" && x.length <= 120),
          ),
        "Invalid filter value",
      );
      args.push(...values);
      if (op === "contains") return "instr(lower(" + key + "), lower(?)) > 0";
      return (
        key +
        (s.numeric.includes(w.field) ? "" : " COLLATE NOCASE") +
        " " +
        op.toUpperCase() +
        " " +
        (op === "in" ? "(" + values.map(() => "?").join(",") + ")" : "?")
      );
    });
  let sql = "SELECT " + select.join(", ") + "\nFROM records";
  if (predicates.length) sql += "\nWHERE " + predicates.join(" AND ");
  if (measures.length && fields.length)
    sql += "\nGROUP BY " + fields.map(quote).join(", ");
  if (p.minimum) {
    ensure(
      measures.length && Number.isInteger(p.minimum) && p.minimum > 0,
      "Invalid group threshold",
    );
    sql += "\nHAVING COUNT(*) >= ?";
    args.push(p.minimum);
  }
  if (p.change) {
    ensure(
      fields.length === 1 &&
        time.includes(fields[0]) &&
        measures.length === 1 &&
        measures[0].endsWith("_rate"),
      "Rate changes require one time dimension.",
    );
    const m = quote(measures[0]),
      f = quote(fields[0]);
    sql =
      "WITH series AS (" +
      sql +
      ") SELECT *, ROUND(100*(" +
      m +
      "-LAG(" +
      m +
      ") OVER (ORDER BY " +
      f +
      ")),6) AS change_pp FROM series";
    keys.push("change_pp");
  }
  const order = order_by || fields[0] || measures[0];
  ensure(
    keys.includes(order) && ["asc", "desc"].includes(direction.toLowerCase()),
    "Choose a selected column to sort by.",
  );
  const n = limit ?? 200;
  ensure(
    Number.isInteger(n) && n > 0 && n <= 1000,
    "Choose a limit between 1 and 1,000.",
  );
  sql +=
    "\nORDER BY " +
    [
      quote(order) + " " + direction.toUpperCase(),
      ...fields.filter((x: string) => x !== order).map(quote),
    ].join(", ") +
    " LIMIT ?";
  args.push(n + 1);
  return { sql, args, fields, measures, n };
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
    const {
      sql,
      args,
      fields,
      measures: ms,
      n,
    } = compile({ ...schema, measures }, p);
    const start = performance.now(),
      stmt = engine.prepare(sql);
    const rows: any[] = [];
    try {
      stmt.bind(args);
      while (stmt.step()) rows.push(stmt.getAsObject());
    } finally {
      stmt.free();
    }
    const truncated = rows.length > n;
    if (truncated) rows.pop();
    const metric = p.change ? "change_pp" : ms[0];
    const timeline = fields.length === 1 && time.includes(fields[0]);
    let chart = "table";
    if (
      metric &&
      fields.length === 1 &&
      rows.length > 1 &&
      rows.length <= 100
    ) {
      chart = timeline
        ? p.chart === "bar" || p.change
          ? "bar"
          : "line"
        : "horizontal";
      if (!rows.some((r) => typeof r[metric] === "number")) chart = "table";
    }
    const period = fields.find((f: string) => time.includes(f));
    const split = fields.find((f: string) => f !== period);
    if (
      fields.length === 2 &&
      metric &&
      period &&
      split &&
      rows.length <= 150 &&
      !truncated &&
      new Set(rows.map((r) => r[period])).size > 1 &&
      new Set(rows.map((r) => r[split])).size > 1 &&
      new Set(rows.map((r) => r[split])).size <= 6 &&
      rows.some((r) => typeof r[metric] === "number")
    )
      chart = "comparison";
    return {
      period,
      split,
      title:
        typeof p.title === "string" ? p.title.slice(0, 80) : "Query result",
      sql,
      parameters: args,
      rows,
      truncated,
      fields,
      measures: ms,
      metric,
      chart,
      requested: p.chart,
      filters: p.where || [],
      elapsed: Math.round(performance.now() - start),
    };
  });
}
