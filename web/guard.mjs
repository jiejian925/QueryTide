/*
 * Refuse queries whose joins repeat a row that is later added up.
 *
 * Every table lists its unique keys. An equality in a join or filter passes a known value from one
 * column to another. Starting from one row of table A, a table whose whole key becomes known can
 * match at most once. If every joined table is reached that way, a row of A is never repeated.
 * SUM, AVG and COUNT(column) are safe only when that holds for a table that supplies the value.
 * The one exception is an average named per row of A, such as average_seats_per_flight.
 */
import { parse, expression } from "./sql.mjs";

const additive = new Set(["sum", "avg", "total", "count", "group_concat", "string_agg"]);
const refuse = (message) => {
  throw Error(message);
};
export const isAggregate = (e) =>
  e.k === "fn" && !e.over && (additive.has(e.n) || (["min", "max"].includes(e.n) && e.args.length < 2));
function children(e) {
  switch (e?.k) {
    case "bin": return [e.l, e.r];
    case "un": case "cast": case "null": return [e.e];
    case "between": return [e.e, e.lo, e.hi];
    case "like": return [e.e, e.p];
    case "in": return [e.e, ...(e.list || []), ...(e.refs || [])];
    case "case": return [e.base, ...e.whens.flat(), e.other].filter(Boolean);
    case "sub": case "exists": return e.refs || [];
    case "fn": return [...e.args, e.filter, ...(e.over?.partition || []), ...(e.over?.order || [])].filter(Boolean);
    default: return [];
  }
}
export function walk(e, visit) {
  if (visit(e) === false) return;
  for (const x of children(e)) walk(x, visit);
}
/** Whether an expression contains a total or a window. */
const isTotal = (e) => {
  let found = false;
  walk(e, (x) => void ((x.over || isAggregate(x)) && (found = true)));
  return found;
};
/** Whether a total in a subquery reads only columns of the query around it. SQLite may then total it out there. */
const fromOuter = (e, scope) => {
  let outer = false, own = false;
  for (const a of children(e)) walk(a, (x) => void (x.k === "base" && scope.byId.has(x.r) ? (own = true) : ["base", "outer"].includes(x.k) && (outer = true)));
  return outer && !own;
};
/** SQLite refuses a query's own total anywhere in WHERE or in a join condition, also under a comparison or an output name. */
const noTotal = (e, scope) => walk(e, (x) => void (isAggregate(x) && !fromOuter(x, scope) && refuse("Use HAVING to filter a total.")));
export const leaves = (e) => {
  const out = [];
  walk(e, (x) => void (x.k === "base" && out.push(x)));
  return out;
};
export const conjuncts = (e) => (!e ? [] : e.k === "bin" && e.op === "and" ? [...conjuncts(e.l), ...conjuncts(e.r)] : [e]);
const spell = (e) => JSON.stringify(e, (k, v) => (["at", "arg"].includes(k) ? undefined : v));
const same = (a, b) => spell(a) === spell(b);

/** Split a value into added terms, each a list of the columns it multiplies. Conditions only choose rows. */
function terms(e) {
  switch (e.k) {
    case "base": return [[e]];
    case "bin":
      if (["+", "-"].includes(e.op)) return [...terms(e.l), ...terms(e.r)];
      if (["*", "/", "%"].includes(e.op)) {
        const right = e.op === "*" ? terms(e.r) : [terms(e.r).flat()];
        const out = terms(e.l).flatMap((a) => right.map((b) => [...a, ...b]));
        return out.length > 200 ? refuse("Use a shorter calculation.") : out;
      }
      return e.op === "||" ? [leaves(e)] : [[]];
    case "un": return e.op === "not" ? [[]] : terms(e.e);
    case "cast": return terms(e.e);
    case "case": return [...e.whens.map((w) => w[1]), ...(e.other ? [e.other] : [])].flatMap(terms);
    case "null": case "between": case "like": case "in": case "exists": return [[]];
    case "fn":
      if (["round", "abs", "nullif"].includes(e.n)) return terms(e.args[0]);
      if (["coalesce", "ifnull"].includes(e.n)) return e.args.flatMap(terms);
      if (e.n === "iif") return e.args.slice(1).flatMap(terms);
      return [leaves(e)];
    default: return [leaves(e)];
  }
}

