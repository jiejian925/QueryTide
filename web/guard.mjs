/*
 * Refuse queries whose joins repeat a row that is later added up.
 *
 * Every table lists its unique keys. An equality in a join or filter passes a known value from one
 * column to another. Starting from one row of table A, a table whose whole key becomes known can
 * match at most once. If every joined table is reached that way, a row of A is never repeated.
 * SUM, AVG and COUNT(column) are safe only when that holds for a table that supplies the value.
 */
import { parse, expression } from "./sql.mjs";

const additive = new Set(["sum", "avg", "total", "count", "group_concat", "string_agg"]);
const refuse = (message) => {
  throw Error(message);
};
const isAggregate = (e) =>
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
function walk(e, visit) {
  if (visit(e) === false) return;
  for (const x of children(e)) walk(x, visit);
}
const leaves = (e) => {
  const out = [];
  walk(e, (x) => void (x.k === "base" && out.push(x)));
  return out;
};
const conjuncts = (e) => (!e ? [] : e.k === "bin" && e.op === "and" ? [...conjuncts(e.l), ...conjuncts(e.r)] : [e]);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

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
function reach(scope, rows, columns = [], matched = true) {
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
  return { fixed, whole: scope.rels.every((r) => done.has(r.id)) };
}
const safeFrom = (scope, id, matched = true) => (scope.safe[id + ":" + matched] ??= reach(scope, [id], [], matched).whole);
/** Tables with exactly one output row for each of their rows. */
const grainOf = (scope) => scope.rels.filter((r) => safeFrom(scope, r.id, false));
/** Undefined when the value is counted once. Otherwise the table whose rows repeat. */
function repeated(scope, value) {
  for (const cols of terms(value)) {
    const bad = cols.find((c) => scope.byId.get(c.r)?.taint?.has(c.c));
    if (bad) return bad;
    if (cols.length && !cols.some((c) => safeFrom(scope, c.r))) return cols[0];
  }
}

class Checker {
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
    const parts = q.cores.map((c, i) => this.core(c, scope, outer, i === 0 && q.cores.length === 1 ? q.order : []));
    if (q.limit) this.resolve(q.limit, { alias: new Map(), rels: [], outer });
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
      };
    };
    if (parts.length > 1) {
      const cols = [...out.out.keys()], taint = new Set();
      for (const p of parts) {
        const values = [...p.out.values()];
        if (values.length !== cols.length) refuse("Use matching columns in each UNION branch.");
        if (p.merge) values.forEach((v, i) => repeated(p.scope, v) && taint.add(cols[i]));
      }
      out = { row: true, name: "a combined result", out: out.out, cols: new Set(cols), taint, keys: q.ops.at(-1) === "all" ? [] : [cols] };
    } else if (q.limit?.v === "1") {
      out = { row: true, name: "a single row", out: out.out, within: out.scope || out.within, cols: new Set(out.out.keys()), keys: [[]] };
    }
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
        const refs = [];
        const inner = this.query(e.q, scope.ctes || new Map(), { alias: new Map(), rels: [], refs, outer: scope });
        const { q, ...rest } = e;
        return { ...rest, e: go(e.e), refs, id: e.k === "sub" ? inner.name : undefined };
      }
      default: return e;
    }
  }
  core(s, ctes, outer, order) {
    const scope = { alias: new Map(), rels: [], eqs: [], safe: {}, byId: new Map(), shared: new Set(), ctes, outer };
    for (const src of s.from) {
      const got = this.source(src, ctes, outer);
      const added = new Set();
      let columns;
      if (got.merge) {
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
        added.add(rel.id);
        columns = new Map([...rel.cols].map((c) => [c, { k: "base", r: rel.id, c }]));
      }
      const as = src.as || "subquery " + scope.alias.size;
      if (scope.alias.has(as)) refuse("Use a different alias for each table.");
      const only = src.left ? added : null;
      for (const c of src.using || []) {
        const l = this.resolve({ k: "col", c }, scope);
        const r = columns.get(c) || refuse("Check column " + c + ". It does not exist.");
        scope.eqs.push({ l, r, only });
        scope.shared.add(as + "." + c);
      }
      scope.alias.set(as, columns);
      for (const c of conjuncts(src.on)) {
        const e = this.resolve(c, scope);
        if (e.k === "bin" && ["=", "is"].includes(e.op)) scope.eqs.push({ l: e.l, r: e.r, only });
      }
    }
    for (const c of conjuncts(s.where)) {
      const e = this.resolve(c, scope);
      walk(e, (x) => isAggregate(x) && refuse("Use HAVING to filter a total."));
      if (e.k === "bin" && ["=", "is"].includes(e.op)) scope.eqs.push({ l: e.l, r: e.r });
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
    const positional = (e) => (e.k === "lit" && /^\d+$/.test(e.v) ? [...out.values()][e.v - 1] || refuse("Check GROUP BY position " + e.v + ".") : this.resolve(e, scope));
    const group = s.group.map(positional);
    const extra = [s.having && this.resolve(s.having, scope), ...order.map((e) => (e.k === "col" && !e.t && aliases.get(e.c)) || positional(e)), ...s.windows.flatMap((w) => [...w.partition, ...w.order]).map((e) => this.resolve(e, scope))].filter(Boolean);
    const all = [...out.entries(), ...extra.map((e) => [null, e])];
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
      return { ...plain, keys };
    }
    if (!scope.rels.length) return { ...plain, keys: [[]] };
    return { merge: true, scope, out };
  }
  aggregate(fn, scope, name) {
    if (!additive.has(fn.n)) return;
    const [value] = fn.args;
    if (fn.distinct) {
      if (fn.n === "count") return;
      refuse("Use a subquery with one row per item before " + fn.n.toUpperCase() + ". DISTINCT drops equal values that belong to different rows.");
    }
    const grain = grainOf(scope);
    const counts = fn.star || (value && terms(value).every((t) => !t.length));
    if (counts) {
      if (!scope.rels.length) return;
      if (!grain.length && !(value && leaves(value).some((c) => safeFrom(scope, c.r))))
        refuse("Check the joins. " + this.names(scope) + " repeat each other's rows, so this count could be too high. Join on every key column, count a key column of the table you mean, or total one table first in a CTE.");
      const named = name && scope.rels.filter((r) => r.table === name);
      if (named?.length && !named.some((r) => grain.includes(r)))
        refuse("Check the count called " + name + ". The join repeats each row of " + name + ". Use COUNT(DISTINCT) with its key.");
      return;
    }
    const bad = repeated(scope, value);
    if (!bad) return;
    const table = this.describe(scope, bad.r);
    refuse(
      "Check the joins. A row of " + table + " can repeat, so " + fn.n.toUpperCase() + " of " + bad.c + " would count it more than once. Join on every key column, " +
        (fn.n === "count" ? "use COUNT(DISTINCT), " : "") + "or total one table first in a CTE." +
        (grain[0]?.table ? " If it should count once per row of " + grain[0].table + ", first select MAX(" + bad.c + ") grouped by the key of " + grain[0].table + "." : ""),
    );
  }
  names(scope) {
    return [...new Set(scope.rels.map((r) => r.name))].slice(0, 4).join(" and ");
  }
}

