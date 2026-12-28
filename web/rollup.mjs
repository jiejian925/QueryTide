/*
 * Answer common Commerce questions from small tables of daily totals.
 *
 * A SELECT is moved to a rollup only when the rollup gives exactly the same answer: plain inner joins
 * on the declared keys, filters and groups on rollup columns, and totals the rollup stores. Every other
 * query runs on the detailed tables, unchanged.
 */
import { parse } from "./sql.mjs";
import { spelling } from "./guard.mjs";

const edges = [
  ["lineitem.l_orderkey", "orders.o_orderkey"],
  ["orders.o_custkey", "customer.c_custkey"],
  ["customer.c_nationkey", "nation.n_nationkey"],
  ["nation.n_regionkey", "region.r_regionkey"],
].map((e) => e.sort().join("="));
const costEdges = ["lineitem.l_partkey=partsupp.ps_partkey", "lineitem.l_suppkey=partsupp.ps_suppkey"];
const place = ["n_name", "r_name"];
/** `orders` marks a table where each order belongs to exactly one row, so distinct orders can be added. */
export const rollups = [
  { name: "rollup_order_day", columns: ["o_orderdate", ...place], orders: true },
  { name: "rollup_receipt_day", columns: ["l_receiptdate", ...place] },
  { name: "rollup_receipt_mode", columns: ["l_receiptdate", "l_shipmode"] },
];
const net = "lineitem.l_extendedprice*(1-lineitem.l_discount)";
const cost = "lineitem.l_quantity*partsupp.ps_supplycost";
const late = "lineitem.l_receiptdate>lineitem.l_commitdate";
const lateCase = "case when " + late + " then 1 else 0 end";
const revenueSum = "sum(rollup_revenue)", costSum = "sum(rollup_cost)", lateSum = "sum(rollup_late)";
const lines = "coalesce(sum(rollup_lines),0)", orderSum = "coalesce(sum(rollup_orders),0)";
// Formula, its replacement, and whether it adds up distinct orders.
const totals = [
  ["sum(" + net + ")", revenueSum],
  ["sum(" + net + "-" + cost + ")", "(" + revenueSum + "-" + costSum + ")"],
  ["sum(" + cost + ")", costSum],
  ["sum(lineitem.l_quantity)", "sum(rollup_quantity)"],
  ...[late, lateCase].flatMap((e) => [
    ["sum(" + e + ")", lateSum],
    ["avg(" + e + ")", "(1.0*" + lateSum + "/sum(rollup_lines))"],
  ]),
  ["count(lineitem.l_orderkey)", lines],
  ["count(distinct lineitem.l_orderkey)", orderSum, true],
  ["count(distinct orders.o_orderkey)", orderSum, true],
];
const scalars = new Set("abs cast coalesce date ifnull iif julianday lower max min nullif printf round strftime substr substring upper".split(" "));
const tables = new Set(["lineitem", "orders", "customer", "nation", "region", "partsupp"]);
class Detail extends Error {}
const only = (ok) => {
  if (!ok) throw new Detail();
};
const parts = (e) => (!e ? [] : e.k === "bin" && e.op === "and" ? [...parts(e.l), ...parts(e.r)] : [e]);
const inner = (e) => {
  only(!["sub", "exists"].includes(e?.k) && !(e?.k === "in" && e.q));
  return [e.l, e.r, e.e, e.lo, e.hi, e.p, e.base, e.other, e.filter, ...(e.args || []), ...(e.list || []), ...(e.whens || []).flat(), ...(e.over?.partition || []), ...(e.over?.order || [])].filter(Boolean);
};
const aggregates = new Set(["sum", "avg", "count", "total", "min", "max", "group_concat", "string_agg"]);