/**
 * Follow equalities outwards from some rows and columns.
 * A LEFT JOIN condition holds only where the right side matched. It then works in both directions.
 * `matched` says the starting rows exist, which is true for the rows a SUM adds up but not for COUNT(*).
 */
export function reach(scope, rows, columns = [], matched = true) {
  const done = new Set(rows), known = new Set(columns), present = new Set(matched ? rows : []);
  const fixed = (e) => leaves(e).every((x) => done.has(x.r) || known.has(x.r + "." + x.c));
  for (let more = true; more; ) {
    more = false;
    for (const { l, r, only } of scope.eqs) {
      const holds = !only || [...only].some((id) => present.has(id));
      if (holds && matched)
        for (const x of [...leaves(l), ...leaves(r)])
          if (!present.has(x.r)) {
            present.add(x.r);
            more = true;
          }
      for (const [from, to] of [[l, r], [r, l]]) {
        if (to.k !== "base" || (!holds && !only.has(to.r)) || known.has(to.r + "." + to.c)) continue;
        if (fixed(from)) {
          known.add(to.r + "." + to.c);
          more = true;
        }
      }
    }
    for (const rel of scope.rels)
      if (!done.has(rel.id) && rel.keys.some((k) => k.every((c) => known.has(rel.id + "." + c)))) {
        done.add(rel.id);
        more = true;
      }
  }
  return { fixed, done, whole: scope.rels.every((r) => done.has(r.id) || scope.absent?.has(r.id)) };
}
const safeFrom = (scope, id, matched = true) => (scope.safe[id + ":" + matched] ??= reach(scope, [id], [], matched).whole);
/** Tables with exactly one output row for each of their rows. */
const grainOf = (scope) => scope.rels.filter((r) => !scope.absent.has(r.id) && safeFrom(scope, r.id, false));
/** Undefined when the value is counted once. Otherwise the table whose rows repeat. */
function repeated(scope, value) {
  for (const cols of terms(value)) {
    const bad = cols.find((c) => scope.byId.get(c.r)?.taint?.has(c.c));
    if (bad) return bad;
    if (cols.length && !cols.some((c) => once(scope, c))) return cols[0];
  }
}
/**
 * What a value depends on. A column marked in `spread` repeats inside its own table: it depends only on
 * the columns listed there, not on the whole row.
 */
const origin = (scope, cols) => {
  const rows = [], known = [];
  for (const c of cols) {
    const part = scope.byId.get(c.r)?.spread?.get(c.c);
    if (part) known.push(...part.map((x) => c.r + "." + x));
    else rows.push(c.r);
  }
  return reach(scope, rows, known);
};
/** A spread value is counted once when it and the GROUP BY columns together identify one row. */
const once = (scope, c) => {
  const part = scope.byId.get(c.r)?.spread?.get(c.c);
  return part ? reach(scope, [], [...part.map((x) => c.r + "." + x), ...scope.grouped]).whole : safeFrom(scope, c.r);
};
/** The columns of each value an expression can return. COALESCE and CASE choose between values. */
function choices(e) {
  const join = (a, b) => a.flatMap((x) => b.map((y) => [...x, ...y])).slice(0, 100);
  switch (e?.k) {
    case "bin": return e.op === "||" ? [leaves(e)] : join(choices(e.l), choices(e.r));
    case "un": case "cast": return choices(e.e);
    case "case": return [...e.whens.map((w) => w[1]), ...(e.other ? [e.other] : [])].flatMap(choices);
    case "fn":
      if (["coalesce", "ifnull"].includes(e.n)) return e.args.flatMap(choices);
      if (e.n === "iif") return e.args.slice(1).flatMap(choices);
      return e.args.map(choices).reduce(join, [[]]);
    default: return [leaves(e)];
  }
}
/**
 * Whether a value belongs to the joined row itself, such as the days between an order and its receipt.
 * Its average is meaningful even though one part of it repeats.
 */
