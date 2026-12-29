/*
 * Dates in a question and dates in a query, compared day by day.
 * A period is a function of one day. Both sides run over the same calendar, so no date arithmetic is
 * needed to see that "month between 1 and 5" is not the first half of a year.
 */
import { walk } from "./guard.mjs";

const pad = (n) => String(n).padStart(2, "0");
const day = (date) => {
  const y = date.getUTCFullYear(), m = date.getUTCMonth() + 1, d = date.getUTCDate();
  return { y, m, d, dow: date.getUTCDay(), n: date / 864e5, iso: y + "-" + pad(m) + "-" + pad(d) };
};
const calendars = new Map();
/** Every day from one ISO date to another, both included. */
export function calendar(from, to) {
  const key = from + to;
  if (!calendars.has(key)) {
    const days = [];
    for (let t = Date.parse(from); t <= Date.parse(to); t += 864e5) days.push(day(new Date(t)));
    calendars.set(key, days);
  }
  return calendars.get(key);
}

const months = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const M = "(" + months.join("|") + "|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\\b\\.?";
const monthOf = (w) => months.findIndex((m) => m.startsWith(w.replace(".", "").slice(0, 3))) + 1;
const Y = "((?:18|19|20)\\d\\d)";
const nth = { first: 1, "1st": 1, second: 2, "2nd": 2, third: 3, "3rd": 3, fourth: 4, "4th": 4, last: 4, final: 4 };
const N = "(first|second|third|fourth|last|final|1st|2nd|3rd|4th)";
const counts = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11 };
const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const holidays = { "christmas day": [12, 25], christmas: [12, 25], "christmas eve": [12, 24], "new year's day": [1, 1], "new year's eve": [12, 31], "boxing day": [12, 26], "independence day": [7, 4], "valentine's day": [2, 14], halloween: [10, 31] };
const lastDay = (y, m) => new Date(Date.UTC(y ?? 2000, m, 0)).getUTCDate();
const span = (from, to) => ({ from, to });
/** Months a to b of a year, or of every year. */
const some = (y, a, b = a) => span({ y, m: a, d: 1 }, { y, m: b, d: lastDay(y, b) });
const on = (y, m, d) => span({ y, m, d }, { y, m, d });
const decade = (w) => ({ twenties: 1920, thirties: 1930, forties: 1940, fifties: 1950, sixties: 1960, seventies: 1970, eighties: 1980, nineties: 1990 })[w];
// Each reads one written period. Longer spellings come first, because a match is taken out of the text.
const forms = [
  [Y + "-(\\d\\d)-(\\d\\d)", (y, m, d) => on(+y, +m, +d)],
  [Y + "-(0[1-9]|1[0-2])(?!\\d)", (y, m) => some(+y, +m)],
  ["(\\d{1,2})(?:st|nd|rd|th)? ?(?:to|-|–|through|until) ?(\\d{1,2})(?:st|nd|rd|th)?(?: of)? " + M + "(?:,? " + Y + ")?", (a, b, m, y) => span({ y: y && +y, m: monthOf(m), d: +a }, { y: y && +y, m: monthOf(m), d: +b })],
  [M + " (\\d{1,2})(?:st|nd|rd|th)? ?(?:to|-|–|through|until) ?(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)(?:,? " + Y + ")?", (m, a, b, y) => span({ y: y && +y, m: monthOf(m), d: +a }, { y: y && +y, m: monthOf(m), d: +b })],
  ["(\\d{1,2})(?:st|nd|rd|th)?(?: of)? " + M + "(?:,? (?:of )?" + Y + ")?", (d, m, y) => on(y && +y, monthOf(m), +d)],
  [M + " (\\d{1,2})(?:st|nd|rd|th)?(?!\\d)(?:,? (?:of )?" + Y + ")?", (m, d, y) => on(y && +y, monthOf(m), +d)],
  ["(first|last|final) day of (?:the year )?" + Y, (w, y) => (w === "first" ? on(+y, 1, 1) : on(+y, 12, 31))],
  ["(first|last|final) (one|two|three|four|five|six|seven|eight|nine|ten|eleven|\\d{1,2}) months? of (?:the year )?" + Y, (w, n, y) => {
    const k = counts[n] || +n;
    return w === "first" ? some(+y, 1, k) : some(+y, 13 - k, 12);
  }],
  ["first and (?:the )?second half(?: of (?:the year )?" + Y + ")?", (y) => some(y && +y, 1, 12)],
  [N + "[ -]quarter(?:,? (?:of |in )?(?:the year )?" + Y + ")?", (w, y) => some(y && +y, nth[w] * 3 - 2, nth[w] * 3)],
  ["q([1-4])(?:,? (?:of |in )?" + Y + ")?", (q, y) => some(y && +y, q * 3 - 2, q * 3)],
  [Y + "[ -]?q([1-4])", (y, q) => some(+y, q * 3 - 2, q * 3)],
  ["(?:the )?(first|second|third|last|final) week of " + M + "(?:,? (?:of )?" + Y + ")?", (w, m, y) => {
    const month = monthOf(m), last = lastDay(y && +y, month), from = /last|final/.test(w) ? last - 6 : nth[w] * 7 - 6;
    return span({ y: y && +y, m: month, d: from }, { y: y && +y, m: month, d: from + 6 });
  }],
  ["(?:the )?first (\\d{1,2}|two|three|four|five|six|seven|eight|nine|ten) days of " + M + "(?:,? (?:of )?" + Y + ")?", (n, m, y) => span({ y: y && +y, m: monthOf(m), d: 1 }, { y: y && +y, m: monthOf(m), d: counts[n] || +n })],
  ["(first|second|last|1st|2nd) half(?:,? (?:of |in )?(?:the year )?" + Y + ")?", (w, y) => (/first|1st/.test(w) ? some(y && +y, 1, 6) : some(y && +y, 7, 12))],
  ["h([12])(?:,? (?:of |in )?" + Y + ")", (h, y) => some(+y, h * 6 - 5, h * 6)],
  [M + "(?:,? (?:of |in )?" + Y + ")", (m, y) => some(+y, monthOf(m))],
  ["(?:the )?" + Y.replace("\\d\\d", "\\d0") + "'?s", (y) => span({ y: +y, m: 1, d: 1 }, { y: +y + 9, m: 12, d: 31 })],
  ["the (twenties|thirties|forties|fifties|sixties|seventies|eighties|nineties)", (w) => span({ y: decade(w), m: 1, d: 1 }, { y: decade(w) + 9, m: 12, d: 31 })],
  [M, (m) => some(undefined, monthOf(m))],
  [Y, (y) => some(+y, 1, 12)],
];
const holiday = "(" + Object.keys(holidays).join("|") + ")(?:,? (?:of |in )?" + Y + ")?";
// "may" and "march" are also ordinary words, so on their own they need a capital letter or a word such as "in".
const monthLike = (text, at, word) => !/^(may|march|mar|sep|dec|jan)\b/i.test(word) || /[A-Z]/.test(text[at]) || /\b(in|of|for|from|to|and|during|until|through|between|since|by|each|vs|versus|than) $/i.test(text.slice(0, at));
// 2000 in "more than 2000 orders" or "top 2000" is not a year.
const amount = (text, at, end) =>
  /\b(than|least|most|over|under|above|below|exactly|top|number|order|id|about|nearly|around|part|flight)\s*#?$|#$/i.test(text.slice(0, at)) ||
  /^\s*(miles|km|kilometers|minutes|seconds|hours|days|orders|units|lines|flights|customers|seats|points|laps|results|deliveries|parts|suppliers|records|rows|items|feet|dollars|people)\b/i.test(text.slice(end));

