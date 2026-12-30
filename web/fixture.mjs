/*
 * Builds the small table sample that keeps a corrected query corrected: a few rows on which the accepted query and the
 * flagged one give different results. Rows start as real rows of the dataset. The values that the two queries compare
 * with, and their neighbours, are then put into them until the results differ, and rows that change nothing are dropped.
 */
import { sameRow } from "./reviewed.mjs";

const move = (iso, days) => new Date(Date.parse(iso) + days * 86400000).toISOString().slice(0, 10);
/** Repeatable, so that the same correction always proposes the same sample. */
function dice(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** The tables and columns that the queries name, with the keys and join columns that hold them together. */
export function used(model, ...queries) {
  const text = new Set(queries.filter(Boolean).join(" ").replace(/'(?:''|[^'])*'/g, " ").toLowerCase().match(/[a-z_]\w*/g));
  const tables = Object.keys(model.tables).filter((t) => text.has(t.toLowerCase()));
  const links = model.relationships
    .map((link) => link.split(" AND ").map((pair) => pair.split(" = ").map((ref) => ref.split("."))))
    .filter((pairs) => pairs[0].every(([t]) => tables.includes(t)))
    .map((pairs) => ({ a: pairs[0][0][0], b: pairs[0][1][0], on: pairs.map(([l, r]) => [l[1], r[1]]) }));
  const columns = Object.fromEntries(
    tables.map((t) => {
      const joins = links.flatMap((l) => [...(l.a === t ? l.on.map((p) => p[0]) : []), ...(l.b === t ? l.on.map((p) => p[1]) : [])]);
      const keep = new Set([...joins, ...(model.keys?.[t]?.[0] || [])]);
      return [t, model.tables[t].filter((c) => text.has(c.toLowerCase()) || keep.has(c))];
    }),
  );
  return { tables, links, columns };
}
/**
 * SQL for a few rows from all over a table. The first rows of a table often share one month or one customer, and no sample
 * made from them could tell such queries apart. `last` is the highest rowid.
 */
export const spread = (table, columns, last, count = 60) => {
  const ids = [...new Set(Array.from({ length: count }, (_, i) => 1 + Math.floor((i * last) / count)))];
  return `select ${columns.join(",")} from ${table} where rowid in (${ids.join(",")})`;
};
/** What a value written in a query would look like in this column, with its neighbours. */
function like(literal, example) {
  const n = Number(literal), whole = Number.isInteger(n) && literal !== "";
  if (typeof example === "number") return whole ? [n, n + 1, n - 1] : Number.isFinite(n) && literal !== "" ? [n] : [];
  if (/^\d{4}-\d\d-\d\d/.test(example)) {
    const m = literal.match(/^(\d{4})(?:-(\d\d))?(?:-(\d\d))?$/);
    if (!m) return [];
    const at = [m[1], m[2] || "05", m[3] || "14"].join("-");
    if (Number.isNaN(Date.parse(at))) return [];
    return [0, -1, 1, 20, -20, 200, -200, 365, -365].map((d) => move(at, d) + example.slice(10));
  }
  return whole ? [literal, String(n + 1), String(n - 1)] : [literal.replaceAll("%", "")].filter(Boolean);
}
/** The values each column is compared with. A value belongs to the columns named right before and after it. */
function compared(queries, { tables, columns }, real) {
  const pools = Object.fromEntries(tables.map((t) => [t, {}]));
  for (const sql of queries.filter(Boolean)) {
    const tokens = sql.match(/'(?:''|[^'])*'|\d+(?:\.\d+)?|[a-z_]\w*|\S/gi) || [];
    const known = tokens.map((x) => tables.some((t) => columns[t].some((c) => c.toLowerCase() === x.toLowerCase())));
    tokens.forEach((x, i) => {
      if (!/^['\d]/.test(x)) return;
      const literal = x[0] === "'" ? x.slice(1, -1).replaceAll("''", "'") : x;
      const before = known.lastIndexOf(true, i), after = known.indexOf(true, i);
      for (const j of [before, after >= 0 && after - i <= 3 ? after : -1]) {
        if (j < 0) continue;
        for (const t of tables)
          for (const c of columns[t].filter((c) => c.toLowerCase() === tokens[j].toLowerCase())) {
            const example = real[t].map((r) => r[c]).find((v) => v !== null);
            if (example !== undefined) (pools[t][c] ??= []).push(...like(literal, example));
          }
      }
    });
  }
  return pools;
}
const usable = (rows) => rows.length > 0 && rows.length <= 20 && rows.some((r) => r.some((v) => typeof v === "number" && v !== 0) || (r.length === 1 && r[0] != null));
const same = (a, b) => a.length === b.length && a.every((r, i) => sameRow(r, b[i]));
/**
 * `real` holds a few real rows of each used table, and `run(sample, sql)` returns the rows of a query on a sample.
 * Without a flagged query the sample only has to give the accepted one something to count.
 */
export function buildFixture(model, right, wrong, real, run) {
  const shape = used(model, right, wrong), { tables, links, columns } = shape;
  const pools = compared([right, wrong], shape, real);
  const random = dice(right.length * 31 + (wrong || "").length), pick = (list) => list[Math.floor(random() * list.length)];
  const isKey = (t, cols) => (model.keys?.[t] || []).some((k) => k.length === cols.length && k.every((c) => cols.includes(c)));
  // A row points at a row of the table whose key the join uses, so that table is filled first.
  const points = links.map((l) => (isKey(l.b, l.on.map((p) => p[1])) ? { from: l.a, to: l.b, on: l.on } : { from: l.b, to: l.a, on: l.on.map(([a, b]) => [b, a]) }));
  const order = [];
  const place = (t, seen = []) => {
    if (order.includes(t) || seen.includes(t)) return;
    for (const p of points) if (p.from === t) place(p.to, [...seen, t]);
    order.push(t);
  };
  tables.forEach((t) => place(t));
  const check = (sample) => {
    const a = run(sample, right);
    if (!usable(a) || (wrong && same(a, run(sample, wrong)))) return;
    // A result that depends on the order of the rows would pass on one computer and fail on another.
    const turned = Object.fromEntries(Object.entries(sample).map(([t, rows]) => [t, [...rows].reverse()]));
    return same(a, run(turned, right)) ? a : undefined;
  };
  function draw() {
    const sample = {};
    for (const t of order) {
      const rows = [], taken = new Set(), parents = points.filter((p) => p.from === t);
      for (let i = 0, n = 1 + Math.floor(random() * (parents.length ? 8 : 4)); i < n; i++) {
        const row = { ...pick(real[t]) };
        for (const c of columns[t]) {
          if (pools[t][c]?.length && random() < 0.7) row[c] = pick(pools[t][c]);
          // Distinct counts only go wrong when a value comes back in another row.
          else if (i && random() < 0.25) row[c] = pick(rows)?.[c] ?? row[c];
        }
        for (const p of parents) {
          const parent = pick(sample[p.to] || []);
          if (parent) for (const [mine, theirs] of p.on) row[mine] = parent[theirs];
        }
        const ids = (model.keys?.[t] || []).filter((k) => k.every((c) => columns[t].includes(c))).map((k) => JSON.stringify([k, k.map((c) => row[c])]));
        if (ids.some((id) => taken.has(id))) continue;
        ids.forEach((id) => taken.add(id));
        rows.push(row);
      }
      sample[t] = rows;
    }
    return sample;
  }
  for (let tries = 0; tries < 6000; tries++) {
    let sample = draw();
    if (!check(sample)) continue;
    for (const t of [...order].reverse())
      for (let i = sample[t].length - 1; i >= 0; i--) {
        const less = { ...sample, [t]: sample[t].filter((_, j) => j !== i) };
        if (less[t].length && check(less)) sample = less;
      }
    return { sample, expected: check(sample) };
  }
}