function perRow(scope, value) {
  if (!grainOf(scope).length) return false;
  return choices(value).every((cols) => {
    if (cols.some((c) => scope.byId.get(c.r)?.taint?.has(c.c))) return false;
    if (!cols.length || cols.some((c) => once(scope, c))) return true;
    // Two tables that do not determine each other, such as a race and a driver.
    return !cols.some((c) => cols.every(origin(scope, [c]).fixed));
  });
}
const lastWord = (table) => singular(table.split("_").at(-1));
/**
 * The table that an average is named per row of, when that table does not repeat, as in average_seats_per_flight. One
 * aircraft makes many flights, so AVG(seats) over flights is right per flight and wrong per aircraft. The SQL is the
 * same for both, so only the measure name can tell. The question cannot: its "per flight" may belong to another
 * average, even one the query leaves out.
 */
function namedPer(scope, value, name) {
  if (!leaves(value).every((c) => scope.byId.get(c.r)?.table)) return;
  const named = [...(name || "").toLowerCase().matchAll(/(?<![a-z])per[^a-z]+([a-z]+)/g)].map((m) => singular(m[1]));
  return grainOf(scope).find((r) => r.table && named.includes(lastWord(r.table)));
}
/** Dates are compared, never added up. */
const isDate = (e) =>
  e.k === "fn" ? ["julianday", "unixepoch"].includes(e.n)
    : e.k === "lit" || (e.k === "bin" && ["+", "-", "*", "/"].includes(e.op) && isDate(e.l) && isDate(e.r));
export const singular = (w) => w.replace(/ies$/, "y").replace(/s$/, "");
// Words that name one joined row rather than the table it came from: order_lines counts lines.
const rowWords = new Set(["line", "item", "row", "record", "detail", "entry", "pair", "combination", "result", "delivery"]);
/**
 * The things a measure name says it counts. urgent_orders, orders_placed, order_volume and ordercount give order.
 * A singular word before another noun only describes it: driver_wins counts wins.
 */
function counted(name) {
  const words = name.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const end = words.findIndex((w, i) => i && ["per", "by", "in", "with", "for", "from"].includes(w));
  const kept = (end < 0 ? words : words.slice(0, end))
    .map((w) => w.replace(/(?<=.{3})(count|total|cnt)$/, ""))
    .filter((w) => !["count", "cnt", "total", "number", "num", "volume", "distinct"].includes(w));
  return kept.filter((w, i) => i === kept.length - 1 || singular(w) !== w).map(singular);
}