// "Different orders" counts orders and "in fall" is a season. Neither compares two periods.
const comparing = /\b(chang\w*|improv\w*|worsen\w*|better|worse|grow\w*|grew|growth|increas\w*|decreas\w*|declin\w*|fell|(?<!\b(?:in|during|last|this) (?:the )?)fall|rose|rise|dropp?\w*|differ(?!ent)\w*|different (?:from|than)|versus|vs|compar\w*|year over year|previous|prior|preceding)\b/i;
const join = "\\s*(?:,|to|through|thru|until|till|and|-|–|—)\\s*(?:the )?(?:end of )?$";

/**
 * The periods a question names.
 * `need` is true for a day the query must cover and `may` for a day it may cover. They differ for "the change
 * from 2010 to 2014", where the years between do not have to be there.
 */
export function asked(text) {
  let left = text;
  const found = [];
  const blank = (from, to) => (left = left.slice(0, from) + " ".repeat(to - from) + left.slice(to));
  const take = (pattern, read, check) => {
    const re = new RegExp("(?<![\\w.$])" + pattern + "(?![\\w])", "gi");
    for (const m of [...left.matchAll(re)]) {
      const at = m.index, end = at + m[0].length;
      if (check && !check(m[0], at, end)) continue;
      found.push({ at, end, text: text.slice(at, end), ...read(...m.slice(1).map((x) => x?.toLowerCase())) });
      blank(at, end);
    }
  };
  take(holiday, (name, y) => on(y && +y, ...holidays[name]));
  for (const [pattern, read] of forms)
    take(pattern, read, (word, at, end) => (/^\d{4}$/.test(word) ? !amount(text, at, end) : /^[a-z]+\.?$/i.test(word) ? monthLike(text, at, word) : true));
  found.sort((a, b) => a.at - b.at);
  // "from May to June 2018" and "July ... in 2013" give their year to a month written without one.
  for (const p of found)
    if (!p.from.y) {
      const next = found.find((q) => q.at > p.at && q.from.y) || found.findLast((q) => q.at < p.at && q.from.y);
      if (!next) continue;
      p.from = { ...p.from, y: next.from.y };
      p.to = { ...p.to, y: next.from.y };
      if (/^\d{4}$/.test(next.text)) next.used = true;
    }
  const parts = [];
  const list = found.filter((p) => !p.used);
  const order = (x, y) => (x.y ?? 0) * 1e4 + x.m * 100 + x.d - ((y.y ?? 0) * 1e4 + y.m * 100 + y.d);
  const inside = (from, to) => (d) => {
    const at = { y: from.y || to.y ? d.y : undefined, m: d.m, d: d.d };
    // November to February crosses the end of a year.
    if (!from.y && order(from, to) > 0) return order(at, from) >= 0 || order(at, to) <= 0;
    return order(at, from) >= 0 && order(at, to) <= 0;
  };
  for (let i = 0; i < list.length; i++) {
    const p = list[i], next = list[i + 1], before = text.slice(0, p.at);
    const between = next && text.slice(p.end, next.at);
    const range = next && new RegExp("^" + join, "i").test(between) &&
      (!/and|,/i.test(between) || /\bbetween (?:the )?$/i.test(before));
    if (range) {
      const whole = inside(p.from, next.to), ends = [inside(p.from, p.to), inside(next.from, next.to)];
      parts.push({ at: p.at, text: text.slice(p.at, next.end), may: whole, need: comparing.test(text) ? (d) => ends.some((f) => f(d)) : whole });
      i++;
    } else if (/\b(since|from) (?:the start of )?$/i.test(before) && /\bsince |^\s*(onwards?|on)\b/i.test(before.slice(-6) + text.slice(p.end))) parts.push(open(p, inside(p.from, { y: 9999, m: 12, d: 31 })));
    else if (/\bafter $/i.test(before)) parts.push(open(p, (d) => order(d, p.to) > 0));
    else if (/\b(before|prior to) $/i.test(before)) parts.push(open(p, (d) => order(d, p.from) < 0));
    else if (/\b(until|through|up to|by the end of) $/i.test(before)) parts.push(open(p, (d) => order(d, p.to) <= 0));
    else parts.push(open(p, inside(p.from, p.to)));
  }
  function open(p, test) {
    return { at: p.at, text: p.text, may: test, need: test };
  }
  // A weekday narrows the other periods instead of adding to them.
  const names = [...left.matchAll(/\b(weekends?|weekdays?|sundays?|mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?)\b/gi)]
    .filter((m) => !/\b(by|each|every|per|which|what|black|good|super)( the)? $/i.test(left.slice(0, m.index)));
  let dows = null;
  if (names.length && !/\b(which|what|each|by|every) (day|weekday)/i.test(text)) {
    dows = new Set(names.flatMap((m) => {
      const w = m[1].toLowerCase().replace(/s$/, "");
      return w === "weekend" ? [0, 6] : w === "weekday" ? [1, 2, 3, 4, 5] : [weekdays.indexOf(w)];
    }));
  }
  const spans = [...found, ...names.map((m) => ({ at: m.index, end: m.index + m[0].length, text: m[0] }))];
  const either = (kind, list = parts) => (d) => (!list.length || list.some((p) => p[kind](d))) && (!dows || dows.has(d.dow));
  return {
    named: parts.length > 0 || !!dows,
    text: [...parts.map((p) => p.text), ...names.map((m) => m[0])].join(", "),
    need: either("need"),
    may: either("may"),
    comparing: comparing.test(text),
    spans,
    /** The same for some of the periods only, given by where they stand in the text. */
    only: (places) => {
      const list = parts.filter((p) => places.includes(p.at));
      return { text: list.map((p) => p.text).join(", "), need: either("need", list), may: either("may", list) };
    },
    places: parts.map((p) => p.at),
  };
}