/** One spelling for formulas that mean the same thing. */
function canonical(e, scope) {
  const go = (x) => canonical(x, scope);
  switch (e?.k) {
    case "base": {
      const rel = scope.byId.get(e.r);
      if (rel.table) return rel.table + "." + e.c;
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
    case "cast": return "cast(" + go(e.e) + ")";
    case "lit": return e.v;
    case "null": return "(" + go(e.e) + (e.no ? " not" : "") + " null)";
    case "between": return "(" + go(e.e) + (e.no ? " not" : "") + " between " + go(e.lo) + " " + go(e.hi) + ")";
    case "case": return "case(" + [e.base ? go(e.base) : "", ...e.whens.flat().map(go), e.other ? go(e.other) : "null"].join(",") + ")";
    case "fn":
      if (e.n === "round") return go(e.args[0]);
      if (e.over) return "window";
      if (e.n === "count" && !e.distinct && !e.filter) {
        const x = e.args[0], rel = x?.k === "base" && scope.byId.get(x.r);
        if (rel?.keys?.some((k) => k.includes(x.c)) && rel.table) return "rows of " + rel.table;
        const grain = e.star && grainOf(scope).map((r) => r.table).filter(Boolean).sort();
        if (grain?.length) return "rows of " + grain[0];
      }
      return e.n + "(" + (e.distinct ? "distinct " : "") + (e.star ? "*" : e.args.map(go).join(",")) + ")" + (e.filter ? " where " + go(e.filter) : "");
    default: return "?" + (e?.k || "");
  }
}
/** The reviewed formulas of a model, by canonical spelling. Throws when one names an unknown column. */
export function formulas(model) {
  const checker = new Checker(model), found = new Map();
  const byId = new Map(), alias = new Map();
  for (const [table, t] of checker.tables) {
    const id = byId.size + 1;
    byId.set(id, { table, keys: t.keys });
    alias.set(table, new Map([...t.cols].map((c) => [c, { k: "base", r: id, c }])));
  }
  const scope = { alias, rels: [], byId };
  for (const [name, m] of Object.entries(model.metrics || {}))
    if (m?.sql)
      for (const sql of [m.sql, ...(m.same_as || [])])
        found.set(canonical(checker.resolve(expression(sql), scope), scope), name);
  return found;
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
    const name = value && scope && known.get(canonical(value, scope));
    if (name) found[key] = name;
  }
  return found;
}
/** Throws when a query could double count. Returns the measures that use a reviewed formula unchanged. */
export function inspect(model, sql, measures = []) {
  const checker = new Checker(model);
  const result = checker.query(parse(sql), new Map());
  return { reviewed: reviewed(model, result, measures) };
}