export class Checker {
  constructor(model) {
    this.tables = new Map(
      Object.entries(model.tables).map(([name, columns]) => [
        name.toLowerCase(),
        {
          cols: new Set(columns.map((c) => c.toLowerCase())),
          keys: (model.keys?.[name] || []).map((k) => k.map((c) => c.toLowerCase())),
        },
      ]),
    );
    this.next = 0;
    this.work = 0;
    // What the query read, for the receipt.
    this.rels = new Map();
    this.scopes = [];
    // The scopes inside each subquery, by its list of outer columns, and those whose rows an EXCEPT takes away.
    this.inside = new Map();
    this.removed = [];
    this.used = new Set();
    this.limits = [];
    // Averages that count a row of `repeats` once per row of `row`, which only their name says.
    this.weighted = [];
  }
  describe(scope, id) {
    return scope.byId.get(id)?.name || "a table";
  }
  source(src, ctes, outer) {
    if (src.q) return this.query(src.q, ctes, outer);
    const cte = ctes.get(src.table);
    if (cte) return this.query(cte.q, cte.scope, outer, cte.cols);
    const table = this.tables.get(src.table) || refuse("Use only tables in the selected model.");
    return { row: true, name: src.table, cols: table.cols, keys: table.keys, table: src.table };
  }
  query(q, ctes, outer, names) {
    if (++this.work > 300) refuse("Use fewer nested queries.");
    const scope = new Map(ctes);
    for (const c of q.ctes) scope.set(c.name, { q: c.q, cols: c.cols, scope: new Map(scope) });
    const parts = q.cores.map((c, i) => {
      const first = this.scopes.length, part = this.core(c, scope, outer, i === 0 && q.cores.length === 1 ? q.order : []);
      if (q.ops[i - 1] === "except") this.removed.push(this.scopes.slice(first));
      return part;
    });
    if (q.limit) this.limits.push(this.resolve(q.limit, { alias: new Map(), rels: [], outer }));
    let out = parts[0];
    const rename = (x) => {
      if (!names) return x;
      const old = [...x.out.keys()];
      if (old.length !== names.length) refuse("Use matching column names in each CTE.");
      const map = new Map(old.map((o, i) => [o, names[i]]));
      return {
        ...x,
        out: new Map([...x.out].map(([k, v]) => [map.get(k), v])),
        cols: x.cols && new Set(names),
        keys: x.keys?.map((k) => k.map((c) => map.get(c))),
        taint: x.taint && new Set([...x.taint].map((c) => map.get(c))),
        spread: x.spread && new Map([...x.spread].map(([c, part]) => [map.get(c), part.map((p) => map.get(p))])),
      };
    };
    if (parts.length > 1) {
      const cols = [...out.out.keys()], taint = new Set();
      for (const p of parts) {
        const values = [...p.out.values()];
        if (values.length !== cols.length) refuse("Use matching columns in each UNION branch.");
        const own = [...p.out.keys()];
        values.forEach((v, i) => (p.merge ? repeated(p.scope, v) : p.taint?.has(own[i]) || p.spread?.has(own[i])) && taint.add(cols[i]));
      }
      out = { row: true, name: "a combined result", out: out.out, cols: new Set(cols), taint, keys: q.ops.at(-1) === "all" ? [] : [cols] };
    } else if (q.limit?.v === "1") {
      out = { row: true, name: "a single row", out: out.out, within: out.scope || out.within, cols: new Set(out.out.keys()), keys: [[]] };
    }
    // A limited list is only part of its tables, so its total is not the reviewed one.
    if (q.limit && out.merge) for (const r of out.scope.rels) r.partial = true;
    return rename(out);
  }
  resolve(e, scope) {
    if (!e || typeof e !== "object") return e;
    const go = (x) => this.resolve(x, scope);
    switch (e.k) {
      case "col": {
        for (let s = scope, away = false; s; s = s.outer, away = true) {
          const hits = [];
          if (e.t) {
            const a = s.alias.get(e.t);
            if (a) hits.push(a.get(e.c) || refuse("Check column " + e.t + "." + e.c + ". It does not exist."));
          } else {
            for (const [name, a] of s.alias) if (a.has(e.c) && !s.shared?.has(name + "." + e.c)) hits.push(a.get(e.c));
            if (!hits.length && s.output?.has(e.c)) hits.push(s.output.get(e.c));
          }
          if (hits.length > 1) refuse("Use a table alias with column " + e.c + ".");
          if (hits.length) {
            for (const x of leaves(hits[0])) {
              const table = this.rels.get(x.r)?.table;
              if (table) this.used.add(table + "." + x.c);
            }
            if (!away) return hits[0];
            // A correlated value is fixed for each outer row.
            for (let o = scope; o !== s; o = o.outer) o.refs?.push(...leaves(hits[0]));
            return { k: "outer", c: e.c };
          }
        }
        return refuse("Check column " + (e.t ? e.t + "." : "") + e.c + ". It does not exist.");
      }
      case "bin": return { ...e, l: go(e.l), r: go(e.r) };
      case "un": case "cast": case "null": return { ...e, e: go(e.e) };
      case "between": return { ...e, e: go(e.e), lo: go(e.lo), hi: go(e.hi) };
      case "like": return { ...e, e: go(e.e), p: go(e.p) };
      case "case": return { ...e, base: go(e.base), whens: e.whens.map((w) => w.map(go)), other: go(e.other) };
      case "fn": {
        const over = e.over && { ...e.over, partition: e.over.partition?.map(go), order: e.over.order?.map(go) };
        return { ...e, args: e.args.map(go), filter: go(e.filter), over };
      }
      case "in": case "sub": case "exists": {
        if (!e.q) return { ...e, e: go(e.e), list: e.list.map(go) };
        const refs = [], first = this.scopes.length;
        const inner = this.query(e.q, scope.ctes || new Map(), { alias: new Map(), rels: [], refs, outer: scope });
        this.inside.set(refs, this.scopes.slice(first));
        const { q, ...rest } = e;
        return { ...rest, e: go(e.e), refs, id: e.k === "sub" ? inner.name : undefined };
      }
      default: return e;
    }
  }
  core(s, ctes, outer, order) {
    const scope = { alias: new Map(), rels: [], eqs: [], safe: {}, byId: new Map(), shared: new Set(), absent: new Set(), grouped: [], ctes, outer, joins: [], where: [], having: [], parts: [] };
    this.scopes.push(scope);
    for (const src of s.from) {
      const first = this.scopes.length, got = this.source(src, ctes, outer);
      const added = new Set(), join = { left: !!src.left, ids: added, on: [], scopes: this.scopes.slice(first) };
      scope.joins.push(join);
      let columns;
      if (got.merge) {
        got.scope.merged = true;
        scope.parts.push(got.scope);
        for (const r of got.scope.rels) {
          scope.rels.push(r);
          scope.byId.set(r.id, r);
          added.add(r.id);
        }
        scope.eqs.push(...got.scope.eqs);
        columns = got.out;
      } else {
        const rel = { ...got, id: ++this.next, name: got.table || src.as || got.name };
        scope.rels.push(rel);
        scope.byId.set(rel.id, rel);
        this.rels.set(rel.id, rel);
        added.add(rel.id);
        columns = new Map([...rel.cols].map((c) => [c, { k: "base", r: rel.id, c }]));
      }
      const as = src.as || "subquery " + scope.alias.size;
      if (scope.alias.has(as)) refuse("Use a different alias for each table.");
      const only = src.left ? added : null;
      for (const c of src.using || []) {
        const l = this.resolve({ k: "col", c }, scope);
        const r = columns.get(c) || refuse("Check column " + c + ". It does not exist.");
        join.on.push({ k: "bin", op: "=", l, r });
        scope.eqs.push({ l, r, only });
        scope.shared.add(as + "." + c);
      }
      scope.alias.set(as, columns);
      for (const c of conjuncts(src.on)) {
        const e = this.resolve(c, scope);
        noTotal(e, scope);
        join.on.push(e);
        if (e.k === "bin" && ["=", "is"].includes(e.op)) scope.eqs.push({ l: e.l, r: e.r, only });
      }
    }
    const out = new Map(), aliases = new Map();
    const column = (name, value) => {
      let key = name || "column " + (out.size + 1);
      while (out.has(key)) key += " again";
      out.set(key, value);
    };
    for (const c of s.cols) {
      if (!c.star) {
        const value = this.resolve(c.e, scope);
        if (c.as) aliases.set(c.as, value);
        column(c.as, value);
        continue;
      }
      if (c.t && !scope.alias.has(c.t)) refuse("Check table alias " + c.t + ".");
      for (const [as, cols] of scope.alias)
        if (!c.t || c.t === as) for (const [k, v] of cols) if (c.t || !scope.shared.has(as + "." + k)) column(k, v);
    }
    scope.output = aliases;
    // SQLite lets WHERE use an output name.
    for (const c of conjuncts(s.where)) {
      const e = this.resolve(c, scope);
      noTotal(e, scope);
      scope.where.push(e);
      if (e.k === "bin" && ["=", "is"].includes(e.op)) scope.eqs.push({ l: e.l, r: e.r });
      // A LEFT JOIN kept only where nothing matched adds no rows.
      if (e.k === "null" && !e.no && e.e.k === "base" && scope.eqs.some((q) => q.only?.size === 1 && q.only.has(e.e.r) && ([q.l, q.r].some((x) => same(x, e.e)) || scope.byId.get(e.e.r).keys.some((k) => k.includes(e.e.c)))))
        scope.absent.add(e.e.r);
    }
    const positional = (e) => (e.k === "lit" && /^\d+$/.test(e.v) ? [...out.values()][e.v - 1] || refuse("Check GROUP BY position " + e.v + ".") : this.resolve(e, scope));
    const group = s.group.map(positional);
    const having = s.having && this.resolve(s.having, scope);
    scope.having.push(...conjuncts(having));
    const windows = s.windows.map((w) => ({ ...w, partition: w.partition.map((e) => this.resolve(e, scope)), order: w.order.map((e) => this.resolve(e, scope)) }));
    Object.assign(scope, { out, group, distinct: s.distinct, windows: new Map(windows.map((w) => [w.as, w])) });
    const extra = [having, ...order.map((e) => (e.k === "col" && !e.t && aliases.get(e.c)) || positional(e)), ...windows.flatMap((w) => [...w.partition, ...w.order])].filter(Boolean);
    const all = [...out.entries(), ...extra.map((e) => [null, e])];
    scope.grouped = group.filter((e) => e.k === "base").map((e) => e.r + "." + e.c);
    let grouped = group.length > 0;
    for (const [, e] of all) walk(e, (x) => void (isAggregate(x) && (grouped = true)));
    for (const [name, e] of all)
      walk(e, (x) => {
        if (x.k !== "fn" || !(isAggregate(x) || (x.over && additive.has(x.n)))) return;
        let nested = false;
        x.args.forEach((a) => walk(a, (y) => void (isAggregate(y) && (nested = true))));
        // A window over grouped rows sees each group once.
        if (x.over && (grouped || nested)) return;
        this.aggregate(x, scope, name);
      });
    const plain = { row: true, name: "a subquery", within: scope, out, cols: new Set(out.keys()) };
    if (grouped || s.distinct) {
      const identity = grouped ? group : [...out.values()];
      const keys = [];
      if (!identity.length) keys.push([]);
      const whole = identity.map((e) => [...out].find(([, v]) => same(v, e))?.[0]);
      if (whole.every(Boolean)) keys.push(whole);
      // Grouping by an order number and its date is still one row per order.
      for (const rel of scope.rels)
        for (const k of rel.keys) {
          const names = k.map((c) => [...out].find(([, v]) => v.k === "base" && v.r === rel.id && v.c === c)?.[0]);
          const known = reach(scope, [], k.map((c) => rel.id + "." + c));
          if (names.every(Boolean) && identity.every(known.fixed)) keys.push(names);
        }
      if (s.distinct && grouped) keys.push([...out.keys()]);
      // An order total listed once per ship mode repeats. MAX or MIN per group is the way to carry it over.
      const spread = new Map(), byGroup = reach(scope, [], scope.grouped);
      const perKey = grouped && scope.rels.some((r) => r.table && grainOf(scope).includes(r) && r.keys.some((k) => k.length === group.length && k.every((c) => scope.grouped.includes(r.id + "." + c))));
      for (const [name, v] of out) {
        let own = false, from = null;
        const cols = [];
        walk(v, (x) => {
          if (x.over) {
            // A window total is the same on every row of its partition.
            if (additive.has(x.n) && !x.over.order?.length && !x.over.named) from = reach(scope, [], (x.over.partition || []).flatMap(leaves).map((c) => c.r + "." + c.c));
            else own = true;
            return false;
          }
          if (isAggregate(x)) {
            const inner = x.args.flatMap(leaves);
            // MAX of a value that the group already fixes only carries it over.
            if (["min", "max"].includes(x.n) && !perKey && inner.length && inner.every(byGroup.fixed)) cols.push(...inner);
            else own = true;
            return false;
          }
          if (x.k === "base") cols.push(x);
        });
        if (own || (!cols.length && !from)) continue;
        from = cols.length ? origin(scope, cols) : from;
        if (!identity.every((e) => from.fixed(e) || (leaves(e).length === 0 && !isTotal(e)))) spread.set(name, [...out].filter(([, w]) => !isTotal(w) && from.fixed(w)).map(([n]) => n).concat(name));
      }
      return { ...plain, keys, spread };
    }
    if (!scope.rels.length) return { ...plain, keys: [[]] };
    return { merge: true, scope, out };
  }
  aggregate(fn, scope, name) {
    if (!additive.has(fn.n)) return;
    const [value] = fn.args;
    if (fn.distinct) {
      if (["count", "group_concat", "string_agg"].includes(fn.n)) return;
      refuse("Use a subquery with one row per item before " + fn.n.toUpperCase() + ". DISTINCT drops equal values that belong to different rows.");
    }
    const grain = grainOf(scope);
    const counts = fn.star || (value && terms(value).every((t) => !t.length));
    if (counts) {
      if (!scope.rels.length) return;
      if (!grain.length && !(value && leaves(value).some((c) => safeFrom(scope, c.r))))
        refuse("Check the joins. " + this.names(scope) + " repeat each other's rows, so this count could be too high. Join on every key column, count a key column of the table you mean, or total one table first in a CTE.");
      const words = name && fn.n !== "avg" ? counted(name) : [];
      const ownRow = words.some((w) => rowWords.has(w) || grain.some((r) => r.table && singular(r.table) === w));
      const named = !ownRow && scope.rels.filter((r) => r.table && !scope.absent.has(r.id) && words.includes(singular(r.table)));
      if (named?.length && !named.some((r) => grain.includes(r)))
        refuse("Check the count called " + name + ". The join repeats each row of " + named[0].table + ". If one joined row is what you count, rename the measure to say so, such as deliveries or results. To count " + named[0].table + ", use COUNT(DISTINCT) with its key.");
      return;
    }
    const bad = repeated(scope, value);
    walk(value, (x) => void (x.over && additive.has(x.n) && !x.over.order?.length && refuse("Check the total of a window total. It repeats on every row of its partition. Use GROUP BY in a CTE instead.")));
    if (!bad || ((fn.n === "avg" || isDate(value)) && perRow(scope, value))) return;
    const per = fn.n === "avg" && namedPer(scope, value, name);
    if (per) {
      // The receipt compares the name with the question. Where no group holds a row twice, both readings agree.
      const { table } = scope.byId.get(bad.r), same = reach(scope, [], scope.grouped).fixed(value) || reach(scope, [bad.r], scope.grouped).whole;
      this.weighted.push({ at: fn.at, row: per.table, repeats: table, column: table + "." + bad.c, same });
      return;
    }
    const table = this.describe(scope, bad.r), row = grain[0]?.table;
    refuse(
      "Check the joins. A row of " + table + " can repeat, so " + fn.n.toUpperCase() + " of " + bad.c + " would count it more than once. Join on every key column, " +
        (fn.n === "count" ? "use COUNT(DISTINCT), " : "") + "or total one table first in a CTE." +
        (!row ? "" : fn.n === "avg" ? " If the question wants the average per " + lastWord(row) + ", name the measure average_" + bad.c + "_per_" + lastWord(row) + ". Otherwise count each row of " + table + " once."
          : " If it should count once per row of " + row + ", first select MAX(" + bad.c + ") grouped by the key of " + row + "."),
    );
  }
  names(scope) {
    return [...new Set(scope.rels.map((r) => r.name))].slice(0, 4).join(" and ");
  }
}