const number = (v) => (typeof v === "boolean" ? +v : typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(+v) ? +v : null);
export const unknown = Symbol("unknown");
const formats = {
  Y: (d) => String(d.y), m: (d) => pad(d.m), d: (d) => pad(d.d), w: (d) => String(d.dow), H: () => "00", M: () => "00", S: () => "00",
  // %W counts weeks from the first Monday of the year.
  W: (d) => pad(Math.floor((Math.round(d.n - Date.UTC(d.y, 0, 1) / 864e5) + 7 - ((d.dow + 6) % 7)) / 7)),
  j: (d) => String(Math.round(d.n - Date.UTC(d.y, 0, 1) / 864e5) + 1).padStart(3, "0"), F: (d) => d.iso,
};
/**
 * The value of a SQL expression on one day. `read(column, day)` gives the value of a date column, `args` the bound
 * parameters. Returns `unknown` for anything that depends on more than the day.
 */
function value(e, d, read, args) {
  const go = (x) => value(x, d, read, args);
  switch (e?.k) {
    case "lit": return e.v === "null" ? null : e.v.startsWith("'") ? e.v.slice(1, -1).replaceAll("''", "'") : +e.v;
    case "param": return args[e.arg];
    case "base": return read(e, d);
    case "cast": {
      const v = go(e.e);
      return v === unknown || v === null ? v : /int/.test(e.to) ? Math.trunc(number(v) ?? parseInt(v) ?? 0) : /char|text/.test(e.to) ? String(v) : number(v) ?? v;
    }
    case "un": {
      const v = go(e.e);
      return v === unknown || v === null ? v : e.op === "-" ? -number(v) : e.op === "not" ? !v : unknown;
    }
    case "null": {
      const v = go(e.e);
      return v === unknown ? v : (v === null) !== !!e.no;
    }
    case "between": {
      const [v, lo, hi] = [e.e, e.lo, e.hi].map(go);
      if ([v, lo, hi].includes(unknown)) return unknown;
      const low = compare(v, lo, e.e, e.lo), high = compare(v, hi, e.e, e.hi);
      return low === unknown || high === unknown ? unknown : (low >= 0 && high <= 0) !== !!e.no;
    }
    case "in": {
      if (!e.list) return unknown;
      const v = go(e.e), list = e.list.map(go);
      if (v === unknown || list.includes(unknown)) return unknown;
      // SQLite converts the values of a list only to suit the column on the left.
      const found = list.map((x) => compare(v, x, e.e));
      return found.includes(unknown) ? unknown : found.includes(0) !== !!e.no;
    }
    case "like": {
      const v = go(e.e), p = go(e.p);
      if (v === unknown || p === unknown) return unknown;
      const re = String(p).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%|\\\*/g, ".*").replace(/_|\\\?/g, ".");
      return new RegExp("^" + re + "$", "i").test(String(v)) !== !!e.no;
    }
    case "bin": {
      const l = go(e.l), r = go(e.r);
      if (e.op === "and") return l === false || r === false ? false : l === unknown || r === unknown ? unknown : l && r;
      if (e.op === "or") return l === true || r === true ? true : l === unknown || r === unknown ? unknown : l || r;
      // (month = 7) * price is 0 outside July, whatever the price.
      if (e.op === "*" && [l, r].some((x) => x === 0 || x === false)) return 0;
      if (l === unknown || r === unknown) return unknown;
      if (e.op === "||") return String(l) + r;
      const c = { "=": (x) => x === 0, is: (x) => x === 0, "!=": (x) => x !== 0, "<": (x) => x < 0, "<=": (x) => x <= 0, ">": (x) => x > 0, ">=": (x) => x >= 0 }[e.op];
      if (c) {
        const found = compare(l, r, e.l, e.r);
        return found === unknown ? unknown : c(found);
      }
      const a = number(l), b = number(r);
      if (a === null || b === null) return unknown;
      const whole = Number.isInteger(a) && Number.isInteger(b);
      return { "+": () => a + b, "-": () => a - b, "*": () => a * b, "/": () => (whole ? Math.trunc(a / b) : a / b), "%": () => a % b }[e.op]?.() ?? unknown;
    }
    case "case": {
      for (const [c, v] of e.whens) {
        const hit = e.base ? go({ k: "bin", op: "=", l: e.base, r: c }) : go(c);
        if (hit === unknown) return unknown;
        if (hit) return go(v);
      }
      return e.other ? go(e.other) : null;
    }
    case "fn": {
      if (e.over || e.star) return unknown;
      if (e.n === "iif") return go({ k: "case", whens: [[e.args[0], e.args[1]]], other: e.args[2] });
      const a = e.args.map(go);
      if (a.includes(unknown)) return unknown;
      switch (e.n) {
        case "strftime": {
          const at = a.length > 1 && moment(moved(a.slice(1)));
          return at && [...a[0].matchAll(/%(.)/g)].every((m) => formats[m[1]]) ? a[0].replace(/%(.)/g, (_, f) => formats[f](at)) : unknown;
        }
        case "date": case "datetime": return moved(a) ?? unknown;
        case "printf": case "format": return written(a);
        case "julianday": return a.length === 1 && moment(a[0]) ? moment(a[0]).n : unknown;
        case "substr": case "substring": return String(a[0]).slice(a[1] - 1, a[2] === undefined ? undefined : a[1] - 1 + a[2]);
        case "coalesce": case "ifnull": return a.find((x) => x !== null) ?? null;
        case "round": return number(a[0]) === null ? unknown : +number(a[0]).toFixed(a[1] || 0);
        case "upper": case "lower": case "trim": return String(a[0]).toLowerCase();
        case "abs": return Math.abs(number(a[0]));
        default: return unknown;
      }
    }
    default: return unknown;
  }
}
/** printf for whole numbers and text, as in printf('%04d-%02d', year, month). */
function written([form, ...values]) {
  let known = true;
  const text = String(form).replace(/%(?:(0?)(\d*)([ds])|.?)/g, (_, zero, width, kind) => {
    const v = values.shift();
    if (!kind || (v ?? null) === null || (kind === "d" && !Number.isInteger(number(v)))) known = false;
    return String(kind === "d" ? number(v) : v).padStart(+width, zero || " ");
  });
  return known ? text : unknown;
}
const moment = (v) => (/^\d{4}-\d\d-\d\d/.test(v) ? day(new Date(v.slice(0, 10) + "T00:00:00Z")) : null);
/** date(value, modifiers) for the modifiers that move whole days, months or years. */
function moved([v, ...mods]) {
  const at = moment(v);
  if (!at) return null;
  let t = new Date(at.iso + "T00:00:00Z");
  for (const m of mods) {
    const start = /^start of (month|year)$/i.exec(m), next = /^weekday ([0-6])$/i.exec(m), step = /^([+-]?\d+) (day|month|year)s?$/i.exec(m);
    if (start) t = new Date(Date.UTC(t.getUTCFullYear(), start[1] === "year" ? 0 : t.getUTCMonth(), 1));
    else if (next) t = new Date(+t + ((next[1] - t.getUTCDay() + 7) % 7) * 864e5);
    else if (step) t = new Date(Date.UTC(t.getUTCFullYear() + (step[2] === "year" ? +step[1] : 0), t.getUTCMonth() + (step[2] === "month" ? +step[1] : 0), t.getUTCDate() + (step[2] === "day" ? +step[1] : 0)));
    else return null;
  }
  return day(t).iso;
}
/**
 * SQLite turns text into a number, or a number into text, only to suit a column or a CAST. Without one, as in
 * strftime('%Y', day) = 1997, every number sorts before every text and the two are never equal.
 */
