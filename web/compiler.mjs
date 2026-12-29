const ensure = (ok, msg) => {
  if (!ok) throw Error(msg);
};
const quote = (s) => '"' + s + '"';
function column(s, k) {
  ensure(
    typeof k === "string" && s.columns.includes(k),
    "Unknown column. Try a different field.",
  );
  return quote(k);
}
const time = ["day", "month", "season", "year", "purchase_month"];
export function compile(s, p) {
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
  const select = fields.map((k) => column(s, k));
  for (const k of measures) {
    ensure(
      typeof k === "string" && Object.hasOwn(s.measures, k),
      "Unknown measure. Check your metric.",
    );
    select.push(s.measures[k] + " AS " + quote(k));
  }
  const args = [],
    predicates = where.map((w) => {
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
            (x) =>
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
  const required = new Set([...fields, ...where.map(w => w.field)]);
  for (const m of measures) {
    const tokens = s.measures[m].match(/[a-z_][a-z_0-9]*/gi) || [];
    for (const k of tokens) if (s.columns.includes(k)) required.add(k);
  }
  let source = "records";
  const lineage = [];
  if (s.relations) {
    const {tables, edges, fields: definitions} = s.relations;
    const needed = new Set(["f"]);
    const projection = [...required].map(k => {
      for (const a of definitions[k].sources) needed.add(a);
      // Preserve the native integer affinity so SQLite can seek by order key.
      if (tables.f==="lineitem" && k==="order_id") return "f.l_orderkey AS "+quote(k);
      return definitions[k].sql + " AS " + quote(k);
    });
    for (const {alias, parent} of [...edges].reverse())
      if (needed.has(alias)) needed.add(parent);
    const joins = [tables.f + " f"];
    lineage.push(tables.f);
    for (const {alias, parent, pairs} of edges) {
      if (!needed.has(alias)) continue;
      const on = pairs.map(([l, r]) => parent+"."+l+"="+alias+"."+r).join(" AND ");
      joins.push("LEFT JOIN "+tables[alias]+" "+alias+" ON "+on);
      lineage.push(tables[alias]+" "+alias);
    }
    source = "(SELECT " + (projection.join(", ") || "1 AS _row") +
      "\nFROM " + joins.join("\n") + ") AS records";
  }
  let sql = "SELECT " + select.join(", ") + "\nFROM " + source;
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
      ...fields.filter((x) => x !== order).map(quote),
    ].join(", ") +
    " LIMIT ?";
  args.push(n + 1);
  return { sql, args, fields, measures, n, lineage };
}
export function finish({sql, args, fields, measures: ms, n, lineage}, p, rows, start) {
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
    const period = fields.find((f) => time.includes(f));
    const split = fields.find((f) => f !== period);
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
      lineage,
      reviewed: p.reviewed,
      receipt: p.receipt,
      warning: p.warning,
      rollup: p.rollup,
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
}