const types = { float: "real", double: "real", "double precision": "real", int: "integer" };
/** Rounding a finished measure for display to two or more decimals does not change its formula. */
const shown = (e) => (e?.k === "fn" && e.n === "round" && e.args[1]?.k === "lit" && Number(e.args[1].v) >= 2 ? e.args[0] : e);
/** One spelling for formulas that mean the same thing. `total` is set inside an aggregate. */
function canonical(e, scope, total = false) {
  const go = (x) => canonical(x, scope, total || (e.k === "fn" && !e.over && isAggregate(e)));
  switch (e?.k) {
    case "base": {
      const rel = scope.byId.get(e.r);
      if (rel.table) return (total && rel.partial ? "?" : "") + rel.table + "." + e.c;
      // Grouping or DISTINCT may have dropped or changed rows before this total.
      if (total) return "?" + e.r + "." + e.c;
      const from = rel.out?.get(e.c);
      return from && rel.within ? canonical(from, rel.within) : "?" + e.r + "." + e.c;
    }
    case "bin": {
      const l = go(e.l), r = go(e.r);
      if (["+", "*", "=", "and", "or"].includes(e.op)) return "(" + [l, r].sort().join(e.op) + ")";
      if (e.op === ">" || e.op === ">=") return "(" + r + (e.op === ">" ? "<" : "<=") + l + ")";
      return "(" + l + e.op + r + ")";
    }
    case "un": return "(" + e.op + go(e.e) + ")";
    case "cast": return "cast(" + go(e.e) + " as " + (types[e.to] || e.to) + ")";
    case "lit": return e.v;
    case "null": return "(" + go(e.e) + (e.no ? " not" : "") + " null)";
    case "between": return "(" + go(e.e) + (e.no ? " not" : "") + " between " + go(e.lo) + " " + go(e.hi) + ")";
    case "case": return "case(" + [e.base ? go(e.base) : "", ...e.whens.flat().map(go), e.other ? go(e.other) : "null"].join(",") + ")";
    case "fn":
      if (e.over) return "window";
      if (e.n === "count" && !e.distinct && !e.filter) {
        const x = e.args[0], rel = x?.k === "base" && scope.byId.get(x.r);
        if (rel?.keys?.some((k) => k.includes(x.c)) && rel.table && !rel.partial) return "rows of " + rel.table;
        const grain = e.star && grainOf(scope).map((r) => !r.partial && r.table).filter(Boolean).sort();
        if (grain?.length) return "rows of " + grain[0];
      }
      return e.n + "(" + (e.distinct ? "distinct " : "") + (e.star ? "*" : e.args.map(go).join(",")) + ")" + (e.filter ? " where " + go(e.filter) : "");
    default: return "?" + (e?.k || "");
  }
}
/** Spell a formula the same way whatever aliases the query uses. `aliases` maps each alias to its table. */
export function spelling(model, aliases) {
  const checker = new Checker(model), byId = new Map(), alias = new Map();
  for (const [name, table] of aliases) {
    const t = checker.tables.get(table), id = byId.size + 1;
    byId.set(id, { table, keys: t.keys });
    alias.set(name, new Map([...t.cols].map((c) => [c, { k: "base", r: id, c }])));
  }
  const scope = { alias, rels: [], byId };
  return (e) => canonical(shown(checker.resolve(e, scope)), scope);
}
/** The reviewed formulas of a model, by canonical spelling. Throws when one names an unknown column. */
export function formulas(model) {
  const found = new Map(), tables = Object.keys(model.tables).map((t) => t.toLowerCase());
  const spelled = spelling(model, tables.map((t) => [t, t]));
  for (const [name, m] of Object.entries(model.metrics || {}))
    if (m?.sql)
      for (const sql of [m.sql, ...(m.same_as || [])])
        found.set(spelled(expression(sql)), name);
  return found;
}
/**
 * The output columns that hold a query's fields and measures. Names that the SQL does not return cannot describe it,
 * so its totals are then the measures.
 */