function compare(a, b, left, right) {
  if (a === null || b === null) return NaN;
  // Two texts are compared letter by letter, so '07' is not '7'. A CAST to text turns the other side into text as well.
  const spelled = (e) => e?.k === "cast" && /char|text/.test(e.to);
  const free = (e) => !["base", "cast"].includes(e?.k);
  if ((typeof a === "string" && typeof b === "string") || (spelled(left) && free(right)) || (spelled(right) && free(left))) return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
  if ((typeof a === "string") !== (typeof b === "string") && ![left, right].some((e) => ["base", "cast"].includes(e?.k))) {
    const text = typeof a === "string";
    let column = false;
    // A column inside a function keeps its stored type, which the model does not say.
    if (text ? right : left) walk(text ? right : left, (x) => void (x.k === "base" && (column = true)));
    return column ? unknown : text ? 1 : -1;
  }
  const x = number(a), y = number(b);
  if (x !== null && y !== null) return x - y;
  // SQLite reads 'YYYY-MM-DD 00:00' as later than 'YYYY-MM-DD', which is what the text order gives as well.
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}
/** Which days a rule can let through, whatever its other columns hold, such as (month = 7 AND origin = 'JFK'). */
export function possible(rule, days, read, args, none = [null, false, 0]) {
  return Uint8Array.from(days, (d) => (none.includes(value(rule, d, read, args)) ? 0 : 1));
}
/** The value of an expression on each day. */
export const each = (e, days, read, args) => days.map((d) => value(e, d, read, args));
/** Which days pass a test, or null when the test depends on more than the day. */
export function passing(test, days, read, args) {
  const out = new Uint8Array(days.length);
  for (let i = 0; i < days.length; i++) {
    const v = value(test, days[i], read, args);
    if (v === unknown) return null;
    out[i] = v ? 1 : 0;
  }
  return out;
}