/** The text edits that move one SELECT to a rollup. Throws Detail when it must stay. */
function move(model, sql, core, ctes, order) {
  const aliases = new Map();
  for (const s of core.from) {
    only(s.table && tables.has(s.table) && !ctes.has(s.table) && !s.left && !s.using);
    only(![...aliases.values()].includes(s.table));
    aliases.set(s.as, s.table);
  }
  const used = new Set(aliases.values()), owner = (c) => [...used].find((t) => model.tables[t].includes(c));
  only(used.has("lineitem"));
  const full = (e) => {
    const table = e.t ? aliases.get(e.t) : owner(e.c);
    only(table && model.tables[table].includes(e.c));
    return table + "." + e.c;
  };
  // Every join must be one declared edge, and every declared edge between the used tables must be there.
  const joins = new Set(), edits = [], filters = [];
  const all = [...edges, ...costEdges];
  const sort = (e, where) => {
    if (e.k === "bin" && e.op === "=" && e.l.k === "col" && e.r.k === "col") {
      const edge = [full(e.l), full(e.r)].sort().join("=");
      if (all.includes(edge)) {
        joins.add(edge);
        if (where) edits.push([...e.at, "1=1"]);
        return;
      }
    }
    only(where);
    filters.push(e);
  };
  for (const s of core.from) for (const e of parts(s.on)) sort(e, false);
  for (const e of parts(core.where)) sort(e, true);
  const need = all.filter((e) => e.split("=").every((c) => used.has(c.split(".")[0])));
  only(need.length === joins.size);
  if (used.has("partsupp")) only(costEdges.every((e) => joins.has(e)));
  // The joined tables must form one chain from the order lines.
  only(used.size - 1 === joins.size - (used.has("partsupp") ? 1 : 0));

  const spelled = spelling(model, aliases);
  const known = spelling(model, [...tables].map((t) => [t, t]));
  const formulas = new Map(totals.map(([sql, to, orders]) => [known(parse("select " + sql + " as v").cores[0].cols[0].e), { to, orders }]));
  const columns = new Set();
  let orders = false, total = false;
  const visit = (e, names) => {
    if (e.k === "col") {
      if (!e.t && names?.has(e.c)) return;
      if (!e.t && !owner(e.c) && names !== undefined) return only(false);
      const name = full(e).split(".")[1];
      columns.add(name);
      // Keep the spelling, because an unnamed column shows it as its title.
      if (e.t) edits.push([...e.at, sql.slice(...e.at).split(".").pop().trim()]);
      return;
    }
    if (e.k === "fn" && !e.over && aggregates.has(e.n) && !(["min", "max"].includes(e.n) && e.args.length > 1)) {
      only(!e.filter);
      const text = sql.slice(...e.at);
      // Rounding each line first gives a different total from rounding the sum.
      only(!/\bround\b/i.test(text));
      const hit = e.star ? { to: lines } : formulas.get(spelled(e));
      only(hit);
      orders ||= !!hit.orders;
      total = true;
      // Decimal ones and zeros make a decimal total, which changes a later division.
      edits.push([...e.at, hit.to === lateSum && /(^|[^\w.])(\d+\.|\.\d|\d+e)/i.test(text) ? "(1.0*" + lateSum + ")" : hit.to]);
      return;
    }
    only(e.k !== "fn" || e.over || scalars.has(e.n));
    for (const x of inner(e)) visit(x, names);
  };
  only(!core.distinct && !core.windows.length && core.cols.every((c) => !c.star));
  const names = new Set(core.cols.map((c) => c.as).filter(Boolean));
  for (const c of core.cols) {
    visit(c.e, new Set());
    // Keep the output name when a table prefix is removed.
    if (!c.named && c.e.k !== "col") only(false);
  }
  for (const e of filters) visit(e, new Set());
  const plainNames = new Set([...names].filter((n) => !owner(n)));
  for (const e of core.group) visit(e, plainNames);
  if (core.having) visit(core.having, plainNames);
  for (const e of order) visit(e, names);
  only(total);
  const table = rollups.find((r) => [...columns].every((c) => r.columns.includes(c)) && (!orders || r.orders));
  only(table);
  // SQLite reads a name as a column first and an output name second. The two must not mix.
  const taken = (n) => n.startsWith("rollup_") || table.columns.includes(n) || owner(n);
  only(core.cols.every((c) => !c.named || !taken(c.as) || (c.e.k === "col" && c.e.c === c.as)));
  edits.push([...core.at, "from " + table.name]);
  return edits;
}
/** Returns the faster SQL, or null when the detailed tables are needed. */
export function route(model, sql) {
  const edits = [];
  const seek = (q, outer) => {
    const ctes = new Set(outer);
    for (const c of q.ctes) {
      ctes.add(c.name);
      seek(c.q, ctes);
    }
    // The ORDER BY of a UNION can name columns of any branch.
    const mixed = q.cores.length > 1 && q.order.some((e) => e.k !== "lit" && (e.k !== "col" || e.t));
    q.cores.forEach((core) => {
      for (const s of core.from) if (s.q) seek(s.q, ctes);
      if (mixed) return;
      try {
        edits.push(...move(model, sql, core, ctes, q.cores.length === 1 ? q.order : []));
      } catch (e) {
        if (!(e instanceof Detail)) throw e;
      }
    });
  };
  try {
    seek(parse(sql), []);
  } catch {
    return null;
  }
  if (!edits.length) return null;
  let out = sql;
  for (const [from, to, text] of edits.sort((a, b) => b[0] - a[0])) out = out.slice(0, from) + text + out.slice(to);
  return out;
}
