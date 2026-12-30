/*
 * Reviewed answers: how a question finds one, and when it must be checked again. The Worker, the page and the tests share
 * these rules. A reviewed answer is a case in checks.json with a `review`. Code matches it, and the AI never sees it.
 */
export const reasons = {
  number: "The number looks wrong",
  dates: "The dates or period are wrong",
  filter: "A filter is missing or not wanted",
  question: "It answers another question",
  other: "Something else",
};
/** Two questions are the same when only capitals, spaces, commas between words, quote marks or the closing mark differ. */
export const wording = (text) =>
  String(text ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐‑‒–—]/g, "-")
    .replace(/,(?!\d)/g, " ")
    .replace(/\s+/g, " ")
    .replace(/[\s?.!]+$/, "")
    .trim();
export const wordings = (x) => [x.question, ...(x.variants || [])];

const sorted = (x) =>
  Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x;
const columns = ({ day, year, month, monthday, from, through } = {}) => ({ day, year, month, monthday, from, through });
/**
 * What the measures of an answer mean: their metrics, the date columns those use and the default filters. An answer that
 * uses no listed metric depends on all of them, because nothing says which one its own formula repeats.
 */
export function definition(model, names) {
  const known = model.metrics || {}, scope = model.scope || {};
  const metrics = Object.fromEntries((names.length ? names : Object.keys(known)).map((k) => [k, known[k] ?? null]));
  const dates = [...new Set(Object.values(metrics).map((m) => m?.date || scope.default_date))].filter(Boolean);
  return sorted(JSON.parse(JSON.stringify({ metrics, dates: Object.fromEntries(dates.map((d) => [d, columns(scope.dates?.[d])])), filters: scope.filters || [] })));
}
export const current = (model, x) => JSON.stringify(sorted(x.definition)) === JSON.stringify(definition(model, x.metrics));

/** The reviewed cases of a checks.json, as a release carries them. contracts.py builds the same list. */
export const reviewedCases = (tests) => tests.filter((t) => t.review).map((t) => ({ ...t.review, question: t.question, sql: t.reference }));
/** The queries of the reviewed answer to this question, or nothing when there is none or a definition has changed since. */
export function reviewedFor(model, question) {
  const asked = wording(question);
  const found = (model.reviewed || []).filter((x) => wordings(x).some((w) => wording(w) === asked));
  return found.length && found.every((x) => current(model, x)) ? found : undefined;
}
const names = (x) => Array.isArray(x) && x.every((k) => typeof k === "string" && /^[a-z][a-z0-9_]{0,59}$/i.test(k));
const words = (x, most) => typeof x === "string" && !!x.trim() && x.length <= most;
/** Says what is wrong with the reviewed cases of a checks.json, or nothing. */
export function faultOf(tests) {
  const owner = new Map();
  for (const t of tests.filter((t) => t.review)) {
    const r = t.review, day = new Date(r.on + "T00:00:00Z");
    if (!words(t.question, 800) || !Array.isArray(r.variants) || r.variants.length > 12 || !r.variants.every((v) => words(v, 800))) return "Check the wordings of a reviewed answer.";
    if (!/^\d{4}-\d\d-\d\d$/.test(r.on) || Number.isNaN(+day) || !day.toJSON().startsWith(r.on)) return "Check the date of a reviewed answer.";
    if (!words(r.title, 120) || !names(r.fields) || !names(r.measures) || !names(r.metrics) || !r.definition?.metrics) return "Check the shape of a reviewed answer.";
    for (const w of wordings({ question: t.question, variants: r.variants })) {
      const key = wording(w), mine = wording(t.question);
      if (owner.has(key) && owner.get(key) !== mine) return "Two reviewed answers share the wording “" + w.slice(0, 80) + "”.";
      owner.set(key, mine);
    }
  }
}

const near = (a, b) => a === b || (typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b)));
export const sameRow = (a, b) => a.length === b.length && a.every((v, i) => near(v, b[i]));
/** How many rows of two results differ, by position. Column names do not count, because a correction may rename them. */
export function differences(before, after) {
  const a = before.map(Object.values), b = after.map(Object.values);
  return Array.from({ length: Math.max(a.length, b.length) }).filter((_, i) => !a[i] || !b[i] || !sameRow(a[i], b[i])).length;
}
/** The query with its parameters written in, so that the owner reads and edits one text. */
export function inline(sql, parameters = []) {
  let at = 0;
  return sql.trim().replace(/;$/, "").replace(/'(?:''|[^'])*'|\?/g, (m) => {
    if (m !== "?") return m;
    const v = parameters[at++];
    return typeof v === "number" ? String(v) : "'" + String(v).replaceAll("'", "''") + "'";
  });
}