const nice = (d) => d.d + " " + months[d.m - 1][0].toUpperCase() + months[d.m - 1].slice(1, 3) + " " + d.y;
/** A short name for a set of days, such as "1997", "May 2018" or "1 Jan 1996 to 30 Dec 1996". */
export function describe(set, days) {
  const runs = [];
  for (let i = 0; i < days.length; i++) {
    if (!set[i]) continue;
    const from = i;
    while (set[i + 1]) i++;
    runs.push([days[from], days[i]]);
  }
  if (!runs.length) return "no dates";
  const one = ([a, b]) => {
    if (a === b) return nice(a);
    const last = b.d === lastDay(b.y, b.m);
    if (a.m === 1 && a.d === 1 && b.m === 12 && b.d === 31) return a.y === b.y ? String(a.y) : a.y + " to " + b.y;
    if (a.d === 1 && last) {
      const name = (d) => months[d.m - 1][0].toUpperCase() + months[d.m - 1].slice(1) + " " + d.y;
      return a.y === b.y && a.m === b.m ? name(a) : name(a) + " to " + name(b);
    }
    return nice(a) + " to " + nice(b);
  };
  return runs.length > 3 ? one(runs[0]) + " and " + (runs.length - 1) + " more periods" : runs.map(one).join(", ");
}
