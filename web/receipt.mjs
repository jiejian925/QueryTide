/*
 * The receipt of an answer: which measure, date, period, filters, grouping and tables the query used, and where
 * that differs from the question.
 *
 * Code compares five things: something named in the question but missing from the query, a filter nobody asked for,
 * another date column than the measure's own, an incomplete period, and averages or distinct counts combined again.
 * It reads words, not meaning. A mismatch is a reason to look, and no mismatch is not a proof.
 */
import { conjuncts, isAggregate, leaves, reach, singular, walk } from "./guard.mjs";
import { expression } from "./sql.mjs";
import { asked, calendar, describe, each, passing, possible, unknown } from "./period.mjs";
import { ordinary, amounts, drawing } from "./words.mjs";

const flat = (text) => String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘]/g, "'").replace(/([a-z])'(?!s\b)([a-z])/gi, "$1$2").replace(/&/g, " and ");
/** One spelling for the forms of a word: orders and ordered both give "order". */
export function stem(word) {
  let w = word.toLowerCase();
  if (/^\d+$/.test(w)) return w;
  w = singular(w.replace(/(ss|us|is)$/, "$1_")).replace("_", "");
  if (w.length > 5) w = w.replace(/(?<=[a-z]{4})ness$/, "").replace(/(?<=[a-z]{4})est$/, "").replace(/(?<=[a-z]{3})(ing|ed)$/, "");
  else if (w.length === 5) w = w.replace(/(?<=[a-z]{3})ed$/, "");
  w = w.replace(/([^aeiouls])\1$/, "$1");
  return w.length > 3 ? w.replace(/e$/, "") : w;
}
const tokens = (text) =>
  [...flat(text).matchAll(/[a-z]+|\d[\d,]*(?:\.\d+)?/gi)].map((m) => ({ raw: m[0], w: stem(m[0]), at: m.index, end: m.index + m[0].length }))
    .filter((t) => !(t.raw === "s" && flat(text)[t.at - 1] === "'"));
const stems = (text) => tokens(text).map((t) => t.w);
const plainly = new Set(ordinary), general = new Map();
for (const w of ordinary) general.set(stem(w), [...(general.get(stem(w)) || []), w]);
/** "asked" is a form of "ask". "Rating" is no form of "rate", nor a name such as "United" of "unit". */
const everyday = (t) => {
  const raw = t.raw.toLowerCase();
  return plainly.has(raw) || ((t.at === 0 || !/^[A-Z]/.test(t.raw)) && !!general.get(t.w)?.some((w) => raw.startsWith(w)));
};
/** l_shipmode, positionNumber and races_race_results as words. */
const split = (name) => name.replace(/^[a-z]{1,2}_/, "").replace(/([a-z])([A-Z\d])/g, "$1 $2").replaceAll("_", " ");
const hollow = new Set(["id", "key", "name", "code", "number", "total", "best", "text", "rownames", "full", "display"]);

/** The everyday words of a model, each with the tables and columns it can mean. */
const dictionaries = new WeakMap();
function dictionary(model) {
  if (dictionaries.has(model)) return dictionaries.get(model);
  const means = new Map(), label = new Map(), scope = model.scope || {};
  const all = Object.entries(model.tables).flatMap(([t, cols]) => cols.map((c) => [t.toLowerCase(), c.toLowerCase(), c]));
  const add = (text, key) => {
    for (const w of stems(text)) means.set(w, (means.get(w) || new Set()).add(key));
  };
  for (const t of Object.keys(model.tables)) for (const w of split(t).split(" ")) if (!hollow.has(w)) add(w, t.toLowerCase());
  for (const [t, c, name] of all) {
    for (const w of split(name).toLowerCase().split(" ")) if (!hollow.has(w) && w.length > 2) add(w, t + "." + c);
    if (!label.has(t + "." + c)) label.set(t + "." + c, split(name).toLowerCase());
  }
  const anywhere = new Set((scope.words?.any || []).flatMap(stems)), lacks = new Set((scope.words?.lacks || []).flatMap(stems));
  for (const [key, list] of Object.entries(scope.words || {})) {
    if (["any", "lacks"].includes(key)) continue;
    const [t, c] = key.toLowerCase().split(".");
    const keys = !c ? [t] : all.filter((x) => x[1] === c && (t === "*" || t === x[0])).map((x) => x[0] + "." + x[1]);
    for (const k of keys) {
      if (c) label.set(k, list[0]);
      for (const text of list) add(text, k);
    }
  }
  const dates = Object.entries(scope.dates || {}).map(([name, d]) => {
    const columns = new Map();
    for (const part of ["day", "year", "month", "monthday"])
      for (const ref of d[part] || []) {
        const [t, c] = ref.toLowerCase().split(".");
        for (const x of all) if (x[1] === c && (t === "*" || t === x[0])) columns.set(x[0] + "." + x[1], part);
      }
    for (const text of [name, ...(d.words || [])]) for (const key of columns.keys()) add(text, key);
    return { name, columns, words: d.words || [], days: calendar(d.from || model.coverage[0], d.through || model.coverage[1]) };
  });
  const values = Object.entries(scope.values || {}).flatMap(([key, list]) => list.map((v) => ({ key: key.toLowerCase(), spellings: [v].flat().map(String) })));
  const parts = new Set(), filters = new Set(), defines = new Map();
  // A test inside a reviewed formula, such as a delay of at least 15 minutes, belongs to the measure.
  for (const m of Object.values(model.metrics || {}))
    if (m?.sql) for (const sql of [m.sql, ...(m.same_as || [])]) walk(expression(sql), (e) => {
      if (!isTest(e)) return;
      const sign = signature(e, raw);
      parts.add(sign);
      if (m.date) defines.set(sign, (defines.get(sign) || new Set()).add(m.date));
      const lits = [e.r, e.lo, e.hi].filter((x) => x?.k === "lit").map((x) => bare(x.v));
      walk(e, (x) => void (x.k === "col" && lits.forEach((v) => parts.add(raw(x) + "#" + v))));
    });
  for (const sql of scope.filters || []) filters.add(signature(expression(sql), raw));
  const out = { anywhere, lacks, means, label, dates, values, parts, filters, defines, numbers: scope.numbers || {}, roles: scope.roles || {}, sides: Object.fromEntries(Object.entries(scope.sides || {}).map(([k, v]) => [k.toLowerCase(), v])) };
  dictionaries.set(model, out);
  return out;
}
const raw = (e) => e.t + "." + e.c;

/** Every spelling a stored name has, so that DL, "Delta" and "Delta Air Lines Inc." are one thing. */
const indexes = new WeakMap();
function spellings(names) {
  if (!indexes.has(names)) {
    const by = new Map();
    for (const entry of names) for (const s of entry) by.set(flat(s).toLowerCase(), [...(by.get(flat(s).toLowerCase()) || []), entry]);
    indexes.set(names, by);
  }
  return indexes.get(names);
}

const comparisons = new Set(["=", "!=", "is", "<", "<=", ">", ">="]);
const isTest = (e) => (e.k === "bin" && comparisons.has(e.op)) || ["between", "in", "like", "null"].includes(e.k);
const strip = (e) => {
  while (e && (e.k === "cast" || (e.k === "fn" && !e.over && ["coalesce", "ifnull", "round", "lower", "upper", "trim", "nullif"].includes(e.n)))) e = e.k === "cast" ? e.e : e.args[0];
  return e;
};
const bare = (v) => (v.startsWith("'") ? v.slice(1, -1).replaceAll("''", "'") : v);
/** One spelling for tests that mean the same thing. `args` are the bound parameters. */
function signature(e, name, args = []) {
  const lit = (v) => "#" + (typeof v === "number" || (String(v).trim() && Number.isFinite(+v)) ? +v : v);
  const go = (x) => {
    x = strip(x);
    switch (x?.k) {
      case "lit": return lit(bare(x.v));
      case "param": return lit(args[x.arg]);
      case "col": case "base": return name(x);
      case "bin": return x.op === ">" ? "(" + go(x.r) + "<" + go(x.l) + ")" : x.op === ">=" ? "(" + go(x.r) + "<=" + go(x.l) + ")" : ["=", "is"].includes(x.op) ? "(" + [go(x.l), go(x.r)].sort().join("=") + ")" : "(" + go(x.l) + x.op + go(x.r) + ")";
      case "in": if (x.list?.length === 1) return go({ k: "bin", op: x.no ? "!=" : "=", l: x.e, r: x.list[0] });
        return "(" + go(x.e) + (x.no ? "!" : "") + " in " + (x.list || []).map(go).sort().join() + (x.list ? "" : "?") + ")";
      case "between": return "(" + go(x.e) + (x.no ? "!" : "") + " in " + go(x.lo) + ".." + go(x.hi) + ")";
      case "fn": return x.n + "(" + (x.distinct ? "distinct " : "") + x.args.map(go).join() + ")" + (x.filter ? "if" + go(x.filter) : "");
      case "case": return "case(" + [x.base, ...x.whens.flat(), x.other].map((y) => (y ? go(y) : "")).join() + ")";
      default: return x?.k + (x?.no ? "!" : "") + (x?.e ? go(x.e) : "");
    }
  };
  return go(e);
}

/** Whether a function adds up rows, also as a window, unlike a rank or the value of the row before. */
const adds = (e) => isAggregate(e.over ? { ...e, over: undefined } : e);
/** An expression with a plain value in place of each total inside it. */
const outside = (e) => (Array.isArray(e) ? e.map(outside) : !e || typeof e !== "object" ? e : isAggregate(e) ? { k: "lit", v: "1" } : Object.fromEntries(Object.entries(e).map(([k, v]) => [k, k === "refs" ? v : outside(v)])));
const isRule = (e) => !!e && (isTest(e) || (e.k === "bin" && ["and", "or"].includes(e.op)) || (e.k === "un" && e.op === "not") || e.k === "exists");
const opposite = { "=": "!=", is: "!=", "!=": "=", "<": ">=", "<=": ">", ">": "<=", ">=": "<" };
/** A rule without NOT, so that each test in it says which rows stay. NOT (a AND b) is (NOT a) OR (NOT b). */
function settle(e, no = false) {
  if (e.k === "un" && e.op === "not") return settle(e.e, !no);
  if (e.k === "bin" && ["and", "or"].includes(e.op)) return { k: "bin", op: (e.op === "and") !== no ? "and" : "or", l: settle(e.l, no), r: settle(e.r, no) };
  if (e.k === "fn" && ["coalesce", "ifnull"].includes(e.n) && !no && isRule(e.args[0]) && e.args[1]?.v === "0") return settle(e.args[0]);
  if (e.k === "bin" && ["=", "is", "!="].includes(e.op)) {
    // (month = 7) = 0
    const [rule, flag] = isRule(e.l) ? [e.l, e.r] : [e.r, e.l];
    if (isRule(rule) && ["0", "1"].includes(flag.v)) return settle(rule, no !== ((flag.v === "0") === (e.op !== "!=")));
  }
  if (!no) return e;
  if (e.k === "bin" && opposite[e.op]) return { ...e, op: opposite[e.op] };
  if (["between", "in", "like", "null", "exists"].includes(e.k)) return { ...e, no: !e.no };
  return { k: "un", op: "not", e };
}
const parts = (e, op) => (e.k === "bin" && e.op === op ? [...parts(e.l, op), ...parts(e.r, op)] : [e]);
const nothing = (e) => !e || (e.k === "lit" && ["0", "null"].includes(e.v));
/** The rules inside a total that decide which rows it counts. */
function choosing(e) {
  const out = [];
  const arms = (whens, other) => {
    for (const [c, v] of whens) {
      out.push(settle(c, nothing(v) && !nothing(other)));
      out.push(...choosing(v));
    }
    if (other) out.push(...choosing(other));
  };
  walk(e, (x) => {
    if (isRule(x)) return void out.push(settle(x)) || false;
    if (x.k === "case") return void arms(x.whens.map(([c, v]) => [x.base ? { k: "bin", op: "=", l: x.base, r: c } : c, v]), x.other) || false;
    if (x.k === "fn" && x.n === "iif") return void arms([[x.args[0], x.args[1]]], x.args[2]) || false;
  });
  return out;
}
/** The tables whose row must exist for a rule to hold or a value to count. COALESCE and IS NULL also accept a missing row. */
function needs(e) {
  if (e.k === "bin" && ["and", "or"].includes(e.op)) {
    const l = needs(e.l), r = needs(e.r);
    return e.op === "and" ? new Set([...l, ...r]) : new Set([...l].filter((x) => r.has(x)));
  }
  const out = new Set();
  walk(e, (x) => {
    if (x.k === "base") out.add(x.r);
    if ((x.k === "null" && !x.no) || (x.k === "fn" && ["coalesce", "ifnull"].includes(x.n)) || x.k === "case") return false;
  });
  return out;
}

const shares = /\b(share|percent\w*|fraction|proportion|ratio|part)\b/i;
const say = (list) => new Intl.ListFormat("en").format(list);
const quoted = (v) => (typeof v === "number" || /^-?[\d.]+$/.test(v) ? String(v) : "“" + v + "”");

class Reading {
  constructor(q, model, names, args, read) {
    this.model = model;
    this.names = names;
    this.args = args;
    this.read = read;
    this.words = dictionary(model);
    this.tables = new Set([...read.rels.values()].map((r) => r.table).filter(Boolean));
    this.used = read.used;
    this.scopes = read.scopes;
    this.name = (e) => (e.k === "base" ? this.column(e) || "computed" : e.t + "." + e.c);
    this.either = /\b(or|either|any of)\b/i.test(q.text);
    this.tests = [];
    // Rules that choose rows, and totals that choose their own rows. Both keep their AND and OR.
    this.rules = [];
    this.totals = [];
    // The queries that hold a total, by its place in the SQL.
    this.holds = new Map();
    this.leaves = new Map();
    this.optional = new Set();
    // Rows found by a subquery under NOT IN, NOT EXISTS or EXCEPT are the ones left out.
    this.gone = [...read.removed];
    for (const s of this.scopes) for (const j of s.joins) if (j.left && !this.required(s, j)) j.scopes.forEach((x) => this.optional.add(x));
    for (const s of this.scopes) {
      for (const j of s.joins) {
        const lost = [...j.ids].some((id) => s.absent.has(id));
        for (const e of j.on) this.rule(e, s, { optional: j.left && !lost && !this.required(s, j), gone: lost });
      }
      for (const e of [...s.where, ...s.having]) this.rule(e, s, {});
      // A CASE around the whole output only names groups. Inside a total it decides which rows count.
      const total = (x) => {
        if (x.k !== "fn" || !(isAggregate(x) || x.over)) return;
        this.holds.set(x.at, [...(this.holds.get(x.at) || []), s]);
        const from = this.tests.length;
        // SUM(COUNT(*)) OVER () adds up counts, and each of those has its own rules.
        for (const tree of [...x.args.map(outside).flatMap(choosing), ...(x.filter ? [settle(x.filter)] : [])]) this.collect(this.full(tree), s, "measure", {});
        if (this.tests.length > from) this.totals.push({ fn: this.full(x), at: x.at, scope: s, tests: this.tests.slice(from) });
        for (const t of this.tests.slice(from)) t.reads = leaves(x);
        x.args.forEach((a) => walk(a, total));
        return false;
      };
      for (const e of s.out?.values() || []) walk(e, total);
    }
    this.share = shares.test(q.text);
    this.comparing = q.period.comparing;
    this.both = this.comparing || q.contrast || /\b(overall|total|whole|entire|full|all)\b/i.test(q.text);
    // Only these questions want a total that grows, or that reaches back, along its ORDER BY.
    this.running = /\b(running (?!late|behind|over)|rolling|moving|trailing|cumulat\w*|accumulat\w*|progressive|pareto|so far|to[ -]date|ytd|smoothed|(up to|after|through|until) (and including )?(each|every)|(by|through|until) the end of each|(last|past|previous|prior|preceding) \w+ (day|week|month|quarter|year)s|(\d+|two|three|four|five|six|seven|twelve|thirty)[- ](day|week|month|quarter|year) (average|mean|total|sum)s?)\b/i.test(q.text);
    this.averages = /\b(average|mean|typical|usual|normal)/i.test(q.text);
    this.picking = new Set();
    this.nest();
    for (const t of this.tests) t.pick = !t.total && (this.mates(t) ? "picks" : this.picks(t) || (this.shows(t) && "shows"));
  }
  /** Where each inner query stands: the query around it, and the columns that link the two. */
  nest() {
    this.around = new Map();
    const put = (list, link) => {
      for (const x of list) if (!(this.around.get(x)?.size <= list.length)) this.around.set(x, { ...link, size: list.length });
    };
    for (const s of this.scopes) {
      for (const j of s.joins) {
        const pairs = [];
        for (const { l, r } of this.home(s).eqs)
          for (const [a, b] of [[l, r], [r, l]]) if (a.k === "base" && j.ids.has(a.r)) pairs.push([[...(this.read.rels.get(a.r)?.out?.keys() || [])].indexOf(a.c), leaves(b)]);
        put(j.scopes, { scope: s, pairs, ids: j.ids, no: [...j.ids].some((id) => s.absent.has(id)) });
      }
      const link = (e, shown) => {
        const add = (x, outer, no) => {
          const list = this.read.inside.get(x.refs);
          if (list && !this.around.has(list[0])) put(list, { scope: s, pairs: outer ? [[0, leaves(outer)]] : [], refs: x.refs, no, shown });
        };
        walk(e, (x) => {
          if (x.k === "bin" && ["=", "is", "!="].includes(x.op)) for (const [a, b] of [[x.l, x.r], [x.r, x.l]]) if (strip(a)?.k === "sub") add(strip(a), b, x.op === "!=");
          if (["sub", "exists", "in"].includes(x.k)) add(x, x.k === "in" && x.e, !!x.no);
        });
      };
      for (const e of [...s.where, ...s.having, ...s.joins.flatMap((j) => j.on)]) link(settle(e), false);
      for (const e of s.out?.values() || []) link(e, true);
    }
  }
  /** The query that holds the rows of a plain subquery, which the checks merge into it. */
  home(s) {
    while (s.merged) s = this.scopes.find((x) => x.parts.includes(s));
    return s;
  }
  /** A query with every step whose rows it reads. Subqueries in its rules are not among them. */
  under(s, out = new Set()) {
    if (!s || out.has(s)) return out;
    out.add(s);
    for (const x of [...s.parts, ...s.rels.map((x) => x.within)]) this.under(x, out);
    return out;
  }
  /** The stored tables that a table or a step reads. */
  stores(rel) {
    return rel.table ? [rel.table] : [...this.under(rel.within)].flatMap((s) => s.rels.map((x) => x.table)).filter(Boolean);
  }
  /** The links of a query. A constant such as month = 7 would count as fixed, but it says nothing about other rows. */
  linked(at) {
    return { ...at, eqs: at.eqs.filter(({ l, r }) => [l, r].every((x) => leaves(x).length || x.k === "outer")) };
  }
  /**
   * The totals inside an expression, each with the query whose rows it reads and the windows that add it up. A subquery
   * stands for its value.
   */
  totalsIn(e, windows = []) {
    const out = [];
    walk(e, (x) => {
      if (x.k === "sub") out.push(...[...(this.read.inside.get(x.refs)?.[0]?.out?.values() || [])].flatMap((v) => this.totalsIn(this.full(v), windows)));
      if (x.k !== "fn" || !adds(x)) return;
      const held = this.holds.get(x.at) || [], mine = x.over ? [...windows, ...held.map((scope) => ({ scope, ...this.frame(x, scope) }))] : windows;
      if (x.args.some(hasTotal)) out.push(...x.args.flatMap((a) => this.totalsIn(a, mine)));
      else out.push(...held.map((scope) => ({ fn: x, scope, windows: mine })));
      return false;
    });
    return out;
  }
  /** What divides the rows of a window, and what orders them when it adds them up step by step. A frame over the whole part does not. */
  frame({ over }, scope) {
    const base = scope.windows.get(over.named) || {};
    const partition = [...(base.partition || []), ...(over.partition || [])], fixed = this.settled(scope, partition);
    return { partition, order: base.whole || over.whole ? [] : [...(base.order || []), ...(over.order || [])].filter((e) => hasTotal(this.full(e)) || !fixed(e)) };
  }
  /**
   * Whether a rule limits the rows behind a total. A rule outside a window only chooses which of its finished values to
   * show, unless what divides the window fixes what it tests. A moving average may reach beyond the period on purpose.
   */
  bounds({ tests }, windows) {
    return windows.every(({ scope, partition, order }) => {
      const near = this.under(scope), fixed = this.settled(scope, partition);
      return tests.every((t) => {
        const at = this.home(t.scope);
        if (near.has(t.scope) || !this.under(at).has(scope)) return true;
        if (this.running && this.byDate(t) && order.some((e) => leaves(this.full(e)).some((c) => this.byDate({ cols: [c] })))) return true;
        // The airport that a later step joins to the partition.
        const known = partition.filter((e) => e.k === "base").map((e) => e.r + "." + e.c);
        for (const x of at.rels) if (x.within && this.under(x.within).has(scope)) for (const [name, v] of x.out) if (!hasTotal(this.full(v)) && fixed(v)) known.push(x.id + "." + name);
        const joined = reach(this.linked(at), [], known);
        // PARTITION BY the year fixes a rule on that year, though not each date in it.
        const held = (e) => (Array.isArray(e) ? e.every(held) : !e || typeof e !== "object" || (e.k === "base" ? fixed(e) || joined.fixed(e) : (e.k && leaves(e).length && fixed(e)) || Object.entries(e).every(([k, v]) => k === "refs" || held(v))));
        return held(t.e);
      });
    });
  }
  /** Whether a rule only chooses which finished window totals the result shows, so that rows outside it still count. */
  shows(t) {
    if (t.place !== "filter" || t.optional || t.nested || t.e.k === "null" || !t.cols.length || (!t.lits.length && t.e.op === "=")) return false;
    return [...this.outermost()].some((s) => {
      const { found, other, listed } = this.frames(s), held = found.map((w) => this.bounds({ tests: [t] }, [w]));
      if (listed || !found.length) return false;
      // A share, or a value beside the average, sets a limited total against a wider one.
      return this.both || this.share || (other && this.averages) ? !other && !held.includes(true) : held.includes(false);
    });
  }
  /** The queries whose rows are the result itself. */
  outermost() {
    const inner = new Set(this.scopes.flatMap((s) => [...s.parts, ...s.rels.map((x) => x.within).filter(Boolean), ...s.joins.flatMap((j) => j.scopes)]));
    return new Set(this.scopes.filter((s) => !inner.has(s) && !s.outer));
  }
  /**
   * What a total measures: the value it adds up and the rules that choose its rows, except those that `skip` names.
   * Late flights of July and all flights are two measures. Flights of July and all flights are one.
   */
  measure({ fn, scope }, skip, without = []) {
    const near = this.under(this.home(scope)), rules = this.totals.filter((x) => x.at === fn.at).flatMap((x) => x.tests);
    rules.push(...this.tests.filter((t) => t.place === "filter" && !t.optional && !t.nested && !t.total && near.has(t.scope) && !without.includes(t.scope)));
    const kept = rules.filter((t) => t.e.k !== "null" && (t.lits.length || !["=", "is"].includes(t.e.op)) && !skip(t));
    const worth = [];
    const value = (e) => walk(e, (x) => {
      if (isRule(x)) return false;
      if (x.k === "case") return void [...x.whens.map((w) => w[1]), x.other].filter(Boolean).forEach(value) || false;
      if (x.k === "bin" && ["+", "-"].includes(x.op)) worth.push(x.op);
      if (x.k === "base") worth.push(this.name(x));
    });
    if (fn.n !== "count" || fn.distinct) fn.args.forEach(value);
    const name = !worth.length && ["sum", "total"].includes(fn.n) ? "count" : fn.n;
    return [name, fn.distinct ? "distinct" : "", ...worth.sort(), ...new Set(kept.map((t) => (t.group ? "or " : "") + signature(t.e, this.name, this.args)).sort())].join(" ");
  }
  byDate(t) {
    return this.words.dates.some((d) => t.cols.every((c) => d.columns.has(this.column(c))));
  }
  /**
   * Whether a rule limits one copy of a table while the result counts another copy, as in orders of 1996 joined by
   * customer to all orders. The other copy is limited only when its own row fixes what the rule tests.
   */
  mates(t) {
    const at = this.home(t.scope), held = t.place === "filter" ? t.reads : t.cols;
    if (t.optional || !held.length || !held.every((c) => at.byId.has(c.r))) return false;
    const links = this.linked(at), limited = (id) => held.every(reach(links, [id]).fixed);
    // The rows that the rule limits, such as the orders whose customer is named.
    const mine = new Set([...held.map((c) => c.r), ...at.rels.map((x) => x.id).filter(limited)]), tables = new Set([...mine].flatMap((id) => this.stores(at.byId.get(id))));
    // "Teammates of" and "ordered again after" set two copies against each other on purpose.
    const equal = this.byDate(t) ? ["=", "is", "!="] : ["=", "is"];
    if (this.tests.some((o) => this.home(o.scope) === at && o.place === "filter" && o.e.k === "bin" && !equal.includes(o.e.op) && o.reads.some((c) => mine.has(c.r)) && o.reads.some((c) => !mine.has(c.r)))) return false;
    const outs = [...(at.out?.values() || [])], counted = [];
    for (const e of outs) walk(e, (x) => void (x.k === "fn" && adds(x) && counted.push(...x.args.flatMap(leaves))));
    if (!outs.some(hasTotal)) counted.push(...[...outs, ...(at.group || [])].flatMap(leaves));
    const known = reach(links, [...mine]);
    return counted.some((c) => {
      if (known.fixed(c)) return false;
      const own = reach(links, [c.r]);
      return !limited(c.r) && at.rels.some((x) => !mine.has(x.id) && own.done.has(x.id) && this.stores(x).some((name) => tables.has(name)));
    });
  }
  /**
   * Whether the result sets the totals of an inner query against its own: as a share of the whole, or as two values of
   * the same measure when the question compares. The words alone do not tell, because "what percentage arrived late" is
   * a plain rate.
   */
  compares(way, outer, link, t) {
    const day = this.byDate(t), skip = (o) => (day ? this.byDate(o) : o.cols.some((c) => t.cols.some((k) => this.column(k) === this.column(c))));
    const inner = new Set(), signs = (list) => new Set(list.flatMap((fn) => (this.holds.get(fn.at) || []).map((scope) => this.measure({ fn, scope }, skip, way.includes(scope) ? [] : way))));
    for (const s of way) for (const e of s.out?.values() || []) walk(e, (x) => void (isAggregate(x) && inner.add(x.at)));
    /** The totals of the inner query and those of the query around it, in one column. */
    const sides = (e) => {
      const part = [], whole = [];
      walk(e, (x) => {
        if (!isAggregate(x)) return;
        const found = inner.has(x.at) ? [x] : [];
        x.args.forEach((a) => walk(a, (y) => void (isAggregate(y) && inner.has(y.at) && found.push(y))));
        if (found.length) part.push(...found);
        else whole.push(x);
        return false;
      });
      return { part, whole };
    };
    const alike = (a, b) => [...signs(a)].some((v) => signs(b).has(v));
    const outs = [...(outer.out?.values() || [])].map((e) => this.full(e));
    let set = false;
    for (const e of outs)
      walk(e, (x) => {
        if (x.k !== "bin" || !["/", "-"].includes(x.op)) return;
        const l = sides(x.l), r = sides(x.r);
        if (this.share && x.op === "/" && alike(l.part, r.whole) && !r.part.length) set = true;
        if (this.both && (alike(l.part, r.whole) || alike(l.whole, r.part))) set = true;
      });
    const all = outs.map(sides), shown = signs(all.flatMap((x) => x.part)), rest = signs(all.flatMap((x) => x.whole));
    if (this.both && rest.size && [...rest].every((v) => shown.has(v))) set = true;
    // "Worse than at JFK" tests each group against one total. A period in the question still belongs to the groups.
    const limit = link.refs && !link.pairs.length && hasTotal([...way.at(-1).out.values()][0]);
    return set || !!(this.comparing && limit && !this.byDate(t));
  }
  /**
   * Whether a rule inside an inner query only picks what the outer one counts. "The origin with the most flights in
   * July" leaves every month of that origin in. The rule reaches the outer rows when the link between the two fixes
   * what it tests, such as an order number for the date of the order, or when the outer query reads no table that
   * could have been limited itself.
   */
  picks(t) {
    let held = t.reads, at = this.home(t.scope), steps = [{ at }];
    const way = [];
    /** Whether these rows and columns of a step fix what the rule tests, followed back through the steps before it. */
    const fixes = (rows, columns, i = steps.length - 1) => {
      const { at, rel } = steps[i];
      const found = reach(this.linked(at), rows, columns.map((c) => c.r + "." + c.c));
      if (!i) return held.every((c) => found.fixed(c));
      const values = [...steps[i - 1].at.out.values()], names = [...this.read.rels.get(rel).out.keys()];
      return fixes([], values.filter((_, n) => found.fixed({ k: "base", r: rel, c: names[n] })).flatMap(source), i - 1);
    };
    const source = (e) => (hasTotal(e) && !["min", "max"].includes(strip(e).n) ? [] : leaves(e));
    for (let link; held.length && (link = this.around.get(at)) && !link.shown; ) {
      const outer = this.home(link.scope), values = [...(at.out?.values() || [])];
      way.push(at);
      const linked = [...link.pairs.flatMap((p) => p[1]), ...(link.refs || [])];
      // A step beside the inner query could have been limited as well, unless it has a rule of its own on the same column.
      const open = (x) => x.table || (!link.ids?.has(x.id) && !this.tests.some((o) => o.place === "filter" && !o.optional && !o.total && this.under(x.within).has(o.scope) && o.cols.some((c) => t.cols.some((k) => this.column(k) === this.column(c)))));
      const shared = outer.rels.some((x) => open(x) && this.stores(x).some((name) => steps.some((s, i) => s.at.rels.some((y) => y.table === name && fixes([y.id], [], i)))));
      // A list or a count of the linked things themselves does not depend on their other rows.
      const things = [...(outer.out?.values() || [])].every((e) => {
        let ok = true;
        walk(e, (x) => {
          if (isAggregate(x) && !x.distinct && !["min", "max"].includes(x.n)) ok = false;
          if (x.k === "base" && !link.ids?.has(x.r) && !linked.some((c) => c.r === x.r && c.c === x.c)) ok = false;
        });
        return ok;
      });
      if (shared && !things && (link.no || !fixes([], link.pairs.flatMap(([i]) => (values[i] ? source(values[i]) : [])))) && !this.compares(way, outer, link, t)) {
        way.forEach((x) => this.picking.add(x));
        return link.no ? "left out" : "picks";
      }
      at = outer;
      if (link.ids) steps.push({ at, rel: [...link.ids][0] });
      else [held, steps] = [linked, [{ at }]];
    }
    return false;
  }
  rule(e, scope, how) {
    const tree = settle(this.full(e)), from = this.tests.length;
    this.collect(tree, scope, "filter", { ...how, reads: leaves(e), optional: how.optional || this.optional.has(scope) });
    this.rules.push({ tree, tests: this.tests.slice(from) });
  }
  /**
   * Whether the ON rule of a LEFT JOIN limits the result. The join keeps every row on its left, so the rule counts
   * only when another rule needs the joined row or when every total reads it.
   */
  required(scope, join) {
    const around = [scope];
    for (const s of around) around.push(...this.scopes.filter((x) => x.parts.includes(s)));
    const all = around.flatMap((s) => s.joins), present = new Set(all.filter((j) => !j.left).flatMap((j) => [...j.ids]));
    const has = (ids) => [...join.ids].some((id) => ids.has(id));
    for (const e of [...around.flatMap((s) => s.where), ...all.filter((j) => !j.left).flatMap((j) => j.on)]) needs(settle(e)).forEach((id) => present.add(id));
    // A joined row that exists was found through its own ON rule, so the tables named there exist as well.
    const back = (ids) => {
      for (let size = -1; size < ids.size; ) {
        size = ids.size;
        for (const j of all) if ([...j.ids].some((id) => ids.has(id))) j.on.forEach((e) => needs(settle(e)).forEach((id) => ids.add(id)));
      }
      return ids;
    };
    if (has(back(present))) return true;
    const outs = around.flatMap((s) => [...(s.out?.values() || [])]), totals = [];
    for (const e of outs) walk(e, (x) => void (isAggregate(x) && totals.push(x)));
    if (!totals.length) return outs.some((e) => has(back(needs(e))));
    return totals.every((x) => x.args.length && x.args.some((a) => has(back(new Set([...needs(a), ...choosing(a).flatMap((r) => [...needs(r)])])))));
  }
  /** A derived column as the expression it stands for. */
  full(e, depth = 0) {
    if (!e || typeof e !== "object" || depth > 40) return e;
    if (e.k === "base") {
      const rel = this.read.rels.get(e.r), from = rel?.table ? null : rel?.out?.get(e.c);
      return from && rel.within ? this.full(from, depth + 1) : e;
    }
    if (Array.isArray(e)) return e.map((x) => this.full(x, depth + 1));
    return Object.fromEntries(Object.entries(e).map(([k, v]) => [k, k === "at" || k === "refs" ? v : this.full(v, depth + 1)]));
  }
  column(e) {
    const t = this.read.rels.get(e.r)?.table;
    return t && t + "." + e.c;
  }
  collect(e, scope, place, how, group) {
    if (e.k === "bin" && e.op === "and") return void [e.l, e.r].forEach((x) => this.collect(x, scope, place, how, group));
    if (e.k === "bin" && e.op === "or") {
      const own = group || { e, ways: [] };
      for (const way of parts(e, "or")) {
        const from = this.tests.length;
        this.collect(way, scope, place, how, own);
        if (!group) own.ways.push(this.tests.slice(from));
      }
      if (!group) own.free = !this.closed(own);
      return;
    }
    const cols = [], lits = [];
    let total = false, nested = false, over = false;
    walk(e, (x) => {
      if (x.over || isAggregate(x)) total = true;
      if (x.over) over = true;
      if (x.k === "fn" && x.n === "strftime") return void (x.args.slice(1).forEach((a) => walk(a, (y) => void (y.k === "base" && cols.push(y)))), 0) || false;
      if (x.k === "base") cols.push(x);
      if (x.k === "lit" && x.v !== "null") lits.push(x.v.startsWith("'") ? bare(x.v) : +x.v);
      if (x.k === "param") lits.push(this.args[x.arg]);
      if (["sub", "exists"].includes(x.k) || (x.k === "in" && !x.list)) nested = true;
      if (["in", "exists"].includes(x.k) && x.no && this.read.inside.has(x.refs)) this.gone.push(this.read.inside.get(x.refs));
    });
    if (e.k === "null") lits.push(e.no ? "recorded" : "missing");
    const t = { e, scope, place, cols, lits, total, over, nested, group, ...how };
    this.tests.push(t);
    this.leaves.set(e, t);
  }
  /** Whether each way through an OR limits the same thing, as in origin = 'JFK' OR origin = 'LGA'. */
  closed({ ways }) {
    const keys = ways.map((list) => new Set(list.flatMap((t) => t.cols.map((c) => this.column(c)))));
    const shared = (sets) => sets.length && [...sets[0]].some((x) => sets.every((s) => s.has(x)));
    if (this.either || keys.every((k) => k.size === keys[0].size && [...k].every((x) => keys[0].has(x)))) return true;
    return (ways.every((w) => w.length === 1) && shared(keys)) || shared(ways.map((list) => new Set(list.flatMap((t) => t.lits.map(String)))));
  }
  /** Whether the rows that a test finds are the ones the query leaves out. */
  dropped(t) {
    return this.gone.filter((list) => list.includes(t.scope)).length % 2 !== (t.gone ? 1 : 0) !== (t.e.op === "!=" || !!t.e.no);
  }
  /** Whether the query limits its rows by a column that a word can mean. */
  limits(keys) {
    return this.tests.some((t) => t.place === "filter" && !t.optional && !t.total && t.lits.length && t.cols.some((c) => keys.has(this.column(c))));
  }
  /** Whether the query divides its result by something these words name. A calendar word needs its own step. */
  splits(means, list) {
    const time = list.filter((w) => timeWords.has(w));
    if (time.length) return time.some((w) => this.steps().some((g) => accepted[w]?.includes(g)));
    return this.scopes.some((s) => [...this.keys(s), ...(s.distinct ? this.shown(s) : [])].some((e) => leaves(this.full(e)).some((x) => list.some((w) => means.get(w)?.has(this.column(x))))));
  }
  /** What divides the result of a query, without the keys that an earlier step took from any row of its groups. */
  keys(s) {
    const windows = this.windows(s);
    return windows ? windows.flatMap((w) => this.divides(w).filter((e) => this.steady(w.scope, e))) : (s.group || []).filter((e) => this.steady(s, e));
  }
  /**
   * The windows behind the totals of a result, when every total it shows comes from one. They divide the result then: a
   * carrier beside AVG(late) OVER () shows the same overall rate for each carrier.
   */
  windows(s) {
    const { found, other, listed } = this.frames(s);
    return found.length && !other && !listed ? found : null;
  }
  /** The keys of a window. An average up to each month is no average of each month, unless the question asks for that. */
  divides({ partition, order }) {
    return this.running ? [...partition, ...order] : partition;
  }
  /** Whether a result shows a total only as it grows along an ORDER BY, which gives several values to one group. */
  growing(s) {
    const { totals, listed } = this.frames(s);
    // SUM(COUNT(*)) OVER (ORDER BY month) grows along the COUNT(*) of each month.
    const kind = (fn) => {
      let inner = null;
      for (const a of fn.args) walk(this.full(a), (x) => (x.k === "fn" && adds(x) ? ((inner ??= x), false) : undefined));
      return inner ? kind(inner) : signature(fn, this.name, this.args);
    };
    const whole = new Set(totals.filter((x) => !x.grows).map((x) => kind(x.fn)));
    return !this.running && !listed && totals.some((x) => x.grows && !whole.has(kind(x.fn)));
  }
  /** What a result measures, by the formulas of its columns. A count beside a rate matters only when one is asked for. */
  shownTotals(counts) {
    const plain = (e) => {
      e = strip(e);
      if (e.k === "fn" && e.n === "round") return plain(e.args[0]);
      if (e.k === "bin" && e.op === "*") for (const [a, b] of [[e.l, e.r], [e.r, e.l]]) if (strip(a)?.k === "lit") return plain(b);
      return e;
    };
    const all = [...this.outermost()].flatMap((s) => [...(s.out?.values() || [])]).map((e) => plain(this.full(e))).filter(hasTotal);
    const main = all.filter((e) => !(e.k === "fn" && e.n === "count" && !leaves(e).length));
    return new Set((counts || !main.length ? all : main).map((e) => signature(e, this.name, this.args)));
  }
  /** The windows whose totals a result shows, whether it shows other totals, and whether it lists the rows themselves. */
  frames(s) {
    this.framed ??= new Map();
    if (this.framed.has(s)) return this.framed.get(s);
    const found = [], outs = [...(s.out?.values() || [])], read = new Set();
    const totals = [];
    let other = false;
    const look = (e, scope) => walk(e, (x) => {
      const rel = x.k === "base" && this.read.rels.get(x.r), from = rel && !rel.table && rel.within && rel.out?.get(x.c);
      if (from) look(from, rel.within);
      if (x.k !== "fn" || !adds(x)) return;
      const before = found.length;
      if (x.over) {
        // The query that computes the window. A plain subquery hands it on, and the rules around that run later.
        const near = this.under(scope), held = (this.holds.get(x.at) || []).filter((h) => near.has(h));
        const own = held.find((h) => held.every((o) => o === h || !this.under(h).has(o))) || scope, frame = this.frame(x, own);
        // A running total by size has one value for each thing that it ranks.
        if (this.running && frame.order.some((o) => hasTotal(this.full(o)))) other = true;
        found.push({ scope: own, ...frame });
        totals.push({ fn: x, grows: frame.order.length > 0 });
        x.args.flatMap((a) => leaves(this.full(a))).forEach((c) => read.add(this.column(c)));
      } else if (strip(x.args[0])?.k === "base" || ["min", "max"].includes(x.n)) x.args.forEach((a) => look(a, scope));
      // MAX of a window total only carries it over.
      if (found.length === before) totals.push({ fn: x, grows: false });
      if (found.length === before || (!x.over && !["min", "max"].includes(x.n))) other = true;
      return false;
    });
    outs.forEach((e) => look(e, s));
    // A list of flights with the average beside each one shows the flights themselves.
    const listed = outs.map((e) => this.full(e)).some((e) => !hasTotal(e) && leaves(e).some((c) => read.has(this.column(c)) && !this.byDate({ cols: [c] })));
    const out = { found, other, listed, totals };
    this.framed.set(s, out);
    return out;
  }
  /** The output columns that belong to the totals beside them. */
  shown(s) {
    const windows = this.windows(s);
    return [...(s.out?.values() || [])].filter((e) => this.steady(s, e) && (!windows || windows.some((w) => {
      let at = s, x = e;
      for (let rel; at !== w.scope && x?.k === "base" && (rel = this.read.rels.get(x.r))?.within; at = rel.within) x = rel.out.get(x.c);
      return !!x && !hasTotal(x) && this.settled(w.scope, this.divides(w))(x);
    })));
  }
  /**
   * Whether an output column holds one value for each group. SQLite also shows a month beside GROUP BY year, taken from
   * any row of that year. With a single MIN or MAX it takes the row that holds it, which names a winner but divides
   * nothing: `winner` accepts that as well.
   */
  steady(s, e, winner) {
    const outs = [...(s.out?.values() || [])], group = s.group || [], totals = [];
    for (const x of [e, ...group].flatMap((y) => (hasTotal(y) ? [] : leaves(y)))) {
      const rel = this.read.rels.get(x.r), from = !rel?.table && rel?.within && rel.out?.get(x.c);
      if (from && !this.steady(rel.within, from, winner)) return false;
    }
    for (const x of [...outs, ...(s.having || [])]) walk(x, (y) => void (isAggregate(y) && totals.push(y.n)));
    if (hasTotal(e) || (!group.length && !totals.length)) return true;
    if (winner && totals.filter((n) => ["min", "max"].includes(n)).length === 1) return true;
    return this.settled(s, group)(e);
  }
  /** Tells whether an expression has one value for each value of these keys. */
  settled(s, group) {
    const known = reach(s, [], group.filter((g) => g.k === "base").map((g) => g.r + "." + g.c)), spell = (x) => signature(this.full(x), (y) => y.r + "." + y.c), keys = new Set(group.map(spell));
    const fixed = (x) => {
      if (keys.has(spell(x)) || known.fixed(x)) return true;
      const cols = leaves(this.full(x)), d = this.words.dates.find((d) => cols.every((c) => d.columns.has(this.column(c))));
      if (!d) return x.k !== "base" && leaves(x).every(fixed);
      // '%Y-%m' fixes '%m', which only the days themselves show.
      const by = group.map((g) => this.full(g)).filter((g) => leaves(g).length && leaves(g).every((c) => d.columns.has(this.column(c))));
      const [own, ...rest] = [this.full(x), ...by].map((g) => each(g, d.days, dayOf(this, d), this.args)), seen = new Map();
      return !own.includes(unknown) && own.every((v, i) => {
        const key = rest.map((c) => String(c[i])).join("|");
        if (!seen.has(key)) seen.set(key, v);
        return seen.get(key) === v;
      });
    };
    return fixed;
  }
  label(key) {
    return this.words.label.get(key) || key.split(".").at(-1);
  }
  /** Whether a word can mean something that this query reads. */
  touches(keys) {
    return [...keys].some((k) => (k.includes(".") ? this.used.has(k) : this.tables.has(k)));
  }
}

/** One of each unit, in the units a column may hold. */
const units = { sec: [1, 1000, 1 / 60], min: [1, 60, 60000, 1 / 60, 1 / 1440], h: [1, 60, 3600, 1 / 24], day: [1, 24, 1440, 1 / 7], week: [1, 7, 168], fortnight: [1, 14], month: [1, 30, 31, 1 / 12], year: [1, 12, 365, 366] };
/** A number of the question with the values SQL may write for it: 15 percent is 0.15 and 2 hours are 120 minutes. */
function amount(text, at, end, n) {
  // In "between 10 and 20 percent" the unit belongs to both numbers.
  const before = text.slice(0, at).toLowerCase(), after = text.slice(end).toLowerCase().replace(/^(\s*(,|and|or|to|-|–)\s*[\d.,]*\d)+/, "");
  const unit = /^[\s-]*(?:an? )?(sec(?=s?\b|ond)|min(?=s?\b|ute)|h(?=(ou)?rs?\b)|day|week|fortnight|month|year)/.exec(after)?.[1], percent = /^\s*(%|per ?cent)/.test(after);
  const strict = /(?<!\b(no|not)\s+(\w+\s+)?)\b(than|over|above|under|below|beyond|past|exceed\w*)\s+(the |an? |about )?\$?$/.test(before);
  const cue = strict || /\b(than|at least|at most|up to|within|minimum( of)?|maximum( of)?|over|above|under|below|exactly|between)\s+(the |an? |about )?\$?$/.test(before) || /^\+|^( [\w-]+){0,2} (or|and) (more|less|fewer|above|below|over|under|longer|higher)\b/.test(after);
  return { at, n, forms: (percent ? [1, 0.01] : unit ? units[unit] : n > 0 && n < 1 ? [1, 100] : [1]).map((x) => n * x), percent, strict, cue, top: /\b(top|bottom|first|last|best|worst)\s+$/.test(before) };
}

/** Everything the question gives code to compare with. */
function readQuestion(question, previous, model) {
  const words = dictionary(model);
  const earlier = previous?.clarification ? String(previous.question || "") : "";
  const text = flat(earlier ? earlier + " . " + question : question);
  const period = asked(text);
  const scales = { hundred: 100, thousand: 1e3, k: 1e3, million: 1e6, m: 1e6, billion: 1e9, bn: 1e9 };
  const inPeriod = (t) => period.spans.some((s) => t.at < s.end && t.end > s.at);
  // Capitals beside a small "chart" are a name, such as the team BAR.
  const drawn = [...text.matchAll(drawing)].map((m) => ({ at: m.index, end: m.index + m[0].length, loud: m[0] === m[0].toUpperCase() }));
  const onlyDraws = (t) => drawn.some((s) => t.at >= s.at && t.end <= s.end && (s.loud || /^\d/.test(t.raw) || t.raw !== t.raw.toUpperCase()));
  const list = tokens(text).filter((t) => !inPeriod(t) && !onlyDraws(t)).flatMap((t, i, all) => {
    const scale = (x, y) => (x && y && /^\d/.test(x.raw) && /^ ?$/.test(text.slice(x.end, y.at)) && (y.raw.length > 2 || y.at === x.end) ? scales[y.raw.toLowerCase()] : 0);
    if (scale(all[i - 1], t)) return [];
    const by = scale(t, all[i + 1]);
    return by ? [{ ...t, raw: String(+t.raw.replaceAll(",", "") * by), end: all[i + 1].end }] : [t];
  });
  const set = new Set(list.map((t) => t.w));
  const sizes = list.filter((t) => /^\d/.test(t.raw) || amounts[t.raw.toLowerCase()] !== undefined).map((t) => amount(text, t.at, t.end, /^\d/.test(t.raw) ? +t.raw.replaceAll(",", "") : amounts[t.raw.toLowerCase()]));
  // "within a week"
  for (const m of text.matchAll(/\ban?(?= (hour|day|week|fortnight|month|year)\b)/gi)) sizes.push(amount(text, m.index, m.index + m[0].length, 1));
  const past = previous ? [previous.question, ...(previous.queries || []).flatMap((q) => [q?.sql, ...(q?.parameters || [])])].filter(Boolean).map((x) => flat(x).toLowerCase()).join(" \n ") : "";
  const contrast = /\b(compar\w*|other|others|rest|rank\w*|versus|vs|than|against)\b/i.test(text);
  return { text, period, list, set, amounts: sizes, contrast, past, pastPeriod: previous?.question ? asked(flat(previous.question)) : null, words };
}
const has = (text, phrase) => new RegExp("(?<![a-z\\d])" + phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![a-z\\d])").test(text);

/** The comparison of a test with its column on the left. */
function facing({ e }) {
  if (e.k !== "bin") return "";
  return ["lit", "param"].includes(strip(e.l)?.k) ? { "<": ">", ">": "<", "<=": ">=", ">=": "<=" }[e.op] || e.op : e.op;
}
const near = (x, y) => Math.abs(x - y) < 1e-9;
/** "More than 10" is >= 11 as well as > 10, and "at least 10" is > 9. No other limit may be one off. */
function oneOff(a, value, t) {
  const by = facing(t) || (t.e.k === "between" ? (near(+t.lits[0], value) ? ">=" : "<=") : "");
  const step = a.strict ? { ">=": 1, "<=": -1 }[by] : { ">": -1, "<": 1 }[by];
  return !!step && a.forms.some((x) => Number.isInteger(x) && near(x + step, value));
}
/** "Top 10" sets the length of the list. It gives no reason for a limit of 10 flights. */
const ranks = (a, r, t) => !t.over && !a.cue && (r.first.includes(a.n) || (a.top && t.total));

/** Whether the question, an earlier answer or the model gives a reason for a value of a test. Returns that reason. */
function reasonFor(q, r, value, columns, t) {
  if (typeof value === "number" || /^-?\d+(\.\d+)?$/.test(value)) {
    const n = +value;
    if (q.amounts.some((a) => !ranks(a, r, t) && (a.forms.some((x) => near(x, n)) || oneOff(a, n, t)))) return "named in your question";
    // "won" stands for position 1, but not for grid position 1.
    for (const [w, ns] of Object.entries(q.words.numbers))
      if (ns.includes(n) && stems(w).every((x) => q.set.has(x)) && columns.some((c) => stems(w).some((x) => q.words.means.get(x)?.has(c)))) return "named in your question";
  }
  const text = flat(value).replaceAll("%", " ").trim().toLowerCase();
  if (!text) return "leaves out blanks";
  // The digits of a number were compared above, where "top 10" gives no reason for a limit of 10.
  if (typeof value === "number") return q.past && has(q.past, text) ? "kept from the earlier question" : "";
  const declared = q.words.values.filter((v) => v.spellings.some((s) => flat(s).toLowerCase() === text));
  const lower = q.text.toLowerCase();
  if (declared.length) {
    if (declared.some((v) => v.spellings.some((s) => has(lower, flat(s).toLowerCase())))) return "named in your question";
  } else {
    const known = [[text], ...(spellings(r.names).get(text) || [])];
    for (const entry of known)
      for (const s of entry) {
        const parts = tokens(s).filter((t) => !plainly.has(t.raw.toLowerCase()) && !filler.has(t.w) && (t.raw.length > 2 || entry === known[0]));
        if (parts.some((t) => (t.raw.length > 2 || s.length <= 3 ? q.set.has(t.w) : false))) return "named in your question";
      }
    if (/[a-z]/.test(text) && has(lower, text)) return "named in your question";
  }
  if (q.past && (has(q.past, text) || (typeof value === "string" && has(q.past, value.toLowerCase())))) return "kept from the earlier question";
  return "";
}
/** Where the question names a stored value, by any of its spellings or by a part that identifies it. */
function placesOf(q, r, value) {
  const text = flat(value).replaceAll("%", " ").trim().toLowerCase(), lower = q.text.toLowerCase();
  const declared = q.words.values.filter((v) => v.spellings.some((s) => flat(s).toLowerCase() === text)).flatMap((v) => v.spellings);
  const list = [...declared, text, ...(spellings(r.names).get(text) || []).flat()].map((s) => flat(s).toLowerCase()).filter(Boolean);
  const whole = list.flatMap((s) => [...lower.matchAll(new RegExp("(?<![a-z\\d])" + s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![a-z\\d])", "g"))].map((m) => ({ at: m.index, end: m.index + m[0].length })));
  if (whole.length) return whole;
  const some = new Set(list.flatMap((s) => tokens(s)).filter((t) => !plainly.has(t.raw) && !filler.has(t.w)).map((t) => t.w));
  return q.list.filter((t) => some.has(t.w));
}
const leaving = /\b(exclud\w*|except(ing)?( for)?|other than|without|outside( of)?|leav\w+ out|ignor\w+|omit\w*|besides|apart from|aside from|not counting|rather than|instead of|not( (from|to|in|at|on|by|via|with|including|flown by|made by))?|non)[\s-]+(the |any |all |flights |orders |those )*(from |to |in |at |on |by )?([\w']+(,| and| or),? )*$/;
/** What the question says about a value that a filter contradicts: the side it names, or whether to keep it. */
function against(q, r, t, value, columns) {
  const places = placesOf(q, r, value), lower = q.text.toLowerCase(), sides = Object.entries(q.words.sides);
  if (!places.length) return "";
  const kept = places.map((p) => !leaving.test(lower.slice(0, p.at)) && !/^,? (is |are |was |were )?(excluded|left out|aside)\b/.test(lower.slice(p.end)));
  const mine = sides.find(([key]) => columns.includes(key));
  if (mine) {
    // "from LGA or JFK to Boston": the nearest cue before a name says which end it is.
    const said = places.map((p) => {
      const before = lower.slice(0, p.at);
      const near = sides.flatMap(([key, cues]) => cues.map((c) => ({ key, at: before.search(new RegExp("(?<!(compared|comparison|relative|close|similar|prior|up|due|according|different) )\\b" + c + " (the )?((?!(at|in|on|for|by|with|of|to|from|during|per) )[\\w'.-]+(,| and| or)?,? ){0,3}$")) }))).filter((x) => x.at >= 0);
      return near.sort((a, b) => b.at - a.at)[0]?.key;
    });
    if (said.every((key) => key && key !== mine[0])) return "Your question names " + quoted(value) + " as the " + r.label(said[0]) + ".";
  }
  if (typeof value !== "string" || t.e.k === "between" || (t.e.k === "bin" && !["=", "is", "!="].includes(t.e.op))) return "";
  const out = r.dropped(t);
  if (kept.every((x) => x === out)) {
    // "JFK compared with the other airports" keeps JFK in one part and leaves it out of another.
    const same = r.tests.some((o) => o !== t && !o.optional && r.dropped(o) !== out && o.lits.includes(value));
    return same && q.contrast ? "" : out ? "Your question does not leave out " + quoted(value) + "." : "Your question leaves out " + quoted(value) + ".";
  }
  return "";
}
const over = "more than|greater than|longer than|farther than|further than|higher than|larger than|over|above|at least|exceeding|beyond|a minimum of";
const under = "less than|fewer than|shorter than|lower than|smaller than|under|below|at most|within|up to|a maximum of";
/** "flights over 500 miles" and distance < 500 */
function wrongWay(q, r, t, value, op) {
  if (t.place !== "filter" || !/[<>]/.test(op) || r.gone.length || t.gone) return "";
  for (const [cue, wrong, other] of [[over, "<", under], [under, ">", over]]) {
    const m = new RegExp("(.*)\\b(" + cue + ")\\s+(?:the |a |an )?([\\d,.]+|[a-z]+)\\b", "i").exec(q.text);
    const n = m && (/^\d/.test(m[3]) ? +m[3].replaceAll(",", "") : amounts[m[3].toLowerCase()]);
    if (n === undefined || n !== +value || !op.startsWith(wrong) || new RegExp("\\b(" + other + ")\\s+" + m[3], "i").test(q.text)) continue;
    if (/\b(no|not|exclud\w*|except|without|ignor\w+|leav\w+ out)\b[^,.;?!]*$/i.test(m[1])) continue;
    return "Your question says " + m[2].toLowerCase() + " " + m[3] + ".";
  }
  return "";
}
// Parts of names that identify nothing on their own.
const filler = new Set(["intl", "international", "airport", "air", "line", "inc", "co", "regional", "the", "of", "de", "field", "municipal", "county", "racing", "team", "circuit", "grand", "prix", "and"].map(stem));

const regroupWords = { day: "daily", week: "weekly", month: "monthly", quarter: "quarterly", year: "yearly annual" };

/**
 * Compare one checked query with the question. `query` holds sql, parameters, measures and the reviewed formulas.
 * `others` are the readings of the other queries of the same answer.
 */
function compareOne(q, r, query, others, rules) {
  const flags = [], rows = [], { words } = r;
  const flag = (kind, text) => flags.some((f) => f.text === text) || flags.push({ kind, text });
  const row = (label, text, note = "", by = "code") => rows.push({ label, text, note, by });
  const everywhere = [r, ...others];

  // Measures
  const names = new Set(Object.values(query.reviewed || {}));
  const measureDates = new Set();
  for (const k of query.measures) {
    const name = query.reviewed?.[k];
    const shown = /^[a-z]\w*$/i.test(k) ? k.replaceAll("_", " ") : "";
    row("Measure", name?.replaceAll("_", " ") || shown || "a column without a name", name ? "the reviewed formula" : "the AI wrote this formula", name ? "code" : "ai");
    // The AI picks the name of a column. Only the formula under it was compared.
    if (name && shown && k.toLowerCase() !== name.toLowerCase()) row("Shown as", shown, "the AI’s name for " + name.replaceAll("_", " "), "ai");
    const date = rules.metrics?.[name]?.date;
    if (date) measureDates.add(date);
  }
  // SUM(CASE WHEN received > committed THEN 1 END) / COUNT(*) is the late rate in other words, with the late rate's date.
  // A sum of money over the same rows is another measure.
  const opposites = complements();
  for (const { fn, at, tests } of r.totals) {
    const tested = new Set(tests.flatMap((t) => t.cols.map((c) => r.column(c))));
    if (fn.n !== "count" && !fn.args.flatMap(leaves).every((c) => tested.has(r.column(c)))) continue;
    for (const t of tests) defined(t, opposites.has(at))?.[1].forEach((x) => measureDates.add(x));
  }
  // The same rate with the late lines counted in a query of their own.
  for (const s of r.scopes)
    for (const e of s.out?.values() || [])
      walk(r.full(e), (x) => {
        if (x.k !== "bin" || x.op !== "/") return;
        const [some, all] = [x.l, x.r].map((y) => r.totalsIn(y).filter(({ fn }) => fn.n === "count" || !leaves(fn).length));
        if (!some.length || !all.length) return;
        const known = definedBy(all);
        for (const [sign, dates] of definedBy(some)) if (!known.has(sign)) dates.forEach((name) => measureDates.add(name));
      });

  // Dates
  const family = (cols) => words.dates.find((d) => cols.length && cols.every((c) => d.columns.has(r.column(c))));
  const reader = (d) => dayOf(r, d);
  // The dates that the question ties its period to, or the measure's own.
  const fallback = words.dates.find((d) => d.name === rules.scope?.default_date);
  const defaults = new Set([...measureDates].map((n) => words.dates.find((d) => d.name === n)).filter(Boolean));
  if (!defaults.size && fallback) defaults.add(fallback);
  const dateTests = [], picked = [];
  for (const t of r.tests) {
    if (t.optional || t.nested || t.total || !t.cols.length || (!t.lits.length && t.e.k !== "null")) continue;
    const d = family(t.cols);
    if (!d || t.e.k === "null") continue;
    t.date = d;
    t.set = passing(t.e, d.days, reader(d), r.args);
    (t.pick && q.period.named ? picked : dateTests).push(t);
  }
  const usedDates = new Map();
  for (const t of [...dateTests, ...picked]) usedDates.set(t.date, "filter");
  for (const s of r.scopes)
    for (const e of [...(s.group || []), ...r.keys(s), ...(s.distinct ? s.out.values() : [])]) {
      const cols = [];
      walk(r.full(e), (x) => void (x.k === "base" && cols.push(x)));
      const d = family(cols);
      if (d && !usedDates.has(d)) usedDates.set(d, "group");
    }
  const { strong, weak, about } = namedDates();
  // Set when a divisor counts dates in a step that code cannot read.
  let unread = false, asks;
  r.steps = () => grains();
  // The checks read the steps of the other results, so they run once every query is read.
  return () => {
    asks = splitsAsked();
    checkDate();
    checkPeriod();
    checkFilters();
    checkNamed();
    checkGrouping();
    checkRegroup();
    checkRoles();
    checkWeights();
    row("Tables", say([...r.tables]), "joins checked for double counting");
    if (r.read.limits.length) {
      const n = r.first.map((x) => (Number.isNaN(x) ? "?" : x));
      if (n.some((x) => x < 500)) row("Rows", "first " + n.join(", first "), "", "ai");
    }
    return { rows, warnings: flags };
  };

  /** The totals taken away from 1 or from a count. One minus the share of lines on time is the late rate. */
  function complements() {
    const out = new Set();
    for (const s of r.scopes)
      for (const e of s.out?.values() || [])
        walk(r.full(e), (x) => {
          if (x.k !== "bin" || x.op !== "-") return;
          const from = r.totalsIn(x.l), chosen = r.totals.map((o) => o.at);
          if (from.length ? from.every(({ fn }) => fn.n === "count" && !chosen.includes(fn.at)) : !leaves(x.l).length) r.totalsIn(x.r).forEach(({ fn }) => out.add(fn.at));
        });
    return out;
  }
  /** The metric test that a rule repeats, with the dates of that metric. `opposite` reads the rule the other way round. */
  function defined(t, opposite) {
    for (const e of opposite ? [t.e, settle(t.e, true)] : [t.e]) {
      const sign = signature(e, r.name, r.args);
      if (words.defines.has(sign)) return [sign, words.defines.get(sign)];
    }
  }
  /** The rules that choose the rows of these totals and define a measure, with the dates of that measure. */
  function definedBy(totals) {
    const out = new Map();
    for (const { fn, scope } of totals) {
      const near = r.under(r.home(scope));
      for (const t of r.tests) {
        const found = t.place === "filter" && !t.optional && !t.group && near.has(t.scope) && defined(t, opposites.has(fn.at));
        if (found) out.set(...found);
      }
    }
    return out;
  }
  /** Which date the question ties to its period: "orders received in 1997" ties it to the receipt date. */
  function namedDates() {
    const strong = new Set(), weak = new Set(), about = new Map(), text = q.text.toLowerCase();
    const at = q.period.spans.map((s) => s.at);
    for (const d of words.dates)
      for (const w of [d.name, ...d.words]) {
        const re = new RegExp("(?<![a-z])" + w.replace(/\s+/g, "\\s+") + "(?![a-z])", "g");
        for (const m of text.matchAll(re)) {
          weak.add(d);
          const end = m.index + m[0].length;
          // "arrived after its commit date in 1995" compares with that date. The year is not about it.
          if (/\b(after|before|than|past|beyond|from|to)( the| their| its)? $/.test(text.slice(0, m.index))) continue;
          if (w === d.name || /\b(by|on|using|per)( the| their| its)?( \w+)? $/.test(text.slice(0, m.index)) && /^ (dates?|years?|months?|days?|quarters?)\b/.test(text.slice(end))) strong.add(d);
          // "placed in 1997", "arrived late in June", "received between May and June"
          const near = at.filter((p) => p >= end && /^( \w+)?( (in|on|during|from|between|since|before|after|for|over|throughout|within|until|through)( the)?( \w+ of)?) ?$/.test(text.slice(end, p).replace(/[,:]/g, "").replace(/\s+/g, " ")));
          if (near.length) about.set(strong.add(d) && d, [...(about.get(d) || []), ...near]);
        }
      }
    return { strong, weak, about };
  }
  function checkDate() {
    if (!words.dates.length) return;
    if (!usedDates.size) {
      row("Date", "no date used");
      return;
    }
    const allowed = strong.size ? new Set(strong) : new Set([...defaults, ...weak]);
    for (const [d, how] of usedDates) {
      const kept = q.past && [...d.columns.keys()].some((k) => has(q.past, k.split(".")[1]));
      const note = strong.has(d) || (weak.has(d) && !defaults.has(d)) ? "named in your question" : defaults.has(d) ? "the default for this measure" : kept ? "kept from the earlier question" : "";
      // Another date may narrow the rows as well, as long as the one that was asked for is there too.
      const fine = allowed.has(d) || weak.has(d) && [...usedDates.keys()].some((x) => strong.has(x)) || (kept && !strong.size);
      row("Date", d.name, fine ? note || "named in your question" : strong.size ? "not the date you asked for" : "not the usual date of this measure", "code");
      if (!fine && [...usedDates.keys()].some((x) => allowed.has(x)) && how === "group") continue;
      if (!fine) flag("date", "The query uses the " + d.name + ". " + (strong.size ? "Your question names the " : "This measure normally uses the ") + say([...allowed].map((x) => x.name)) + ".");
    }
  }

  /** The days each part of the query covers, for one date. */
  function covered(d) {
    const mine = dateTests.filter((t) => t.date === d), days = d.days.length;
    const all = () => new Uint8Array(days).fill(1);
    const merge = (sets, f) => sets.reduce((a, b) => a.map((v, i) => f(v, b[i])));
    const both = (sets) => merge(sets, (a, b) => a & b), any = (sets) => merge(sets, (a, b) => a | b);
    const relsOf = (s) => new Set([...s.rels.map((x) => x.id), ...s.parts.flatMap((p) => [...relsOf(p)])]);
    const own = (s, seen = new Set(), chosen = true, windows = []) => {
      if (seen.has(s)) return null;
      seen.add(s);
      const ids = relsOf(s), byRel = new Map();
      for (const { tree, tests } of r.rules.filter((x) => r.bounds(x, windows)))
        for (const id of new Set(tests.filter((t) => mine.includes(t)).flatMap((t) => t.cols.map((c) => c.r))))
          if (ids.has(id)) byRel.set(id, [...(byRel.get(id) || []), possible(tree, d.days, on(id), r.args)]);
      const sets = [...byRel.values()].map(both);
      let out = null;
      if (sets.length) {
        out = both(sets);
        // Two copies of a table may hold two different periods.
        if (!out.includes(1)) out = any(sets);
      } else {
        const inner = [
          ...s.rels.filter((x) => x.within).map((x) => x.within),
          ...r.scopes.filter((x) => x.outer?.outer === s),
        ].map((x) => own(x, seen, true, windows)).filter(Boolean);
        if (inner.length) out = any(inner);
      }
      // Each total counts its own days. A total without a date rule, such as the whole of a share, does not widen them.
      const cases = !chosen ? [] : r.totals.filter((x) => x.tests.some((t) => mine.includes(t) && t.cols.some((c) => ids.has(c.r)))).map((x) => counting(x.fn));
      if (cases.length) out = out ? both([out, any(cases)]) : any(cases);
      return out;
    };
    const on = (id) => (e, at) => (id === undefined || e.r === id ? reader(d)(e, at) : unknown);
    /**
     * The days that add something to a total. Zero adds nothing to a sum, but it does lower an average. The average of a
     * yes or no is a rate: its days are those of the part, and with `zeros` those of all the rows it divides by.
     */
    const counting = (fn, zeros) => {
      const arg = fn.args[0], choice = strip(arg);
      const flag = isRule(choice) || (choice?.k === "case" && [...choice.whens.map((w) => w[1]), choice.other].every((x) => !x || x.k === "lit"));
      const zero = ["sum", "total"].includes(fn.n) || (fn.n === "avg" && flag && !zeros) ? [0, false] : [];
      return both([...(arg ? [possible(arg, d.days, on(), r.args, [null, ...zero])] : []), ...(fn.filter ? [possible(fn.filter, d.days, on(), r.args)] : [])]);
    };
    const holds = (table) => table && [...d.columns.keys()].some((k) => k.startsWith(table + "."));
    const dated = (s) => [...relsOf(s)].some((id) => holds(r.read.rels.get(id)?.table));
    const list = r.scopes.filter((s) => !s.merged && dated(s) && !(picked.length && r.picking.has(s))).map((s) => ({ s, set: own(s) }));
    const sets = list.map((x) => x.set || all());
    return { sets, total: sets.length ? any(sets) : all(), open: list.some((x) => !x.set), unread: mine.some((t) => !t.set), mixed };

    /**
     * What is wrong with the days behind a rate, or an empty text. Both sides count the same days, except in two kinds
     * of question: a part and its whole, such as the flights of July over all flights, and two periods that the question
     * compares. Both sides then measure the same thing.
     */
    function mixed(need, may) {
      const reads = (list, zeros) => any(list.map(({ fn, scope, windows }) => {
        const chosen = r.totals.some((x) => x.at === fn.at && x.tests.some((t) => mine.includes(t)));
        return both([own(r.home(scope), new Set(), false, windows) || all(), ...(chosen ? [counting(fn, zeros)] : [])]);
      }));
      const { period } = q;
      const covers = (set, days = need) => days.every((n, i) => !n || set[i]), within = (a, b) => a.every((v, i) => !v || b[i]);
      const good = (set) => covers(set) && within(set, may);
      // Customers have no date of their own, so a count of all customers is the same in every period.
      const timed = ({ fn, scope }) => dated(scope) && !(fn.distinct && !leaves(fn).some((c) => holds(r.column(c)?.split(".")[0])));
      const kinds = (list) => list.map((x) => r.measure(x, (t) => r.byDate(t)));
      const versus = period.comparing || (period.places.length > 1 && (q.contrast || /\bratio\b|\bhow (much|many)\b/i.test(q.text)));
      const named = period.places.map((p) => d.days.map(period.only([p]).need));
      const whole = (set) => named.every((days) => !days.some((n, i) => n && set[i]) || covers(set, days));
      const plain = [];
      for (const s of r.scopes)
        for (const e of s.out?.values() || []) {
          let found = "";
          walk(r.full(e), (x) => {
            const average = x.k === "fn" && adds(x) && x.n === "avg";
            if (found || (!average && (x.k !== "bin" || x.op !== "/"))) return;
            const [l, right] = (average ? [x, x] : [x.l, x.r]).map((y) => r.totalsIn(y).filter(timed));
            if (!l.length || !right.length) return;
            const a = reads(l), b = reads(right, average);
            if (within(a, b) && within(b, a)) return void (r.picking.has(s) || plain.push(a));
            if (good(a) && good(b)) return;
            // AVG(month = 7) is the share of July. AVG(month = 7 AND late) has late flights over all flights.
            const alike = average ? r.totals.filter((o) => o.at === x.at).every((o) => o.tests.every((t) => r.byDate(t) || t.e.k === "null")) : kinds(l).some((k) => kinds(right).includes(k));
            if (alike && (((r.share || r.both) && within(a, b) && covers(a)) || (r.both && within(b, a) && covers(b)) || (versus && (covers(any([a, b])) || (whole(a) && whole(b)))))) return;
            found = good(a) || good(b) ? "Only one part of this rate is limited to it." : "The two parts of this rate cover different dates: " + describe(a, d.days) + " and " + describe(b, d.days) + ".";
          });
          if (found) return found;
        }
      // A count of the whole period beside a rate for half of it does not complete the rate. A rate for each half does.
      if (period.places.length !== 1 || versus || !plain.length) return "";
      const off = !covers(any(plain)) || (!r.both && plain.every((set) => !within(set, may)));
      return off ? "The rate covers " + describe(any(plain), d.days) + "." : "";
    }
  }
  /** The days that only pick what to count, such as 1996 in "the customers of 1996, by what they bought in 1997". */
  function pickedDays(d) {
    const out = new Uint8Array(d.days.length);
    for (const s of new Set(picked.map((t) => r.home(t.scope)))) {
      const rules = r.rules.filter((x) => x.tests.some((t) => picked.includes(t) && t.date === d && r.home(t.scope) === s));
      if (rules.length) rules.map((x) => possible(x.tree, d.days, reader(d), r.args)).reduce((a, b) => a.map((v, i) => v & b[i])).forEach((v, i) => (out[i] |= v));
    }
    return out;
  }
  function checkPeriod() {
    const { period } = q;
    const main = [...usedDates.keys()];
    const constrained = [...new Set(dateTests.map((t) => t.date))];
    if (!constrained.length) {
      if (!period.named) {
        if (main.length || words.dates.length) row("Period", "all dates", "your question names none");
        return;
      }
      // Asking for 2013 in data that only holds 2013 needs no filter.
      const d = main[0] || words.dates.find((x) => x.name === rules.scope?.default_date) || words.dates[0];
      if (d && d.days.every((day) => period.may(day))) return row("Period", describe(new Uint8Array(d.days.length).fill(1), d.days), "all the data, as your question asks");
      const picks = picked[0]?.date, set = picks && pickedDays(picks);
      if (picks && /\b(whole|entire|full|all) (year|years|time|period)\b/i.test(q.text) && picks.days.every((day, i) => !period.need(day) || set[i])) return row("Period", "all dates", describe(set, picks.days) + " only picks what to count");
      // "July compared with the whole year" needs one result for each.
      if (q.contrast && others.some((o) => o.dated)) return row("Period", "all dates", "another result covers " + period.text);
      row("Period", "all dates", "your question names " + period.text);
      return flag("missing", "Your question names " + period.text + ". The query " + (set?.some(Boolean) ? "uses " + describe(set, picks.days) + " only to pick what to count, and then covers all dates." : "covers all dates."));
    }
    let matched = false, uneven = "";
    const problems = [];
    const problem = (d, kind, text) => problems.push({ d, kind, text });
    for (const d of constrained) {
      const c = covered(d), text = describe(c.total, d.days);
      if (c.unread) {
        row("Period", d.name, "the AI wrote a date rule that code cannot read", "ai");
        problem(d, "partial", "Code cannot read the date rule in this query, so the period is not checked.");
        continue;
      }
      if (!period.named) {
        if (c.total.every(Boolean)) row("Period", text, "all the data");
        else if (keptPeriod(d, c)) row("Period", text, "kept from the earlier question");
        else if (/\b(latest|last|recent|current|newest|previous|first|earliest|oldest|complete|full|so far|today|modern|early|late|summer|winter|spring|autumn|fall|holiday\w*|quarter|month|half|decade)\b/i.test(q.text)) row("Period", text, "the AI chose these dates", "ai");
        else {
          row("Period", text, "your question names no period");
          flag("unasked", "The query covers only " + text + ". Your question names no period.");
        }
        matched = true;
        continue;
      }
      // "placed in 1996 and received in 1997" gives each date its own period.
      const named = about.size > 1 && about.has(d) ? period.only(period.places.filter((p) => about.get(d).includes(p))) : period;
      const need = d.days.map((x) => named.need(x)), may = d.days.map((x) => named.may(x));
      if (!need.some(Boolean)) continue;
      const set = pickedDays(d), lost = Uint8Array.from(need, (n, i) => (n && !c.total[i] && !set[i] ? 1 : 0));
      const exact = c.sets.some((s) => need.every((n, i) => !n || s[i]) && s.every((v, i) => !v || may[i]));
      // A comparison may start from an earlier period, but nothing after the last day it names belongs to it.
      const last = need.lastIndexOf(true), wide = c.total.some((v, i) => v && !may[i] && !(period.comparing && i < last));
      if (lost.some(Boolean)) {
        const none = !c.total.some((v, i) => v && need[i]);
        if (none) problem(d, "missing", "Your question names " + named.text + ". The query covers " + text + ".");
        else problem(d, "partial", "Your question names " + named.text + ". The query leaves out " + describe(lost, d.days) + ".");
      } else if (wide && !exact) problem(d, "missing", "Your question names " + named.text + ". The query also covers other dates: " + text + ".");
      else if ((uneven = c.mixed(need, may))) problem(d, "missing", "Your question names " + named.text + ". " + uneven);
      else {
        matched = true;
        row("Period", text, "matches your question");
        continue;
      }
      row("Period", text, "your question names " + named.text);
    }
    const due = (d) => (strong.size ? strong : defaults).has(d);
    // One date that fits does not excuse another that the question asks about.
    const open = matched ? problems.filter((p) => due(p.d)) : problems.slice(0, 1);
    for (const p of open) flag(p.kind, p.text);
    if (!matched && !open.length) flag("missing", "Your question names " + period.text + ". Code cannot find it in the query.");
  }
  function keptPeriod(d, c) {
    const past = q.pastPeriod;
    if (past?.named && d.days.every((day, i) => !c.total[i] || past.may(day))) return true;
    return !!q.past && dateTests.filter((t) => t.date === d).every((t) => t.lits.every((v) => has(q.past, String(v).toLowerCase())));
  }

  function checkFilters() {
    const seen = new Set();
    for (const t of r.tests) {
      const group = t.group;
      if (group ? seen.has(group) : t.date) continue;
      if (!group) {
        const found = judge(t, seen);
        if (!found) continue;
        row("Filter", found.text, found.note);
        if (found.issue) flag(...found.issue);
        continue;
      }
      seen.add(group);
      const all = r.tests.filter((x) => x.group === group), found = all.map((x) => (x.date ? null : judge(x, seen))).filter(Boolean);
      // A date rule on its own stands under Period.
      if (!found.length && all.every((x) => x.date) || (!found.length && !group.free)) continue;
      const text = spoken(group.e), issue = !group.free && found.find((x) => x.issue)?.issue;
      row("Filter", text, issue || group.free ? "not in your question" : found[0]?.note || "part of the measure");
      if (issue) flag(...issue);
      if (group.free) flag("unasked", "The query counts every row where " + text + ". Your question does not ask for either one.");
    }
  }
  /** A rule in words, with its AND and OR. */
  function spoken(e) {
    if (e.k !== "bin" || !["and", "or"].includes(e.op)) {
      const t = r.leaves.get(e);
      return t ? show(t, columnsOf(t), t.lits.filter((v) => v !== undefined)) : "a computed value";
    }
    return parts(e, e.op).map((x) => (e.op === "and" && x.op === "or" ? "(" + spoken(x) + ")" : spoken(x))).join(" " + e.op + " ");
  }
  function columnsOf(t) {
    return [...new Set(t.cols.map((c) => r.column(c)).filter(Boolean))];
  }
  /** What to say about one test, or nothing when it needs no words. `issue` is the mismatch to flag. */
  function judge(t, seen) {
    const columns = columnsOf(t), sign = signature(t.e, r.name, r.args);
    const values = t.lits.filter((v) => v !== undefined);
    const text = show(t, columns, values), away = r.gone.length && r.dropped(t) !== (t.e.op === "!=" || !!t.e.no);
    const keeps = (away ? "The query leaves out rows where " : t.place === "filter" ? "The query keeps only rows where " : "The query counts only rows where ") + text + ". ";
    const extra = { text, note: "not in your question", issue: ["unasked", keeps + "Your question does not ask for that."] };
    const late = { text, note: "picks what to count, not the rows counted", issue: ["missing", "The query uses " + text + " only to pick what to count. Rows outside it still count."] };
    // Two columns compared with each other join tables, or define a measure such as "late".
    if (!values.length && t.e.k !== "null") {
      if (t.place !== "filter" || t.optional || t.e.k !== "bin" || t.e.op === "=" || !columns.length || t.nested || t.total || seen.has(sign)) return;
      seen.add(sign);
      return !columns.some((k) => mentions(k)) ? extra : t.pick === "shows" ? late : { text, note: "named in your question" };
    }
    const key = sign + values.join() + !!t.optional + !!away;
    if (seen.has(key)) return;
    seen.add(key);
    if (t.optional) {
      const asked = !t.total && t.e.k !== "null" && values.length && values.every((v) => reasonFor(q, r, v, columns, t));
      return { text, note: "limits a joined table, not the result", issue: asked && ["missing", "The query uses " + text + " only to look up a joined table. Rows outside it still count."] };
    }
    if (words.parts.has(sign) && t.pick !== "shows" && (t.place === "measure" || columns.some((k) => mentions(k)))) return;
    if (words.filters.has(sign)) return { text, note: "a declared default" };
    if (t.e.k === "null") {
      // Leaving out rows without a value for the measure or group changes nothing else.
      if (t.e.no && (columns.some((k) => mentions(k)) || columns.every((k) => usedElsewhere(k, t)))) return;
      if (columns.some((k) => mentions(k)) || t.total || /\b(no|not|never|without|missing|unknown|blank|empty|lack\w*)\b/i.test(q.text)) return { text, note: "named in your question" };
      return extra;
    }
    const reasons = values.map((v) => reasonFor(q, r, v, columns, t) || small(v, columns, t));
    if (!reasons.every(Boolean)) {
      const odd = values.filter((_, i) => !reasons[i]);
      return { text, note: "not in your question", issue: ["unasked", keeps + "Your question does not mention " + say([...new Set(odd.map(quoted))]) + "."] };
    }
    const wrong = values.map((v) => against(q, r, t, v, columns) || wrongWay(q, r, t, v, facing(t))).find(Boolean);
    if (wrong) return { text, note: "not what your question says", issue: ["missing", keeps + wrong] };
    const counted = (hit) => r.tests.some((o) => !o.pick && !o.optional && columnsOf(o).some((k) => columns.includes(k)) && o.lits.some(hit));
    if (t.pick === "picks" ? values.some(typed) && !counted(typed) : t.pick === "shows" && !counted((v) => values.includes(v))) return late;
    if (t.place === "filter" || !reasons.every((x) => x === "part of the measure")) return { text, note: reasons.find((x) => x.startsWith("kept")) || reasons[0] };
  }
  /** A name or a number that stands in the question itself. "Won" for position 1 only describes what is picked. */
  function typed(v) {
    return typeof v === "number" || /^-?[\d.]+$/.test(v) ? q.list.some((t) => /^\d/.test(t.raw) && +t.raw.replaceAll(",", "") === +v) : placesOf(q, r, v).length > 0;
  }
  /** 0, 1 and rank 1 are how SQL writes "won", "late" or "the most", so the column has to be in the question instead. */
  function small(v, columns, t) {
    // Having a race in every season is a count of ten seasons for ten years.
    if (t.total && /\b(every|all|each|both|consecutive|whole)\b/i.test(q.text) && family(t.cols)) return "counts every period";
    if (columns.some((k) => words.parts.has(k + "#" + v) && mentions(k))) return "the reviewed limit for this measure";
    if (![0, 1, 0.5, "0", "1", "true", "false"].includes(v) && !(t.over && +v === 2)) return "";
    if (t.total) return /\b(median|both|which|who|most|least|top|highest|lowest|best|worst|largest|smallest|biggest|leading|led|first|fastest|slowest|longest|shortest|fewest|greatest|never|any|only|at least|more than|main|busiest|repeat\w*|multiple|several|each)\b/i.test(q.text) ? "named in your question" : "";
    if (columns.some((k) => mentions(k))) return "named in your question";
    // A test that only keeps a division or a measure valid, such as distance > 0.
    return t.e.k === "bin" && t.place === "filter" && [">", "!=", "<"].includes(t.e.op) && +v === 0 && columns.every((k) => usedElsewhere(k, t)) ? "leaves out empty values" : t.place === "measure" && +v === 0 ? "part of the measure" : "";
  }
  function usedElsewhere(key, test) {
    return r.scopes.some((s) => [...(s.out?.values() || []), ...(s.group || [])].some((e) => {
      let hit = false;
      walk(r.full(e), (x) => void (x.k === "base" && r.column(x) === key && (hit = true)));
      return hit;
    })) || r.tests.some((t) => t !== test && t.e.k !== "null" && (!t.lits.length || test.e.k === "null") && t.cols.some((c) => r.column(c) === key));
  }
  function mentions(key) {
    const table = key.split(".")[0];
    for (const w of q.set) {
      const keys = words.means.get(w);
      if (keys && (keys.has(key) || (keys.has(table) && !general.has(w) && [...keys].every((k) => k.split(".")[0] === table)))) return true;
    }
    return false;
  }
  /**
   * An average named per flight counts an aircraft once for each of its flights. That is wrong for "the average seats of
   * the aircraft that flew". Only plain words for that are flagged: "average ... of the aircraft" or "per aircraft". An
   * aircraft that is only a group, a filter or part of a name, as in "per aircraft flight", leaves the question open.
   */
  function checkWeights() {
    if (!r.read.weighted.length || /\bweight/i.test(q.text)) return;
    // "On average" closes a sentence. Other averages start the words about one measure.
    const cuts = q.list.filter((t, i) => /^(average|avg|mean)$/i.test(t.raw) && q.list[i - 1]?.w !== "on").map((t) => t.at);
    const parts = (cuts.length ? cuts : [0]).map((at, i) => q.list.filter((t) => t.at >= at && t.at < (cuts[i + 1] ?? Infinity)));
    const before = q.list.filter((t) => t.at < cuts[0]);
    const means = (t, key) => !!words.means.get(t.w)?.has(key);
    const after = (t, lead) => lead.test(q.text.slice(0, t.at));
    const each = /\b(per|each|every|average|typical) $/i;
    const ends = (t) => /^ ?($|[,.;:?!()]|(that|which|in|on|by|for|at|from|used|with|and|is|was|are|were|did|when|where|during|across)\b)/i.test(q.text.slice(t.end));
    const groups = r.scopes.flatMap((s) => (s.group || []).flatMap((e) => leaves(r.full(e)))).map((c) => r.column(c)).filter(Boolean);
    // An answer that also averages the aircraft themselves gives both readings.
    // MAX per aircraft carries its seats over, as DISTINCT does. MAX per flight still counts the aircraft for each flight.
    const carried = (o, from, of) => {
      let fine = true;
      walk(from, (x) => {
        if (!x.over && !isAggregate(x)) return;
        let home, raw;
        for (const s of o.scopes) for (const e of s.out?.values() || []) walk(e, (y) => void (!home && y.at === x.at && y.n === x.n && ([home, raw] = [s, y])));
        const by = (home?.group || []).flatMap((e) => leaves(o.full(e))).map((c) => o.column(c));
        const perRow = Object.entries(rules.keys || {}).some(([t, keys]) => t.toLowerCase() === of && keys.some((k) => k.every((c) => by.includes(of + "." + c.toLowerCase()))));
        // The largest aircraft of an airline is not one value for each aircraft, so the group has to fix the value.
        if (x.over || !["min", "max"].includes(x.n) || !home || !raw.args.every(reach(home, [], home.grouped).fixed) || perRow) fine = false;
      });
      return fine;
    };
    const alone = (column, of) => !everywhere.some((o) => o.scopes.some((s) => [...(s.out?.values() || [])].some((e) => {
      let found = false;
      walk(e, (x) => {
        if (x.k !== "fn" || x.n !== "avg" || o.read.weighted.some((w) => w.at === x.at)) return;
        const from = o.full(x.args[0]);
        if (carried(o, from, of) && leaves(from).some((c) => o.column(c) === column)) found = true;
      });
      return found;
    })));
    for (const { row: of, repeats, column, same } of r.read.weighted) {
      if (same || !alone(column, of)) continue;
      const name = singular(of.split("_").at(-1)), noun = stem(name);
      const isRow = (t) => t.w === noun || (means(t, of) && !words.anywhere.has(t.w));
      const perRow = (list) => list.some((t) => (t.w === noun || means(t, of)) && after(t, each));
      const thing = (t) => means(t, repeats) && !means(t, of) && ends(t) && !groups.some((k) => means(t, k) || means(t, k.split(".")[0]));
      if (perRow(before) || parts.some((p) => perRow(p) && p.some((t) => means(t, column)))) continue;
      const open = !before.some(isRow), named = q.list.some((t) => means(t, column));
      // "Seats per aircraft", with nothing in between. "Average seats by airline with miles per aircraft" is about the miles.
      const per = (t) => {
        const gap = q.text.slice(0, t.at).match(/ (for )?(per|each|every) $/i);
        return !!gap && q.list.some((x) => x.end === gap.index && means(x, column));
      };
      // "The average age of the aircraft" is not about seats that are asked for elsewhere. "The destination" is one for each row, so only a plural averages over them.
      const whole = (p, t) => cuts.length && open && (!named || p.some((x) => means(x, column))) && /s$|^aircraft$/i.test(t.raw) && !p.some(isRow) &&
        /^\w+( (?!(by|with|for|per|in|on|from|at|to|than|as|and|or|plus|alongside|versus|vs)\b)\w+){1,4} of (all |the |all the )?$/i.test(q.text.slice(p[0].at, t.at));
      const about = parts.map((p) => !perRow(p) && p.find((t) => thing(t) && (per(t) || whole(p, t)))).find(Boolean);
      if (about) flag("missing", "Your question asks about each " + singular(about.raw.toLowerCase()) + ". The average counts one again for every " + name + " it belongs to.");
    }
  }
  function show(t, columns, values) {
    const label = columns.length ? say([...new Set(columns.map((k) => r.label(k)))]) : t.total ? "a total" : "a computed value";
    const e = t.e, list = values.map((v) => (typeof v === "number" ? v : v.replaceAll("%", "")));
    if (e.k === "null") return label + (e.no ? " is recorded" : " is missing");
    if (!values.length) return label + " differ";
    if (e.k === "between") return label + (e.no ? " is not" : " is") + " from " + list[0] + " to " + list.at(-1);
    if (e.k === "in" || e.k === "like") return label + (e.no ? " is not " : " is ") + new Intl.ListFormat("en", { type: "disjunction" }).format(list.map(String));
    if (e.k !== "bin") return label + " is computed";
    const op = facing(t);
    return label + " " + ({ "=": "is", is: "is", "!=": "is not", "<": "is below", "<=": "is at most", ">": "is above", ">=": "is at least" }[op] || op) + " " + list.join(", ");
  }

  function checkNamed() {
    const plainText = (v) => flat(v).replaceAll("%", " ").trim().toLowerCase();
    const valuesOf = (o) => o.tests.flatMap((t) => t.lits.map(plainText));
    const mine = valuesOf(r);
    /**
     * Another result may hold what this one leaves out only when each has its own part of the question, such as JFK in
     * one and LGA in the other. A result without any limit of its own has lost the one that was asked for.
     */
    const elsewhere = (hit) => others.some((o) => o.tests.some((t) => {
      if (!t.lits.some((v) => hit(plainText(v)))) return false;
      if (q.contrast || t.place === "measure") return true;
      const keys = new Set(columnsOf(t)), theirs = valuesOf(o);
      const own = r.tests.filter((x) => !x.date && !x.optional && x.lits.some((v) => typeof v === "string" && !theirs.includes(plainText(v)) && placesOf(q, r, v).length));
      return own.some((x) => columnsOf(x).some((k) => keys.has(k))) || (own.length > 0 && /\band\b/i.test(q.text));
    }));
    const grouped = (key) => r.scopes.some((s) => (s.group || []).some((e) => {
      let hit = false;
      walk(r.full(e), (x) => void (x.k === "base" && r.column(x) === key && (hit = true)));
      return hit;
    }));
    // Values the model declares, longest first, so that "REG AIR" is not read as "AIR".
    let left = q.text;
    const taken = [];
    for (const { s, v } of words.values.flatMap((v) => v.spellings.map((s) => ({ s: flat(s), v }))).sort((a, b) => b.s.length - a.s.length)) {
      const re = new RegExp("(?<![A-Za-z\\d])" + s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?:'s|s)?(?![A-Za-z\\d])", "gi");
      for (const m of [...left.matchAll(re)]) {
        const word = m[0], shared = !/\s/.test(word) && (general.has(stem(word)) || words.means.has(stem(word)));
        // "ship mode" names a column and SHIP a value. Only capitals tell them apart.
        if (shared && !(word.length > 1 && word === word.toUpperCase())) continue;
        if (!/\s/.test(word) && word.length < 3 && word !== word.toUpperCase()) continue;
        left = left.slice(0, m.index) + " ".repeat(word.length) + left.slice(m.index + word.length);
        const same = words.values.filter((o) => o.spellings.some((x) => flat(x).toLowerCase() === s.toLowerCase()));
        taken.push([m.index, m.index + word.length]);
        const spelled = new Set(same.flatMap((o) => o.spellings.map((x) => flat(x).toLowerCase())));
        const named = (v) => spelled.has(v) || (spellings(r.names).get(v) || []).flat().some((x) => spelled.has(flat(x).toLowerCase()));
        if (mine.some(named) || elsewhere(named)) continue;
        if (q.contrast && same.some((o) => grouped(o.key))) continue;
        flag("missing", "“" + word + "” is in your question but not in this query.");
      }
    }
    // Every other word has to mean something this query reads.
    const known = (list) => {
      const out = new Set();
      for (const v of list) for (const entry of [[v], ...(spellings(r.names).get(v) || [])]) for (const s of entry) stems(s).forEach((w) => out.add(w));
      return out;
    };
    const lits = known(mine), numbers = new Set(r.numbers);
    // A number that another result uses as a limit belongs here as well. "Top 5" belongs to one list.
    for (const o of others) {
      const limits = new Set(o.tests.filter((t) => t.place === "filter" && !t.date).flatMap((t) => t.lits.map(Number)));
      for (const n of o.numbers) if (!limits.has(n) || q.contrast || r.limited) numbers.add(n);
    }
    const lost = [];
    // A query leaves sprints out by never reading them, so a known word after "leaving out" may be absent.
    const out = [...q.text.matchAll(/\b(leav\w+ out|exclud\w+|ignor\w+|not counting|except\w*( for)?|other than)\b[^.,;?!]*/gi)].map((m) => [m.index, m.index + m[0].length]);
    for (const t of q.list) {
      if (taken.some(([a, b]) => t.at >= a && t.end <= b)) continue;
      if (/^\d/.test(t.raw) || (amounts[t.raw.toLowerCase()] !== undefined && countLike(t))) {
        const a = q.amounts.find((x) => x.at === t.at);
        const used = [...a.forms, ...(a.percent ? [100 - a.n, 1 - a.n / 100] : [])].some((x) => [...numbers].some((y) => near(x, y))) || everywhere.some((o) => o.tests.some((x) => x.lits.some((v) => oneOff(a, +v, x))));
        if (!used && !lits.has(t.w) && !mine.some((v) => has(v, t.raw))) lost.push({ ...t, number: true });
        continue;
      }
      if (lits.has(t.w) || (everyday(t) && !words.lacks.has(t.w)) || words.anywhere.has(t.w) || mine.some((v) => v.length > 3 && v.includes(t.raw.toLowerCase()) && t.raw.length > 3)) continue;
      if (t.raw.length === 1) continue;
      if (asks.list.some((x) => !x.ok && x.names.includes(t.w) && t.at >= x.at && t.end <= x.end && elsewhereSplit(x))) continue;
      if (/^(week(end|day)s?)$/i.test(t.raw) && /%[wu]/.test(query.sql)) continue;
      // "summer, June through August" has its months checked as a period.
      if (/^(summer|winter|spring|autumn|fall)$/i.test(t.raw) && dateTests.length) continue;
      const keys = words.means.get(t.w);
      // Another result may hold another measure, but not a limit that this one lacks altogether.
      if (keys && (r.touches(keys) || others.some((o) => o.touches(keys) && (r.limited || !o.limits(keys))) || out.some(([a, b]) => t.at >= a && t.end <= b))) continue;
      if (elsewhere((v) => known([v]).has(t.w))) continue;
      lost.push(t);
    }
    const groups = [];
    for (const t of lost) {
      const last = groups.at(-1);
      if (last && !t.number && !last.number && q.text.slice(last.end, t.at).trim() === "") last.end = t.end;
      else groups.push({ ...t });
    }
    // "Podiums" are positions 1 to 3, so a query that stops at 1 counts something else.
    for (const [w, range] of Object.entries(words.numbers)) {
      const [from, to] = range;
      if (to === undefined || !stems(w).every((x) => q.set.has(x))) continue;
      const named = [...r.used].some((k) => stems(split(k.split(".")[1])).includes(stem(w)));
      if (!named && r.tests.some((x) => x.lits.some((v) => +v === from)) && ![to, to + 1].some((n) => numbers.has(n))) flag("missing", "“" + w + "” means " + from + " to " + to + ", which is not in this query.");
    }
    // "the hybrid era, 2014 to 2021" says itself what the name means.
    const explained = (g) => q.period.spans.some((p) => p.at > g.end && /^( \w+){0,2} ?[,(:] ?(from |between |the )*$/.test(q.text.slice(g.end, p.at)));
    for (const g of groups.filter((g) => !explained(g))) flag("missing", "“" + q.text.slice(g.at, g.end) + "” is in your question but not in this query.");
  }
  /** "top five" and "more than three" give a number. "one of" and "two regions differ" mostly do not. */
  function countLike(t) {
    if (["one", "first", "second", "third", "half", "both", "pair", "couple", "single"].includes(t.raw.toLowerCase())) return false;
    return (/\b(top|highest|lowest|largest|smallest|most|least|fewest|best|worst)\b/i.test(q.text) || !/\bthe\s*$/i.test(q.text.slice(0, t.at))) && /\b(top|first|last|bottom|than|least|most|which|the|show|best|worst|exactly|largest|highest|lowest|over|under)\s*$/i.test(q.text.slice(0, t.at));
  }

  /** The splits that the question asks for, each with whether this query answers it, and the steps that the query has. */
  function splitsAsked() {
    const cols = new Set(), winners = new Set();
    const note = (e, to = cols) => leaves(r.full(e)).forEach((x) => r.column(x) && to.add(r.column(x)));
    for (const s of r.scopes) {
      for (const e of r.keys(s)) note(e);
      if (s.distinct || !(s.group || []).length) for (const e of r.shown(s)) if (!hasTotal(e)) note(e);
      for (const e of s.out?.values() || []) if (!hasTotal(e) && r.steady(s, e, true)) note(e, winners);
      for (const e of s.out?.values() || []) walk(e, (x) => void (x.over?.partition || []).forEach((y) => note(y)));
    }
    const steps = grains(), named = grains(true);
    // Grouping by the name of an airport splits by the column that joins to it as well.
    const joined = new Set(), summed = new Set();
    for (const s of r.scopes) {
      const split = new Set();
      for (const e of [...(s.group || []), ...r.keys(s)]) walk(r.full(e), (x) => void (x.k === "base" && split.add(x.r)));
      for (const { l, r: right } of s.eqs)
        for (const [a, b] of [[l, right], [right, l]]) if (a.k === "base" && b.k === "base" && split.has(a.r) && r.column(b)) joined.add(r.column(b));
      for (const e of s.out?.values() || [])
        walk(e, (x) => {
          if (x.k !== "fn" || !isAggregate(x) || x.distinct) return;
          for (const a of x.args) walk(r.full(a), (y) => void (y.k === "base" && r.column(y) && summed.add(r.column(y))));
        });
    }
    const lower = q.text.toLowerCase(), list = [];
    /** Whether the result has the step that a calendar word means. `after` is the text behind the word. */
    const stepped = (w, after, which) => {
      const wide = /^\s*of (the |each |a )?(week|month|year)/.test(after) ? ["weekday", "day of the month", "month of the year"] : [];
      return (which ? named : steps).some((g) => [...(accepted[w] || []), ...wide].includes(g));
    };
    // "per month" and "monthly" ask for a split or for an average over months. "per flight" asks for neither.
    for (const m of lower.matchAll(/\bper[\s-]+(?:(?!by|in|for|each|every|and)[a-z]+[\s-]+)?(day|week|month|quarter|year|season|decade|weekday)s?\b|\b(daily|weekly|monthly|quarterly|yearly|annual)(ly)?\b/g)) {
      const word = m[1] || Object.keys(regroupWords).find((k) => regroupWords[k].split(" ").includes(m[2]));
      const end = m.index + m[0].length, split = stepped(stem(word), lower.slice(end));
      list.push({ word, names: [stem(word)], cue: m.index, at: m.index, end, split, ok: split || brief(stem(word)) || averaged(word) });
      if (m[1]) also(m.index, end);
    }
    // "Per carrier and month" asks for two splits. In "the average delay per flight and month" the flights are divided by.
    for (const m of lower.matchAll(/\bper[\s-]+(?=((?:[a-z]+[\s-]*){1,3}))/g)) {
      const after = m.index + m[0].length, behind = tokens(m[1]), from = list.length;
      if (list.some((x) => x.at === m.index)) continue;
      const end = ask(behind, m.index, after, false, false);
      if (end) also(m.index, end);
      if (end && (list.length === from + 1 || r.averages)) list.splice(from, 1);
    }
    // The words behind a cue are only looked at, since "what were sales by month" holds two cues.
    for (const m of lower.matchAll(/\b(by|each|every|which|what)\s+(?=((?:[a-z]+[\s-]*){1,3}))/g)) {
      const which = /^wh/.test(m[1]), before = lower.slice(0, m.index), after = m.index + m[0].length, behind = tokens(m[2]);
      // "Count every flight" names what to count.
      if (/^e/.test(m[1]) && /\b(count|counting|include|including) $/.test(before)) continue;
      while (amounts[behind[0]?.raw] !== undefined) behind.shift();
      while (!which && /^(the|of|single|individual|calendar)$/.test(behind[0]?.raw) && behind.some((x) => timeWords.has(x.w))) behind.shift();
      if (m[1] === "by" && ordering(before, behind[0])) continue;
      if (which && !behind.slice(0, 1).some((x) => timeWords.has(x.w) || Object.keys(r.model.tables).some((k) => words.means.get(x.w)?.has(k.toLowerCase())))) continue;
      const end = ask(behind, m.index, after, which, m[1] === "by" && lits(m[2]));
      if (end) also(m.index, end, which);
    }
    // A month of a year lies in that year, so "by year and month" needs no second column.
    const wider = { day: ["month", "quarter", "year", "season", "decade"], month: ["quarter", "year", "season", "decade"], quarter: ["year", "season", "decade"], year: ["decade"] };
    for (const x of list) if (!x.ok && list.some((y) => y !== x && y.cue === x.cue && y.split) && steps.some((g) => wider[g]?.some((w) => x.names.at(-1) === stem(w)))) x.ok = x.split = true;
    const bare = [...r.outermost()].every((s) => ![...r.keys(s), ...r.shown(s)].map((e) => r.full(e)).some((e) => !hasTotal(e) && leaves(e).length));
    return { list, steps, bare };

    /** Notes one split and returns where its words end. `more` marks the second one of "by carrier and month". */
    function ask(behind, cue, after, which, named, more) {
      let n = 0;
      while (n < behind.length && (words.means.has(behind[n].w) || timeWords.has(behind[n].w)) && !/^(in|on|for|and|with|from|of|to|at)$/.test(behind[n].raw)) n++;
      if (!n || behind.slice(0, n + 1).some((x) => x.w === stem("date"))) return;
      // "By month and flight count" and "by customer and orders" go on with a measure.
      if (more && (!/^\s*($|[^a-z\s]|(in|on|for|and|or|with|from|of|to|at|during|between|over|since|by|using|as|where|when|versus|vs|then)\b)/.test(lower.slice(after + behind[n - 1].end)) || behind.slice(0, n).every((x) => /[^s]s$/.test(x.raw) && !timeWords.has(x.w) && keysOf(x).some((k) => !k.includes("."))))) return;
      // "Which day" asks for a winner. "By day" asks for a split.
      const held = which ? new Set([...cols, ...winners]) : cols, names = behind.slice(0, n);
      const divided = (word) => (timeWords.has(word.w) ? stepped(word.w, lower.slice(after + word.end), which) : keysOf(word).some((k) =>
        k.includes(".") ? held.has(k) || joined.has(k) || [...held].some((c) => c.split(".")[0] === k.split(".")[0] && /name$/.test(c)) : [...held].some((c) => c.split(".")[0] === k)));
      const answered = (word) => (timeWords.has(word.w) ? brief(word.w) || r.tests.some((t) => t.total && family(t.cols)) : keysOf(word).some((k) => summed.has(k)));
      const split = names.some(divided), at = after + names[0].at, end = after + names.at(-1).end;
      list.push({ word: q.text.slice(at, end), names: names.map((x) => x.w), cue, at, end, which, apart: true, split, ok: split || names.some(answered) || named });
      return end;
    }
    /** The further splits of one cue, as in "by carrier and month" and "by carrier, origin and month". */
    function also(cue, end, which) {
      const m = /^((?:\s*,\s*[a-z]+(?:[ -][a-z]+)?)*)\s*,?\s+and\s+(?:the\s+)?((?:[a-z]+[\s-]*){1,3})/.exec(lower.slice(end));
      // "By month and the number of flights" goes on with a measure.
      if (!m || /^(number|count|amount|sum|total|share|percentage|average|rate) of\b/.test(m[2])) return;
      for (const x of m[1].matchAll(/[a-z][a-z -]*/g)) ask(tokens(x[0]), cue, end + x.index, which, false, true);
      ask(tokens(m[2]), cue, end + m[0].length - m[2].length, which, false, true);
    }
    function keysOf(word) {
      return [...(words.means.get(word.w) || [])];
    }
    /**
     * Whether "by" says what to order or divide by. "Rank airports by flights" and "the top customers by orders" do.
     * "The highest delay by month" does not, because its result is no list of delays.
     */
    function ordering(before, word) {
      if (timeWords.has(word?.w)) return /\b(rank|sort|arrang)\w* $/.test(before);
      if (/\b(rank\w*|sort\w*|arrang\w*|ordered|multipl\w+|divid\w+|led|followed)\b(?:(?!\bby\b)[^,.?!])*$/.test(before)) return true;
      const top = /\b(?:top|highest|lowest|largest|most|biggest)\b((?:(?!\bby\b)[^,.?!])*)$/.exec(before);
      return !!top && tokens(top[1]).some((x) => keysOf(x).some((k) => (k.includes(".") ? cols.has(k) : [...cols].some((c) => c.split(".")[0] === k && /(name|key|id|code)$/.test(c)))));
    }
  }
  /** Whether another result answers a split that this one lacks, and the question sets the two apart. */
  function elsewhereSplit(x) {
    const held = others.filter((o) => o.splits(words.means, x.names));
    // Two results may share "by month and carrier", each with one of them.
    const rest = asks.list.filter((y) => y.split && y.cue === x.cue && !y.names.some((w) => x.names.includes(w)));
    const mine = r.shownTotals(/\b(how many|number|numbers|count|counts|volume)\b/i.test(q.text));
    // The rate by month and the count by carrier are no two views of one measure.
    const view = (o) => { const theirs = o.shownTotals(true); return [...mine].every((x) => theirs.has(x)); };
    return held.length > 0 && (x.which || separate(x) || (rest.length > 0 && held.some((o) => !rest.some((y) => o.splits(words.means, y.names)) && view(o))));
  }
  /**
   * "By month and by carrier" asks for two splits, and "by carrier, with the overall rate" for a split and a total. "The
   * monthly rate and the monthly number of flights" asks for one split of both.
   */
  function separate(x) {
    const text = q.text.toLowerCase(), alike = (y) => y.names.some((w) => x.names.includes(w)), same = asks.list.filter(alike);
    const between = (a, b) => text.slice(Math.min(a.end, b.end), Math.max(a.cue, b.cue));
    if (asks.list.some((y) => y.split && !alike(y) && same.every((o) => /\b(and|or|then|also|versus|vs)\b|[,;.?]/.test(between(o, y))))) return true;
    // "For each month, what was the rate and how many flights were there?" asks for both by month.
    if (!asks.bare || same.some((o) => o.apart && /^\W*(?:(?:for|in|at|on|during|within)\s+)?$/.test(text.slice(0, o.cue)))) return false;
    // The parts of a question that have a verb of their own, that name the whole, or that are compared.
    const cut = new RegExp("[;.?!]|\\b(?:and|but)\\s+(?=(?:how|what|which|who|when|where|show|list|give|is|are|was|were|did|do|does)\\b)|\\b(?:and|plus|with|beside|alongside|than|to)\\s+(?=(?:the |an? |its |their |all )*(?:overall|whole|entire|combined)\\b)|\\b(?:versus|vs|against" + (/\bcompar/.test(text) ? "|with|to" : "") + ")\\b", "g");
    const cuts = [...text.matchAll(cut)].map((m) => [m.index, m.index + m[0].length]), starts = [0, ...cuts.map((c) => c[1])];
    return starts.some((from, i) => {
      const to = cuts[i]?.[0] ?? text.length, part = text.slice(from, to);
      return !same.some((o) => o.cue < to && o.end > from) && (/\b(overall|whole|entire|combined)\b/.test(part) || tokens(part).length > 1);
    });
  }

  function checkGrouping() {
    const { list, steps } = asks, split = steps.filter(Boolean), wanted = list.filter((x) => !x.ok), met = list.some((x) => x.split);
    const grows = [...r.outermost()].some((s) => r.growing(s)), before = flags.length;
    // "By SHIP" names a value, which is missing already.
    for (const x of wanted) if (!flags.some((f) => f.text.startsWith("“" + x.word + "”")) && !elsewhereSplit(x)) {
      const timed = timeWords.has(x.names.at(-1));
      flag("missing", "Your question asks for each " + x.word + ". " + (timed && (unread || steps.includes("")) ? "Code cannot tell which step the query uses." : timed && split.length ? "The query splits by " + say(split) + "." : "The query does not split by it."));
    }
    if (grows && flags.length === before) flag("missing", "The query shows a running total, which grows from row to row. Your question does not ask for one.");
    const last = r.outermost(), by = (s) => (r.windows(s) ? (last.has(s) ? r.keys(s) : []) : s.group || []);
    const shown = [...new Set(r.scopes.flatMap((s) => by(s).flatMap((e) => {
      const out = [];
      walk(r.full(e), (x) => void (x.k === "base" && r.column(x) && out.push(x)));
      const d = family(out);
      const step = d && grain([e], d);
      return d ? [d.name + (step ? " by " + step : "")] : out.map((x) => r.label(r.column(x)));
    })))];
    const fits = shown.length && met && !wanted.length && !grows;
    row("Grouping", shown.length ? say(shown) : "none", fits ? "as your question asks" : "", fits ? "code" : "ai");
  }
  /** "Flights per day" as one number: a total divided by a count of days, or an average over a query with one row a day. */
  function averaged(word) {
    const over = usedDates.size ? [...usedDates.keys()] : [...defaults], step = accepted[stem(word)][0];
    // The number of months in a period is a plain number in SQL, such as 12.0. Any other number only changes the unit.
    const steps = (n) => over.some((d) => {
      const { total } = covered(d), days = d.days.filter((_, i) => total[i]);
      return step === "week" ? Math.abs(n - days.length / 7) < 1 : new Set(days.map(calendarSteps[step])).size === n;
    });
    const time = (e) => family(leaves(r.full(e)));
    const size = { day: 1, week: 7, month: 30.44, quarter: 91.3, year: 365.25, decade: 3652 };
    /** Whether a divisor counts the step that was asked for. A number of days divided by 7 is a number of weeks. */
    const counts = (e) => {
      const units = [], by = [];
      walk(e, (y) => {
        if (y.k === "fn" && y.n === "julianday") units.push("day");
        if (y.k === "bin" && y.op === "/" && strip(y.r)?.k === "lit") by.push(+bare(strip(y.r).v));
      });
      for (const { fn } of r.totalsIn(e)) {
        const d = fn.n === "count" && fn.distinct && family(fn.args.flatMap(leaves));
        if (!d) continue;
        const unit = grain(fn.args, d);
        if (unit) units.push(unit);
        else unread = true;
      }
      const factor = by.reduce((a, b) => a * b, 1);
      return units.some((unit) => (unit === step && factor === 1) || Math.abs((size[unit] * factor) / size[step] - 1) < 0.05);
    };
    return r.scopes.some((s) => {
      const d = (s.group || []).map(time).find(Boolean);
      if (d && accepted[stem(word)].includes(grain(s.group.filter((e) => time(e) === d), d))) return true;
      return [...(s.out?.values() || [])].some((e) => {
        let hit = false;
        walk(r.full(e), (x) => {
          if (x.k !== "bin" || x.op !== "/" || !(hasTotal(x.l) || r.totalsIn(x.l).length)) return;
          if (!hasTotal(x.r) && !leaves(x.r).length) walk(x.r, (y) => void (["lit", "param"].includes(y.k) && steps(+(y.k === "lit" ? bare(y.v) : r.args[y.arg])) && (hit = true)));
          if (counts(x.r)) hit = true;
        });
        return hit;
      });
    });
  }
  /**
   * The step of each date that the result shows, such as month or year. An empty text is a step code cannot read. A
   * grouped result is divided by its keys, whatever else it shows. `winner` adds the day beside a MAX.
   */
  function grains(winner) {
    const of = (values) => words.dates.flatMap((d) => {
      const mine = values.map((e) => r.full(e)).filter((e) => {
        const at = [];
        walk(e, (x) => void (x.k === "base" && at.push(x)));
        return !hasTotal(e) && family(at) === d;
      });
      if (!mine.length) return [];
      // A result with a month and a day in it shows days. Its months count only when the question speaks of both.
      const step = grain(mine, d), said = !step || new RegExp("\\b(" + step.split(" ")[0] + "|" + (regroupWords[step] || step).replace(" ", "|") + ")", "i").test(q.text);
      return [...new Set([step, ...(said ? mine.map((e) => grain([e], d)) : [])])];
    });
    const shown = of([...r.outermost()].flatMap((s) => [...r.keys(s), ...(winner ? [...(s.out?.values() || [])].filter((e) => r.steady(s, e, true)) : (s.group || []).length ? [] : r.shown(s))]));
    // "In each month, the busiest day" ranks inside a month that the result need not show.
    const ranked = of(r.scopes.flatMap((s) => [...(s.out?.values() || [])].flatMap((e) => {
      const out = [];
      walk(e, (x) => void (x.over?.partition && out.push(...x.over.partition)));
      return out;
    })));
    return shown.length ? [...shown, ...ranked] : of(r.scopes.flatMap((s) => [...r.keys(s), ...(s.distinct ? r.shown(s) : [])]));
  }
  /** The calendar step that some expressions divide the days into, found by comparing the two ways of dividing. */
  function grain(list, d) {
    const cols = list.map((e) => each(e, d.days, reader(d), r.args));
    if (cols.some((c) => c.includes(unknown))) return "";
    const limits = dateTests.some((t) => t.date === d && t.set) ? covered(d).total : null;
    const days = d.days.map((day, i) => ({ day, key: cols.map((c) => c[i]).join("|") })).filter((_, i) => !limits || limits[i]);
    const same = (f) => {
      const to = new Map(), back = new Map();
      return days.every(({ day, key }) => {
        const v = f(day);
        if (!to.has(key)) to.set(key, v);
        if (!back.has(v)) back.set(v, key);
        return to.get(key) === v && back.get(v) === key;
      });
    };
    const found = Object.entries(calendarSteps).find(([, f]) => same(f));
    if (found) return found[0];
    // Weeks are read on every day from the first covered one to the last, because a rule for some weekdays leaves gaps.
    const from = d.days.indexOf(days[0].day), to = d.days.indexOf(days.at(-1).day), runs = [];
    for (let i = from; i <= to; i++) {
      const key = cols.map((c) => c[i]).join("|");
      if (runs.at(-1)?.key === key) runs.at(-1).days.push(d.days[i]);
      else runs.push({ key, days: [d.days[i]] });
    }
    // A week is seven days, except where the period or the year cuts it.
    const cut = ({ days: [a, ...rest] }, i) => !i || i === runs.length - 1 || (a.m === 1 && a.d === 1) || ((rest.at(-1) || a).m === 12 && (rest.at(-1) || a).d === 31);
    const weekly = runs.every((x, i) => x.days.length === 7 || (x.days.length < 7 && cut(x, i)));
    return weekly && new Set(runs.map((x) => x.key)).size === runs.length ? "week" : "";
  }
  /** One month needs no split by month. */
  function brief(word) {
    const most = { day: 1, week: 7, month: 31, quarter: 92, year: 366, season: 366, decad: 3653 }[word] || 0;
    if (words.dates.some((d) => [...d.columns.keys()].some((k) => r.used.has(k)) && d.days.length <= most)) return true;
    return dateTests.some((t) => t.set && covered(t.date).total.reduce((a, b) => a + b, 0) <= most);
  }
  function lits(text) {
    return r.tests.some((t) => t.lits.some((v) => v !== "" && text.includes(flat(v).toLowerCase())));
  }

  /** The kinds of total inside a column of a grouped query, as seen from the query around it. */
  function checkRegroup() {
    for (const s of r.scopes)
      for (const e of s.out?.values() || [])
        walk(e, (x) => {
          if (x.k !== "fn" || !["sum", "avg", "total"].includes(x.n) || x.args.length !== 1) return;
          // A window works on finished groups, so avg(avg(x)) OVER () needs no subquery.
          const direct = x.over && s.group?.length && (ratio(x.args[0]) || distinct(x.args[0])) ? [{ value: x.args[0], scope: s }] : [];
          for (const c of [...direct, ...plain(x.args[0])]) {
            const rel = r.read.rels.get(c.r);
            if (!c.value && (!rel || rel.table || !rel.within?.group?.length)) continue;
            const inner = c.value ? c : follow(rel, c.c);
            if (!inner) continue;
            const kind = ratio(inner.value) ? "average" : distinct(inner.value);
            if (!kind) continue;
            const groups = inner.scope.group.flatMap((g) => {
              const out = [];
              walk(r.full(g), (y) => void (y.k === "base" && out.push(y)));
              return out;
            });
            if (x.n === "avg" && asksPerGroup(groups)) continue;
            if (kind === "average") flag("regroup", "The query " + (x.n === "avg" ? "averages" : "adds up") + " averages of smaller groups. Large and small groups then count the same.");
            else if (x.n === "avg" || !fixes(inner.scope, kind, inner.scope.group)) flag("regroup", "The query " + (x.n === "avg" ? "averages" : "adds up") + " different " + r.label(r.column(kind) || "x.values").replace(/ ?key$/, "") + " counts of smaller groups. One can be counted more than once.");
          }
        });
  }
  /** Columns that are totalled as they are. A rate multiplied by its own count is a proper weighted total. */
  function plain(e) {
    e = strip(e);
    if (e?.k === "base") return [e];
    if (e?.k === "bin" && ["+", "-"].includes(e.op)) return [...plain(e.l), ...plain(e.r)];
    if (e?.k === "bin" && ["*", "/"].includes(e.op) && ["lit", "param"].includes(strip(e.r)?.k)) return plain(e.l);
    if (e?.k === "case") return e.whens.flatMap((w) => plain(w[1]));
    return [];
  }
  function follow(rel, c) {
    let value = rel.out?.get(c), scope = rel.within;
    for (let i = 0; i < 20 && strip(value)?.k === "base"; i++) {
      const next = r.read.rels.get(strip(value).r);
      if (!next || next.table || !next.within) return null;
      value = next.out.get(strip(value).c);
      scope = next.within;
    }
    return value && { value, scope };
  }
  function ratio(e) {
    e = strip(e);
    if (e?.k === "fn" && e.n === "avg" && !e.over) return true;
    if (e?.k === "bin" && e.op === "/") return hasTotal(e.l) && hasTotal(e.r);
    if (e?.k === "bin" && ["*", "-", "+"].includes(e.op)) return ratio(e.l) || ratio(e.r);
    return false;
  }
  function distinct(e) {
    e = strip(e);
    if (e?.k === "fn" && e.n === "count" && e.distinct) return strip(e.args[0])?.k === "base" ? strip(e.args[0]) : strip(e.args[0])?.k === "case" ? strip(strip(e.args[0]).whens[0][1]) : { k: "other" };
    return null;
  }
  /** Whether each counted thing falls in one group only, such as an order in its month. */
  function fixes(scope, counted, groups) {
    if (counted.k !== "base") return false;
    const known = new Set([counted.r + "." + counted.c]), rows = new Set();
    for (let more = true; more; ) {
      more = false;
      for (const rel of scope.rels) if (!rows.has(rel.id) && rel.keys?.some((k) => k.every((c) => known.has(rel.id + "." + c)))) more = !!rows.add(rel.id);
      for (const { l, r: right } of scope.eqs)
        for (const [a, b] of [[l, right], [right, l]])
          if (a.k === "base" && b.k === "base" && !known.has(b.r + "." + b.c) && (rows.has(a.r) || known.has(a.r + "." + a.c))) more = !!known.add(b.r + "." + b.c);
    }
    return groups.every((g) => {
      let ok = true;
      walk(g, (x) => void (x.k === "base" && !rows.has(x.r) && !known.has(x.r + "." + x.c) && (ok = false)));
      return ok;
    });
  }
  /** "average monthly rate" and "average of each carrier's delay" do ask for an average of averages. */
  function asksPerGroup(groups) {
    const text = q.text.toLowerCase();
    if (!/\b(average|mean|typical\w*)\b/.test(text)) return false;
    if (/\b(average|mean) (of|across) (the |each |all |every |\w+ (rates|averages))/.test(text)) return true;
    if (/\b(rolling|moving|running|trailing)\b/.test(text)) return true;
    const near = [...text.matchAll(/\b(?:per|each|every|across|a)\s+((?:[a-z]+\s*){1,3})/g)].flatMap((m) => stems(m[1]));
    return groups.some((g) => {
      const key = r.column(g);
      if (!key) return false;
      if (words.dates.some((d) => d.columns.has(key))) return Object.entries(regroupWords).some(([w, more]) => near.includes(stem(w)) || more.split(" ").some((x) => new RegExp("\\b(average|mean) " + x).test(text))) || near.includes("season");
      return near.some((w) => words.means.get(w)?.has(key) || words.means.get(w)?.has(key.split(".")[0]));
    });
  }

  /**
   * The roles that the question ties to a shared lookup table, as in "supplier country", "country of the supplier" and
   * "suppliers in France". "Which country won the most races" has the word race, but does not ask for its country.
   */
  function roleAsked(table, names, text) {
    const terms = new Set([...words.means].filter(([, keys]) => [...keys].some((k) => k === table || k.startsWith(table + "."))).map(([w]) => w));
    const links = r.scopes.flatMap((s) => s.eqs).filter(({ l, r: right }) => [l, right].every((x) => x.k === "base" && r.column(x))).map(({ l, r: right }) => [l, right].map((x) => r.column(x).split(".")[0]));
    // A region is reached through its countries, so its name says whose country is meant.
    const beyond = (t) => t === table || (links.some((x) => x.includes(table) && x.includes(t)) && !names.some(([k]) => k.toLowerCase().startsWith(t + ".")));
    const places = r.tests.filter((t) => t.cols.some((c) => r.column(c) && beyond(r.column(c).split(".")[0]))).flatMap((t) => t.lits.filter((v) => typeof v === "string").flatMap((v) => placesOf(q, r, v)));
    const out = [], term = (w) => terms.has(stem(w));
    for (const word of new Set(names.flatMap(([, list]) => list))) {
      const own = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "s?(?:'s|')?";
      const hit = [...text.matchAll(new RegExp("(?<![a-z])" + own + " (?:home )?([a-z]+)", "g"))].some((m) => term(m[1])) ||
        [...text.matchAll(new RegExp("([a-z]+)(?:'s|')? (?:(?:of|for) )?(?:(?:the|each|every|all|its|their) )?" + own + "(?![a-z])", "g"))].some((m) => term(m[1])) ||
        places.some((p) => new RegExp("(?<![a-z])" + own + " (?:based |located )?(?:in|from|of) (?:the )?$").test(text.slice(0, p.at)) || new RegExp("^ " + own + "(?![a-z])").test(text.slice(p.end)));
      if (hit && !term(word)) out.push({ word, keys: names.filter(([, list]) => list.includes(word)).map(([k]) => k) });
    }
    return out;
  }
  /**
   * The roles through which the result reads a lookup table. A country that is joined and never read says nothing, and
   * the region of a country reads that country.
   */
  function shownRoles(r, table, keys) {
    const refs = r.scopes.flatMap((s) => [...r.shown(s), ...r.keys(s), ...s.having].flatMap((e) => leaves(r.full(e))));
    refs.push(...r.tests.filter((t) => t.lits.length || !["=", "is"].includes(t.e.op)).flatMap((t) => t.cols));
    const read = new Set(refs.map((c) => c.r)), shown = new Set(refs.map((c) => r.column(c)).filter((k) => keys.includes(k)));
    const pairs = r.scopes.flatMap((s) => s.eqs).flatMap(({ l, r: right }) => [[l, right], [right, l]]).filter((x) => x.every((e) => e.k === "base"));
    const same = (x, y) => x.r === y.r && x.c === y.c;
    for (const [a, b] of pairs) {
      if (r.read.rels.get(a.r)?.table !== table) continue;
      // A customer and a supplier of one country share its row.
      const roles = [b, ...pairs.filter(([x]) => same(x, b)).map((x) => x[1])].map((c) => r.column(c)).filter((k) => keys.includes(k));
      if (read.has(a.r) || pairs.some(([x, y]) => x.r === a.r && !keys.includes(r.column(y)) && read.has(y.r))) roles.forEach((k) => shown.add(k));
    }
    return shown;
  }
  /** A shared lookup table, such as countries, reached from the supplier when the question means the customer. */
  function checkRoles() {
    for (const [table, roles] of Object.entries(words.roles)) {
      const names = Object.entries(roles), text = q.text.toLowerCase();
      const said = names.filter(([, list]) => list.some((w) => has(text, w) || has(text, w + "s")));
      const asked = roleAsked(table.toLowerCase(), names, text);
      const joins = r.scopes.flatMap((s) => s.eqs).map(({ l, r: right }) => [l, right].map((x) => (x.k === "base" && r.column(x)) || "")).filter((x) => x.some((c) => c.startsWith(table.toLowerCase() + ".")));
      const keys = names.map(([k]) => k.toLowerCase()), shown = shownRoles(r, table.toLowerCase(), keys);
      const lost = asked.filter((x) => !x.keys.some((k) => shown.has(k.toLowerCase())));
      const used = names.filter(([k]) => joins.some((pair) => pair.includes(k.toLowerCase())) || shown.has(k.toLowerCase()));
      const other = used.find(([k]) => !asked.some((x) => x.keys.includes(k)));
      // One result by customer country and one by supplier country split the question between them.
      const elsewhere = (x) => !other && others.some((o) => x.keys.some((k) => shownRoles(o, table.toLowerCase(), keys).has(k.toLowerCase())));
      if (used.length) for (const x of lost) if (!elsewhere(x)) flag("missing", other ? "The query uses the " + other[1][0] + "’s " + table + ". Your question names the " + x.word + "’s." : "Your question names the " + x.word + "’s " + table + ". The query does not show it.");
      for (const s of r.scopes)
        for (const { l, r: right } of s.eqs)
          for (const [a, b] of [[l, right], [right, l]]) {
            if (a.k !== "base" || b.k !== "base" || r.read.rels.get(a.r)?.table !== table.toLowerCase()) continue;
            const at = names.findIndex(([k]) => k.toLowerCase() === r.column(b));
            if (at < 0) continue;
            const [, list] = names[at], first = names[0][1][0];
            const fine = said.some(([k]) => k === names[at][0]) || (at === 0 && !said.some(([k]) => k !== names[0][0]) );
            const note = lost.length && !asked.some((x) => x.keys.includes(names[at][0])) ? "not what your question names" : said.some(([k]) => k === names[at][0]) ? "named in your question" : at === 0 ? "the default" : "not in your question";
            if (!rows.some((x) => x.label === "Role" && x.text === list[0])) row("Role", list[0], note);
            if (!lost.length && !fine && at !== 0) flag("missing", "The query uses the " + list[0] + "’s " + table + ". Your question means the " + first + "’s unless it says otherwise.");
          }
    }
  }
}
/** The value of a date column of this query on one day. */
const dayOf = (r, d) => (e, at) => {
  const part = d.columns.get(r.column(e));
  return !part ? unknown : part === "year" ? at.y : part === "month" ? at.m : part === "monthday" ? at.d : at.iso;
};
const hasTotal = (e) => {
  let found = false;
  walk(e, (x) => void ((x.over || isAggregate(x)) && (found = true)));
  return found;
};
const quarterOf = (d) => Math.ceil(d.m / 3);
const calendarSteps = {
  day: (d) => d.iso, month: (d) => d.y * 12 + d.m, quarter: (d) => d.y * 4 + quarterOf(d), year: (d) => d.y, decade: (d) => Math.floor(d.y / 10),
  weekday: (d) => d.dow, "month of the year": (d) => d.m, "quarter of the year": quarterOf, "day of the month": (d) => d.d,
};
/** The steps that a word in the question can mean. */
const accepted = Object.fromEntries(Object.entries({
  day: ["day"], week: ["week"], month: ["month", "month of the year"], quarter: ["quarter", "quarter of the year"], year: ["year"], season: ["year"], decade: ["decade"], weekday: ["weekday"],
}).map(([w, list]) => [stem(w), list]));
const timeWords = new Set(["day", "week", "month", "quarter", "year", "season", "decade", "weekday"].map(stem));

/**
 * The receipt of every query of one answer. Each query carries sql, parameters, measures, reviewed and read, as the
 * query checks return them. `names` lists the spellings of stored names. Nothing here reads a table row.
 */
export function receipts(model, names, question, previous, queries) {
  const q = readQuestion(question, previous, model);
  const readings = queries.map((x) => {
    const r = new Reading(q, model, names, x.parameters || [], x.read);
    r.numbers = numbersIn(x);
    r.first = r.read.limits.map((e) => (e.k === "param" ? +r.args[e.arg] : e.k === "lit" ? +e.v : NaN));
    r.dated = r.tests.some((t) => !t.optional && !t.pick && !t.nested && t.cols.length && r.words.dates.some((d) => t.cols.every((c) => d.columns.has(r.column(c)))));
    // Whether the query has a limit of its own besides a date or a declared default.
    r.limited = r.tests.some((t) => t.place === "filter" && !t.optional && !t.total && t.lits.length && !r.words.filters.has(signature(t.e, r.name, r.args)) && !r.words.dates.some((d) => t.cols.some((c) => d.columns.has(r.column(c)))));
    return r;
  });
  return queries.map((x, i) => compareOne(q, readings[i], x, readings.filter((_, j) => j !== i), model)).map((check) => check());
}
function numbersIn(query) {
  const out = new Set((query.parameters || []).map(Number).filter(Number.isFinite));
  for (const m of query.sql.replace(/'(?:''|[^'])*'/g, (s) => " " + s.slice(1, -1) + " ").matchAll(/(?<![\w.])\d+(?:\.\d+)?/g)) out.add(+m[0]);
  return out;
}