function projection(result, fields, measures) {
  const names = [...result.out.keys()];
  if (fields.length + measures.length && [...fields, ...measures].every((k) => names.includes(k.toLowerCase()))) return { fields, measures };
  const total = (e, scope) => {
    let found = false;
    walk(e, (x) => {
      const rel = x.k === "base" && scope?.byId.get(x.r);
      if (x.over || isAggregate(x) || (rel?.out && rel.within && total(rel.out.get(x.c), rel.within))) found = true;
    });
    return found;
  };
  const sums = names.filter((k) => total(result.out.get(k), result.scope || result.within));
  return { fields: names.filter((k) => !sums.includes(k)), measures: sums };
}
function reviewed(model, result, measures) {
  const known = formulas(model);
  const found = {};
  for (const key of measures) {
    let value = result.out.get(key.toLowerCase()), scope = result.scope || result.within;
    // Follow a column that is only passed along through CTEs.
    while (value?.k === "base" && scope) {
      const rel = scope.byId.get(value.r);
      if (rel.table || !rel.out || !rel.within) break;
      value = rel.out.get(value.c);
      scope = rel.within;
    }
    const name = value && scope && known.get(canonical(shown(value), scope));
    if (name) found[key] = name;
  }
  return found;
}
/** Throws when a query could double count. Returns the measures that use a reviewed formula unchanged, and what the query read. */
export function inspect(model, sql, measures = [], fields = []) {
  const checker = new Checker(model);
  const result = checker.query(parse(sql), new Map());
  const shape = projection(result, fields, measures);
  return { ...shape, reviewed: reviewed(model, result, shape.measures), read: checker };
}
