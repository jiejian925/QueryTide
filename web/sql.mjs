// A small parser for the SQLite SELECT dialect the planner may use. Anything it cannot read is refused.
const words = new Set(
  "select from where group by having order limit offset union intersect except all distinct as on using join left right full inner outer cross natural and or not in is null like glob between case when then else end exists cast collate with over partition filter window asc desc escape values isnull notnull".split(" "),
);
const fail = (what) => {
  throw Error("Use simpler SQLite SELECT syntax near " + String(what ?? "the end").slice(0, 30) + ".");
};
function tokenize(sql) {
  const out = [];
  const lexer = /\s+|('(?:''|[^'])*')|(\d+(?:\.\d+)?(?:e[+-]?\d+)?|\.\d+)|([a-z_]\w*)|(\|\||<>|!=|<=|>=|==|<<|>>|[-+*\/%=<>(),.?&|~])/iy;
  while (lexer.lastIndex < sql.length) {
    const at = lexer.lastIndex, m = lexer.exec(sql);
    if (!m) fail(sql.slice(at));
    const pos = { from: at, to: lexer.lastIndex };
    if (m[1]) out.push({ t: "str", v: m[1], ...pos });
    else if (m[2]) out.push({ t: "num", v: m[2], ...pos });
    else if (m[3]) {
      const v = m[3].toLowerCase();
      out.push({ t: words.has(v) ? "word" : "id", v, ...pos });
    } else if (m[4]) out.push({ t: "op", v: m[4], ...pos });
  }
  return out;
}
export function parse(sql) {
  const toks = tokenize(sql);
  let i = 0, depth = 0, args = 0;
  const peek = (v, n = 0) => toks[i + n] && toks[i + n].t !== "str" && toks[i + n].v === v;
  const take = (...vs) => {
    if (!vs.every((v, n) => peek(v, n))) return false;
    i += vs.length;
    return true;
  };
  const need = (v) => take(v) || fail(toks[i]?.v);
  const id = () => {
    if (toks[i]?.t !== "id") fail(toks[i]?.v);
    return toks[i++].v;
  };
  /** Where a node sits in the source text, so that a caller can replace it. */
  const spot = (first) => [toks[first].from, toks[i - 1].to];
  const list = (f) => {
    const out = [f()];
    while (take(",")) out.push(f());
    return out;
  };
  const bin = (op, l, r) => ({ k: "bin", op, l, r });
  const isQuery = () => peek("select") || peek("with") || peek("values");
  const nested = (f) => {
    if (++depth > 60) fail("a deeply nested expression");
    const out = f();
    depth--;
    return out;
  };
  const expr = () => nested(or);
  function or() {
    let l = and();
    while (take("or")) l = bin("or", l, and());
    return l;
  }
  function and() {
    let l = not();
    while (take("and")) l = bin("and", l, not());
    return l;
  }
  function not() {
    if (peek("not") && !peek("exists", 1)) {
      i++;
      return { k: "un", op: "not", e: nested(not) };
    }
    return equality();
  }
  function equality() {
    const first = i;
    let l = compare();
    for (;;) {
      if (l.k === "bin" && !l.at) l.at = spot(first);
      if (take("=") || take("==")) l = bin("=", l, compare());
      else if (take("!=") || take("<>")) l = bin("!=", l, compare());
      else if (take("isnull")) l = { k: "null", e: l };
      else if (take("notnull") || take("not", "null")) l = { k: "null", e: l, no: true };
      else if (take("is")) {
        const no = take("not");
        if (take("null")) l = { k: "null", e: l, no };
        else if (take("distinct", "from")) l = bin(no ? "=" : "!=", l, compare());
        else l = bin(no ? "!=" : "is", l, compare());
      } else {
        const no = peek("not") && ["in", "like", "glob", "between"].some((v) => peek(v, 1)) && take("not");
        if (take("between")) {
          const lo = compare();
          need("and");
          l = { k: "between", e: l, lo, hi: compare(), no };
        } else if (take("in")) {
          need("(");
          if (isQuery()) l = { k: "in", e: l, q: query(), no };
          else l = { k: "in", e: l, list: peek(")") ? [] : list(expr), no };
          need(")");
        } else if (take("like") || take("glob")) {
          l = { k: "like", e: l, p: compare(), no };
          if (take("escape")) compare();
        } else return l;
      }
    }
  }
  const level = (ops, next) => () => {
    let l = next();
    for (let op; (op = ops.find((o) => peek(o))); ) {
      i++;
      l = bin(op, l, next());
    }
    return l;
  };
  function unary() {
    if (take("-")) return { k: "un", op: "-", e: nested(unary) };
    if (take("+")) return nested(unary);
    if (take("~")) return { k: "un", op: "~", e: nested(unary) };
    let e = primary();
    while (take("collate")) id();
    return e;
  }
  const concat = level(["||"], unary);
  const multiply = level(["*", "/", "%"], concat);
  const add = level(["+", "-"], multiply);
  const bits = level(["<<", ">>", "&", "|"], add);
  const compare = level(["<=", ">=", "<", ">"], bits);
  function primary() {
    const tok = toks[i], first = i;
    if (!tok) fail();
    if (tok.t === "num") return i++, { k: "lit", v: String(Number(tok.v)) };
    if (tok.t === "str") return i++, { k: "lit", v: tok.v };
    if (take("?")) return { k: "param", arg: args++ };
    if (take("null")) return { k: "lit", v: "null" };
    if (take("(")) {
      const out = isQuery() ? { k: "sub", q: query() } : expr();
      if (peek(",")) fail("a row value");
      need(")");
      return out;
    }
    if (peek("exists") || peek("not")) {
      const no = take("not");
      need("exists");
      need("(");
      const q = query();
      need(")");
      return { k: "exists", q, no };
    }
    if (take("case")) {
      const base = peek("when") ? null : expr(), whens = [];
      while (take("when")) {
        const c = expr();
        need("then");
        whens.push([c, expr()]);
      }
      if (!whens.length) fail("case");
      const other = take("else") ? expr() : null;
      need("end");
      return { k: "case", base, whens, other };
    }
    if (take("cast")) {
      need("(");
      const e = expr();
      need("as");
      let to = id();
      while (toks[i]?.t === "id") to += " " + id();
      if (take("(")) while (!take(")")) i++ < toks.length || fail();
      need(")");
      return { k: "cast", e, to };
    }
    // LEFT and RIGHT are join words. SQLite has no functions of those names.
    const name = id();
    if (take("(")) {
      const fn = { k: "fn", n: name, args: [] };
      if (take("*")) fn.star = true;
      else if (!peek(")")) {
        fn.distinct = take("distinct");
        fn.args = list(expr);
        if (take("order", "by")) list(ordering);
      }
      need(")");
      if (take("filter")) {
        need("(");
        need("where");
        fn.filter = expr();
        need(")");
      }
      if (take("over")) fn.over = take("(") ? windowed() : { named: id() };
      fn.at = spot(first);
      return fn;
    }
    if (take(".")) return { k: "col", t: name, c: id(), at: spot(first) };
    return { k: "col", c: name, at: spot(first) };
  }
  function ordering() {
    const e = expr();
    take("asc") || take("desc");
    if (take("nulls")) take("first") || need("last");
    return e;
  }
  function windowed() {
    const w = { partition: [], order: [] };
    if (toks[i]?.t === "id" && !["partition", "rows", "range", "groups"].includes(toks[i].v)) w.named = id();
    if (take("partition", "by")) w.partition = list(expr);
    if (take("order", "by")) w.order = list(ordering);
    // A frame changes which rows are included, not how often a row appears.
    const from = i;
    let open = 0;
    while (open || !peek(")")) {
      if (i >= toks.length) fail();
      if (peek("(")) open++;
      if (peek(")")) open--;
      i++;
    }
    w.whole = /unbounded preceding and unbounded following/.test(toks.slice(from, i).map((t) => t.v).join(" "));
    need(")");
    return w;
  }
  function alias(required) {
    if (take("as")) return id();
    return toks[i]?.t === "id" ? id() : required ? fail(toks[i]?.v) : undefined;
  }
  function source() {
    if (take("(")) {
      if (!isQuery()) fail("a bracketed join");
      const q = query();
      need(")");
      return { q, as: alias() };
    }
    const table = id();
    return { table, as: alias() ?? table };
  }
  function core() {
    if (peek("values")) fail("VALUES");
    need("select");
    const s = { distinct: take("distinct"), cols: [], from: [], group: [], windows: [] };
    if (!s.distinct) take("all");
    s.cols = list(() => {
      if (take("*")) return { star: true };
      if (toks[i]?.t === "id" && peek(".", 1) && peek("*", 2)) {
        const t = id();
        i += 2;
        return { star: true, t };
      }
      const e = expr(), as = alias();
      return { e, as: as ?? (e.k === "col" ? e.c : undefined), named: !!as };
    });
    const first = i;
    if (take("from")) {
      s.from.push(source());
      for (;;) {
        if (take(",")) {
          s.from.push(source());
          continue;
        }
        if (peek("natural") || peek("right") || peek("full") || peek("cross")) fail(toks[i].v + " join. Use INNER or LEFT JOIN");
        const left = take("left");
        if (left) take("outer");
        else take("inner");
        if (!take("join")) {
          if (left) fail("left");
          break;
        }
        const src = { ...source(), left };
        if (take("on")) src.on = expr();
        else if (take("using")) {
          need("(");
          src.using = list(id);
          need(")");
        }
        s.from.push(src);
      }
      s.at = spot(first);
    }
    if (take("where")) s.where = expr();
    if (take("group", "by")) s.group = list(expr);
    if (take("having")) s.having = expr();
    if (take("window")) s.windows = list(() => {
      const as = id();
      need("as");
      need("(");
      return { ...windowed(), as };
    });
    return s;
  }
  function query() {
    return nested(() => {
      const q = { ctes: [], cores: [], ops: [], order: [] };
      if (take("with")) q.ctes = list(() => {
        const name = id();
        let cols;
        if (take("(")) {
          cols = list(id);
          need(")");
        }
        need("as");
        need("(");
        const body = query();
        need(")");
        return { name, cols, q: body };
      });
      q.cores.push(core());
      for (;;) {
        if (take("union")) q.ops.push(take("all") ? "all" : "set");
        else if (take("except")) q.ops.push("except");
        else if (take("intersect")) q.ops.push("set");
        else break;
        q.cores.push(core());
      }
      if (take("order", "by")) q.order = list(ordering);
      if (take("limit")) {
        q.limit = expr();
        if (take("offset")) expr();
        // LIMIT 5, 10 skips 5 rows and returns 10.
        else if (take(",")) q.limit = expr();
      }
      return q;
    });
  }
  const out = query();
  if (i < toks.length) fail(toks[i].v);
  return out;
}
/** Parse a single expression, for reviewed metric formulas. */
export const expression = (sql) => parse("select " + sql + " as value").cores[0].cols[0].e;
