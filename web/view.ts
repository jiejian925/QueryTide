/*
 * What the page says and draws about an answer. Two kinds of answer arrive here: rows of one catalog measure, which
 * carry the counts behind a rate, and the results of generated SQL, which carry only what the query selected.
 * Both become one View, so the number, the sentence and the chart cannot disagree.
 */
export const labels: Record<string, string> = {
  bucket: "Group",
  constructor: "constructor",
  late_rate: "Late delivery rate",
  eligible_orders: "Eligible orders",
  late_orders: "Late orders",
  arrivals: "Recorded arrivals",
  delayed: "Delayed arrivals",
  delay_rate: "Arrival delay rate",
  entries: "Race entries",
  podiums: "Podium finishes",
  podium_rate: "Podium rate",
  change_pp: "Change (pp)",
  purchase_month: "month",
  pit_band: "pit stop band",
  driver_origin: "driver nationality",
  destination_zone: "destination time zone",
  circuit_type: "circuit type",
  aircraft: "engine type",
  carrier: "airline",
  origin: "airport",
};
export const titles: Record<string, string> = {
  delivery: "Delivery orders",
  flights: "NYC flights",
  racing: "Formula 1",
  commerce: "Global Commerce",
};
/** How each dataset reads in the question sentence. */
const speech: Record<string, any> = {
  delivery: { all: "all states", join: "in", when: "during", date: "Purchase date" },
  flights: { all: "all airports", join: "at", when: "in", date: "Scheduled departure date" },
  racing: { all: "all circuits", join: "on", when: "in", date: "Race date" },
};
export const speak = (db: string) => speech[db];
const airlines: Record<string, string> = {
  "9E": "Endeavor Air",
  AA: "American Airlines",
  AS: "Alaska Airlines",
  B6: "JetBlue Airways",
  DL: "Delta Air Lines",
  EV: "ExpressJet Airlines",
  F9: "Frontier Airlines",
  FL: "AirTran Airways",
  HA: "Hawaiian Airlines",
  MQ: "Envoy Air",
  OO: "SkyWest Airlines",
  UA: "United Air Lines",
  US: "US Airways",
  VX: "Virgin America",
  WN: "Southwest Airlines",
  YV: "Mesa Airlines",
};
const airports: Record<string, string> = { EWR: "Newark (EWR)", JFK: "JFK", LGA: "LaGuardia (LGA)" };
const states: Record<string, string> = {
  SP: "São Paulo (SP)",
  RJ: "Rio de Janeiro (RJ)",
  BA: "Bahia (BA)",
  MG: "Minas Gerais (MG)",
};

export const isRate = (k: string) => k.endsWith("_rate");
export const fmt = (k: string, v: number) =>
  isRate(k)
    ? (100 * v).toFixed(2) + "%"
    : k === "change_pp"
      ? (v > 0 ? "+" : "") + v.toFixed(2) + " pp"
      : v.toLocaleString("en-US");
/** Short labels keep large values inside the chart. The sentence and the table show every digit. */
export const tag = (k: string, v: number) =>
  isRate(k) || k === "change_pp"
    ? fmt(k, v)
    : Math.abs(v) < 1e6
      ? v.toLocaleString("en-US", { maximumFractionDigits: 2 })
      : v.toLocaleString("en-US", { notation: "compact", minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const name = (k: string) => (Object.hasOwn(labels, k) ? labels[k] : k.replaceAll("_", " "));
export const value = (k: string, v: any) =>
  v == null
    ? "No value"
    : /(^|_)(year|season|id)$/i.test(k)
      ? String(v)
      : typeof v === "number"
        ? fmt(k, v)
        : String(v);
export const cap = (s: string) => s && s[0].toUpperCase() + s.slice(1);
export const low = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const list = (a: any[]) => new Intl.ListFormat("en").format(a.map(String));

const DAY = 86400000;
export const shift = (iso: string, days: number) => new Date(Date.parse(iso) + days * DAY).toISOString().slice(0, 10);
const say = (iso: string, o: any) => new Date(iso).toLocaleDateString("en-US", { timeZone: "UTC", ...o });
export const monthName = (iso: string, short = false) => say(iso, { month: short ? "short" : "long" });
export const nextMonth = (iso: string) => {
  const d = new Date(iso.slice(0, 7) + "-01");
  d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString().slice(0, 10);
};
/** 2013, July 2013, Jan to Mar 2013, 2017 to 2026, or exact days. `end` is the day after the last one. */
export function period(start: string, end: string) {
  const last = shift(end, -1);
  const y = start.slice(0, 4);
  const z = last.slice(0, 4);
  if (start.endsWith("-01-01") && end.endsWith("-01-01")) return y === z ? y : y + " to " + z;
  if (start.endsWith("-01") && end.endsWith("-01")) {
    if (nextMonth(start) === end) return monthName(start) + " " + y;
    return monthName(start, true) + (y === z ? "" : " " + y) + " to " + monthName(last, true) + " " + z;
  }
  const day = (iso: string, year: boolean) =>
    say(iso, { month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}) });
  return start === last ? day(start, true) : day(start, y !== z) + " to " + day(last, true);
}
/** The periods worth offering. Exact dates have their own fields. */
export function periods(c: any): [string, string, string][] {
  const { first_day: a, stop_day: b } = c.snapshot;
  const from = +a.slice(0, 4);
  const to = +shift(b, -1).slice(0, 4);
  const out: [string, string, string][] = [[a, b, from === to ? String(from) : "all seasons"]];
  if (from === to) {
    for (let q = 1; q <= 10; q += 3) {
      const start = `${from}-${String(q).padStart(2, "0")}-01`;
      const end = nextMonth(nextMonth(nextMonth(start)));
      out.push([start, end, period(start, end)]);
    }
    for (let s = a; s < b; s = nextMonth(s)) out.push([s, nextMonth(s), period(s, nextMonth(s))]);
  } else {
    out.push([to - 9 + "-01-01", b, period(to - 9 + "-01-01", b)]);
    for (let y = to; y >= from; y--) out.push([y + "-01-01", y + 1 + "-01-01", String(y)]);
  }
  return out;
}
const times = ["day", "month", "season", "year", "purchase_month"];
export const isTime = (k?: string) => !!k && times.includes(k);
export const filterKey = (c: any) => (c.states ? "state" : "filter_value");
export const filterDim = (c: any) => (c.states ? "state" : c.catalog.filter);
export const filterValues = (c: any): string[] => c.states || c.catalog.values;

/** A stored value as people write it. The export keeps the stored one. */
export function bucket(dim: string | undefined, v: any): string {
  const s = String(v ?? "Unknown");
  if (s === "Unknown") return s;
  if (dim !== "day" && /^\d{4}-\d\d-01$/.test(s)) return monthName(s);
  if (dim?.includes("month") && /^\d{4}-\d\d$/.test(s)) return monthName(s + "-01") + " " + s.slice(0, 4);
  if (dim === "carrier") return airlines[s] || s;
  if (dim === "origin") return airports[s] || s;
  if (dim === "state") return states[s] || s;
  if (dim === "circuit_type") return cap(s.toLowerCase());
  if (dim === "destination_zone") return s.split("/").at(-1)!.replaceAll("_", " ");
  if (dim === "driver_origin")
    return s
      .split("-")
      .map((w) => (["of", "and"].includes(w) ? w : cap(w)))
      .join(" ");
  // Stored names in capitals, such as MIDDLE EAST. Short codes stay as they are.
  if (/^[A-Z]{4,}( [A-Z]+)*$/.test(s)) return s.split(" ").map((w) => cap(w.toLowerCase())).join(" ");
  return s;
}
/** The filter as the sentence says it, without the code in brackets. */
export const place = (c: any, v: any) =>
  v ? bucket(filterDim(c), v).replace(/ \(.*/, "") : speak(c.catalog.dataset).all;

export type Row = { key: string; name: string; v: number; l?: number; n?: number };
export type View = {
  k: string;
  dim?: string;
  time: boolean;
  rows: Row[];
  /** The rate of all rows together, from their counts. Never an average of rates. */
  avg?: number;
  num?: string;
  head: string;
  body: string;
  kind: string;
  kinds: string[];
  peak?: string;
  /** The answer names the smallest value. */
  lowest?: boolean;
};
const nouns: Record<string, string> = {
  delayed: "delayed arrivals",
  arrivals: "recorded arrivals",
  entries: "race entries",
  podiums: "podium finishes",
  late_orders: "late orders",
  eligible_orders: "eligible orders",
};
const counted: Record<string, (n: string, d: string) => string> = {
  delay_rate: (n, d) => `${n} of ${d} recorded arrivals were at least 15 minutes late.`,
  late_rate: (n, d) => `${n} of ${d} delivered orders arrived after the promised day.`,
  podium_rate: (n, d) => `${n} of ${d} race entries finished on the podium.`,
};
const chartFor = (rows: Row[], time: boolean) =>
  rows.length < 2
    ? { kind: "table", kinds: ["table"] }
    : time
      ? { kind: rows.length > 40 ? "line" : "columns", kinds: ["columns", "line", "table"] }
      : { kind: "bars", kinds: ["bars", "table"] };
const subject = (dim: string | undefined, s: string) =>
  s === "Unknown"
    ? "unrecorded " + name(dim || "group")
    : dim === "weather"
      ? s + " weather"
      : dim === "circuit_type"
        ? s + " circuits"
        : dim === "aircraft"
          ? s + " engines"
          : s;

/** Rows of one catalog measure. */
export function catalogView(a: any): View {
  const { plan: p, definition: d, analysis } = a;
  const change = analysis?.operation === "change";
  const lowest = analysis?.operation === "lowest";
  const k = change ? "change_pp" : p.metric;
  const dim = p.group_by;
  const time = isTime(dim);
  const rate = !!d?.denominator && !change;
  const rows: Row[] = a.rows
    .filter((r: any) => typeof r[k] === "number")
    .map((r: any) => ({
      key: r.bucket,
      name: bucket(dim, r.bucket),
      v: r[k],
      ...(d?.denominator ? { l: r[d.numerator], n: r[d.denominator] } : {}),
    }));
  if (!time && !analysis) rows.sort((x, y) => y.v - x.v);
  if (time && dim !== "season" && new Set(rows.map((r) => r.key.slice(0, 4))).size > 1)
    for (const r of rows) r.name += " " + r.key.slice(0, 4);
  const base = { k, dim, time, rows };
  if (!rows.length) return { ...base, head: "No matching records.", body: "", kind: "table", kinds: ["table"] };
  const sum = (f: (r: Row) => number) => rows.reduce((s, r) => s + f(r), 0);
  const avg = rate && sum((r) => r.n!) ? sum((r) => r.l!) / sum((r) => r.n!) : undefined;
  const best = rows.reduce((x, y) => ((lowest ? y.v < x.v : y.v > x.v) ? y : x));
  const ties = rows.filter((r) => r.v === best.v);
  const many = rows.length > 1;
  const who = ties.length > 3 ? ties.length + " groups" : cap(list(ties.map((r) => subject(dim, r.name))));
  const verb = ties.length > 1 ? " shared " : " had ";
  const what = low(name(p.metric)).replace("arrival delay", "delay");
  let head: string;
  let body = "";
  if (change) {
    head = who + verb + (best.v > 0 ? "the largest rise" : "the smallest fall") + " in " + what + ".";
    body = `The change is from the ${dim === "season" ? "season" : "month"} before it.`;
  } else {
    const count = nouns[k];
    const word = lowest ? (count ? "fewest " : "lowest ") : count ? "most " : "highest ";
    head = who + (many ? verb + "the " + word : " had this ") + (count || what) + ".";
    if (!many && count) head = cap(count) + (dim ? " for " + subject(dim, best.name) : "") + ".";
    if (rate) {
      const f =
        counted[k] || ((n: string, m: string) => `${n} of ${m} ${low(name(d.denominator))} were ${low(name(d.numerator))}.`);
      body = (ties.length > 1 ? best.name + ": " : "") + f(fmt("", best.l!), fmt("", best.n!));
      if (best.n! < 100) body += " With so few records, the rate can swing widely.";
    } else if (many && !analysis) {
      const all = sum((r) => r.v);
      body = all ? `That is ${((100 * best.v) / all).toFixed(1)}% of ${fmt(k, all)} in this answer.` : "";
    }
  }
  return { ...base, avg, num: tag(k, best.v), head, body, peak: best.key, lowest, ...chartFor(rows, time) };
}

/** One result of a generated query. It says only what the rows hold: the page cannot know how a measure adds up. */
export function resultView(r: any): View {
  const { fields: f, measures: m, rows: raw, metric: k, truncated } = r;
  const none = { k, dim: f[0], time: false, rows: [] as Row[], kind: "table", kinds: ["table"] };
  if (!raw.length) return { ...none, head: "No matching records.", body: "Try a wider period or fewer filters." };
  if (!m.length)
    return raw.length === 1
      ? { ...none, head: f.map((x: string) => value(x, raw[0][x])).join(", "), body: "" }
      : {
          ...none,
          num: String(raw.length),
          head: truncated ? "First matching records. More exist." : "Matching records.",
          body: "",
        };
  const others = (row: any) =>
    m
      .filter((x: string) => x !== k)
      .map((x: string) => name(x) + ": " + value(x, row[x]))
      .join(", ");
  const exact = (v: number) => (tag(k, v) === fmt(k, v) ? "" : "Exactly " + fmt(k, v));
  const lines = (...x: string[]) =>
    x
      .filter(Boolean)
      .map((s) => s + ".")
      .join(" ");
  const spot = (x: any) =>
    r.chart === "comparison" && f.length === 2
      ? bucket(r.split, x[r.split]) + " in " + bucket(r.period, x[r.period])
      : f.map((y: string) => bucket(y, x[y])).join(", ");
  if (!f.length || raw.length === 1) {
    const v = raw[0][k];
    const number = typeof v === "number";
    return {
      ...none,
      num: number ? tag(k, v) : undefined,
      head: cap(name(k)) + (f.length ? " for " + spot(raw[0]) : "") + ".",
      body: lines(number ? exact(v) : "No recorded value", others(raw[0])),
    };
  }
  const valid = raw.filter((x: any) => typeof x[k] === "number");
  if (!valid.length) return { ...none, head: "No recorded values for " + name(k) + ".", body: "" };
  const time = isTime(f[0]);
  // Rows sorted upwards answer a "lowest" question. Rows in date order say nothing about it.
  const rising =
    !time &&
    !r.period &&
    valid.every((x: any, i: number) => !i || valid[i - 1][k] <= x[k]) &&
    valid[0][k] < valid.at(-1)[k];
  const best = valid.reduce((x: any, y: any) => ((rising ? y[k] < x[k] : y[k] > x[k]) ? y : x));
  const plottable = f.length === 1 && raw.length <= 100;
  const key = (x: any) => String(x[f[0]] ?? "Unknown");
  const rows: Row[] = plottable ? valid.map((x: any) => ({ key: key(x), name: bucket(f[0], x[f[0]]), v: x[k] })) : [];
  if (f[0] === "month" && rows.every((x) => /^(0?[1-9]|1[0-2])$/.test(x.key)))
    for (const x of rows) x.name = monthName(`2000-${x.key.padStart(2, "0")}-01`);
  const at = rows.find((x) => x.key === key(best))?.name || spot(best);
  return {
    ...none,
    time,
    rows,
    num: tag(k, best[k]),
    head:
      cap(at) + " had the " + (rising ? "lowest " : "highest ") + low(name(k)) + (truncated ? " of the rows shown" : "") + ".",
    body: lines(exact(best[k]), others(best)),
    peak: key(best),
    lowest: rising,
    ...(r.chart === "comparison"
      ? { kind: "comparison", kinds: ["comparison", "table"] }
      : plottable
        ? chartFor(rows, time)
        : {}),
  };
}
/** Racing answers about one driver read better as the seasons they raced in. */
export function driverLine(a: any): [string, string] | undefined {
  if (a.dataset !== "racing" || !a.results?.length) return;
  const rows = a.results.flatMap((r: any) => r.rows);
  const pick = (k: string): any[] => [...new Set(rows.map((r: any) => r[k]).filter(Boolean))];
  const drivers = pick("driver");
  const seasons = pick("season").sort();
  const same = a.results.every(
    (r: any) => JSON.stringify(r.filters) === JSON.stringify(a.results[0].filters) && !r.truncated,
  );
  if (!same || drivers.length !== 1 || !seasons.length || seasons.length > 10) return;
  const byYear = a.results.find((r: any) => r.rows.length && r.fields.includes("season"));
  const entries =
    byYear?.rows.every((r: any) => typeof r.entries === "number") &&
    byYear.rows.reduce((n: number, r: any) => n + r.entries, 0);
  const origin = a.results
    .flatMap((r: any) => r.filters)
    .find((x: any) => x.field === "driver_origin" && ["=", "in"].includes(x.op || "="))?.value;
  return [
    list(drivers) + " raced in " + list(seasons) + ".",
    [
      origin && "Driver nationality: " + bucket("driver_origin", String(origin).toLowerCase()) + ".",
      entries && entries + " Grand Prix result rows.",
    ]
      .filter(Boolean)
      .join(" "),
  ];
}
/** What differs from the question, with the results it belongs to. */
export function mismatches(a: any): [string, string[]][] {
  const found = new Map<string, string[]>();
  for (const r of a?.results || [])
    for (const text of r.warning || []) found.set(text, [...(found.get(text) || []), r.title]);
  return [...found];
}

/** The same measure inside one month or airport, split another way. */
export function drills(c: any, p: any, key: string): { by: string; plan: any }[] {
  const f = filterKey(c);
  const dim = filterDim(c);
  let next: any;
  if (isTime(p.group_by)) {
    const season = p.group_by === "season";
    const start = season ? key + "-01-01" : key;
    const end = season ? +key + 1 + "-01-01" : nextMonth(key);
    // A range can begin or end inside a month, and the column holds only the days inside it.
    next = {
      ...p,
      start: start > p.start ? start : p.start,
      end_exclusive: end < p.end_exclusive ? end : p.end_exclusive,
    };
  } else if (p.group_by === dim && filterValues(c).includes(key)) next = { ...p, [f]: key };
  else return [];
  return c.catalog.dimensions
    .filter((d: string) => d !== p.group_by && !(d === dim && next[f]))
    .slice(0, 3)
    .map((by: string) => ({ by, plan: { ...next, group_by: by } }));
}

/** The dates in a receipt line such as "July 2013" or "2017 to 2026". Nothing when they cannot be placed. */
export function datesOf(text: string, all: [string, string]): [string, string] | undefined {
  if (text === "all dates") return all;
  const part = (s: string): [string, string] | undefined => {
    if (/^\d{4}$/.test(s)) return [s + "-01-01", +s + 1 + "-01-01"];
    const day = /^\d{1,2} [A-Z][a-z]+ \d{4}$/.test(s);
    if (!day && !/^[A-Z][a-z]+ \d{4}$/.test(s)) return;
    const t = Date.parse((day ? s : "1 " + s) + " UTC");
    if (!Number.isFinite(t)) return;
    const iso = new Date(t).toISOString().slice(0, 10);
    return [iso, day ? shift(iso, 1) : nextMonth(iso)];
  };
  const ends = text.split(" to ").map(part);
  const first = ends[0];
  const last = ends.at(-1);
  if (ends.length > 2 || !first || !last) return;
  return [first[0] > all[0] ? first[0] : all[0], last[1] < all[1] ? last[1] : all[1]];
}
export type Scope = { metric: string; start: string; end: string; filter?: [string, string] };
/**
 * The reviewed measure, dates and single filter of a generated query, read from its receipt.
 * Anything the page cannot place returns nothing, so a wave never covers other rows than its answer.
 */
export function scopeOf(r: any, all: [string, string]): Scope | undefined {
  const metric = r.reviewed?.[r.metric];
  const of = (l: string) => (r.receipt || []).filter((x: any) => x.label === l);
  const dates = of("Period");
  const filters = of("Filter").filter(
    // Every catalog row is a delivered order already.
    (x: any) => x.note !== "part of the measure" && x.text !== "status is delivered",
  );
  if (!metric || dates.length !== 1 || filters.length > 1 || of("Role").some((x: any) => x.text !== "customer")) return;
  const span = datesOf(dates[0].text, all);
  const at = filters[0]?.text.match(/^([\w ]+) is “?([^“”]+?)”?$/);
  if (!span || span[0] >= span[1] || (filters.length && !at)) return;
  return { metric, start: span[0], end: span[1], ...(at ? { filter: [at[1], at[2]] as [string, string] } : {}) };
}

/** One day, month or season of the wave. `to` is the first day after it. */
export type Point = { from: string; to: string; v: number; n: number };
export type Wave = { metric: string; unit: "day" | "month" | "season"; points: Point[]; avg: number };
/** Points against their average. A rate is averaged through its counts. */
export function waveOf(metric: string, unit: Wave["unit"], points: Point[]): Wave | undefined {
  if (points.length < 2) return;
  const n = points.reduce((s, p) => s + p.n, 0);
  const avg = isRate(metric)
    ? points.reduce((s, p) => s + p.v * p.n, 0) / n
    : points.reduce((s, p) => s + p.v, 0) / points.length;
  return { metric, unit, points, avg };
}
type Day = { day: string; events: number; total: number };
const measure = (op: string, l: number, n: number) => (op === "ratio" ? (n ? l / n : 0) : op === "count" ? n : l);
/** The catalog's daily rows as a wave: days for one year, seasons for many. */
export function dailyWave(c: any, metric: string, days: Day[]): Wave | undefined {
  const { op } = c.catalog.metrics[metric];
  const seasons = c.catalog.dimensions.includes("season");
  const groups = new Map<string, { l: number; n: number }>();
  // A day without records is a real zero for a count, and no point at all for a rate.
  if (!seasons && op !== "ratio")
    for (let d = c.snapshot.first_day; d < c.snapshot.stop_day; d = shift(d, 1)) groups.set(d, { l: 0, n: 0 });
  for (const x of days) {
    const key = seasons ? x.day.slice(0, 4) + "-01-01" : x.day;
    const g = groups.get(key) || { l: 0, n: 0 };
    groups.set(key, { l: g.l + x.events, n: g.n + x.total });
  }
  const points = [...groups].map(([from, g]) => ({
    from,
    to: seasons ? +from.slice(0, 4) + 1 + "-01-01" : shift(from, 1),
    v: measure(op, g.l, g.n),
    n: g.n,
  }));
  return waveOf(metric, seasons ? "season" : "day", points);
}
/** Every catalog measure over the chosen period, from the same daily rows. */
export function totals(c: any, p: any, days: Day[]): Record<string, number> {
  const inside = days.filter((x) => x.day >= p.start && x.day < p.end_exclusive);
  const l = inside.reduce((s, x) => s + x.events, 0);
  const n = inside.reduce((s, x) => s + x.total, 0);
  return Object.fromEntries(Object.entries<any>(c.catalog.metrics).map(([k, m]) => [k, measure(m.op, l, n)]));
}

/**
 * The builder query that returns exactly the rows of a generated one, with its answer. The page may then offer the
 * builder's own fields, counts and next steps for it. One different value and it stays a plain answer.
 */
export async function matching(c: any, r: any, query: (c: any, p: any) => Promise<any>): Promise<any> {
  const scope = scopeOf(r, [c.snapshot.first_day, c.snapshot.stop_day]);
  if (!scope || !c.catalog.metrics[scope.metric] || r.fields.length !== 1 || r.truncated) return;
  const { metric, start, end, filter } = scope;
  if (filter && (filter[0] !== name(filterDim(c)) && filter[0] !== filterDim(c).replaceAll("_", " "))) return;
  if (filter && !filterValues(c).includes(filter[1])) return;
  const forms = (b: string) => [b, ...(/^\d{4}-\d\d-01$/.test(b) ? [b.slice(0, 7), String(+b.slice(5, 7)), b.slice(5, 7)] : [])];
  const wanted = new Map<string, any>(r.rows.map((x: any) => [String(x[r.fields[0]] ?? "Unknown"), x[r.metric]]));
  for (const group_by of c.catalog.dimensions) {
    const plan = { metric, group_by, start, end_exclusive: end, [filterKey(c)]: filter?.[1] ?? null };
    // No groups, or more than the builder allows, only means that this dimension is not the one.
    const answer = await query(c, plan).catch(() => null);
    if (!answer || answer.rows.length !== wanted.size) continue;
    const same = answer.rows.every((x: any) => {
      const key = forms(x.bucket).find((f) => wanted.has(f));
      return key !== undefined && Math.abs(wanted.get(key) - x[metric]) <= 1e-12 * Math.max(1, Math.abs(x[metric]));
    });
    if (same) return answer;
  }
}
/** The builder query that repairs every mismatch at once, or nothing when one of them is out of its reach. */
export function correction(c: any, plan: any, warnings: string[]): { label: string; plan: any } | undefined {
  const next = { ...plan };
  const parts: string[] = [];
  const f = filterKey(c);
  const all: [string, string] = [c.snapshot.first_day, c.snapshot.stop_day];
  for (const text of warnings) {
    const word = text.match(/^“(.+)” is in your question but not in this query\.$/)?.[1].toLowerCase();
    const dates = text.match(/^Your question names (.+)\. The query covers all dates\.$/)?.[1];
    if (word) {
      const found = filterValues(c).filter(
        (v) => v.toLowerCase() === word || (word.length > 2 && bucket(filterDim(c), v).toLowerCase().startsWith(word)),
      );
      if (found.length !== 1 || next[f]) return;
      next[f] = found[0];
      parts.push(place(c, found[0]));
    } else if (dates) {
      const one = all[0].slice(0, 4) === shift(all[1], -1).slice(0, 4);
      const span = datesOf(one && /^[A-Z][a-z]+$/.test(dates) ? dates + " " + all[0].slice(0, 4) : dates, all);
      if (!span || span[0] >= span[1]) return;
      next.start = span[0];
      next.end_exclusive = span[1];
      parts.push(period(...span));
    } else return;
  }
  return parts.length ? { label: "Limit to " + parts.join(" and "), plan: next } : undefined;
}
/** What the catalog says about a measure, and about the counts behind it. A board keeps it to notice a change. */
export function definitionsOf(c: any, metric: string): Record<string, any> {
  const all = c.catalog.metrics;
  const { numerator, denominator } = all[metric] || {};
  return Object.fromEntries(
    [metric, numerator, denominator]
      .filter((k) => k && Object.hasOwn(all, k))
      .map((k) => [
        k,
        Object.fromEntries(
          ["op", "description", "numerator", "denominator"].filter((f) => typeof all[k][f] === "string").map((f) => [f, all[k][f]]),
        ),
      ]),
  );
}
export type Reading = { a: any; c?: any; index?: number; metric?: string; match?: any };
/** What an answer shows and says. The answer window and a board tile both read it here, so they always agree. */
export function reading({ a, c, index = 0, metric, match }: Reading) {
  const r = a.results?.[index];
  const k = metric ?? r?.metric;
  const exact = r && match && k === r.metric ? match : undefined;
  const built = r ? exact?.plan : a.plan;
  const dates: [string, string] = c ? [c.snapshot.first_day, c.snapshot.stop_day] : ["1992-01-01", "1999-01-01"];
  const scope: Scope | undefined = built
    ? {
        metric: built.metric,
        start: built.start,
        end: built.end_exclusive,
        ...(c && built[filterKey(c)] ? { filter: [filterDim(c), built[filterKey(c)]] as [string, string] } : {}),
      }
    : r && scopeOf({ ...r, metric: k }, dates);
  const plain = r ? resultView({ ...r, metric: k }) : catalogView(a);
  const view = exact ? catalogView(plain.lowest ? { ...exact, analysis: { operation: "lowest" } } : exact) : plain;
  const line = driverLine(a);
  const where = scope?.filter && (c ? speak(c.catalog.dataset).join + " " + place(c, scope.filter[1]) : "in " + scope.filter[1]);
  const alone =
    r?.rows.length === 1 &&
    !r.fields.length &&
    scope &&
    cap(name(r.metric)) + (where ? " " + where : "") + ", " + period(scope.start, scope.end) + ".";
  return {
    r,
    exact,
    built,
    scope,
    view,
    where,
    num: line ? undefined : view.num,
    head: line ? line[0] : alone || view.head,
    body: line ? line[1] : view.body,
  };
}
export type Change = { metric: string; was: any; now: any };
/**
 * The builder always uses the current definition. A generated query keeps the one it was written with, and runTile in
 * cloud/boards.mjs words that case. Both must match, because the page tells this notice from the other warnings by its text.
 */
export const changeText = ({ metric, now }: Change, generated: boolean) =>
  `The definition of ${metric.replaceAll("_", " ")} ${now ? "changed" : "was withdrawn"} after this answer was saved. The number ${generated ? "still uses the earlier" : "already uses the new"} one.`;
/** What is different between two definitions, in the words of each. */
export function differences({ was, now }: Change): { label: string; was: string; now: string }[] {
  const text = (d: any): Record<string, string> => ({
    Meaning: d?.description || "",
    Formula: d?.sql || (d?.numerator ? name(d.numerator) + " / " + name(d.denominator) : ""),
    Date: typeof d?.date === "string" ? name(d.date) : d?.date ? JSON.stringify(d.date) : "",
  });
  const a = text(was);
  const b = text(now);
  return Object.keys(a)
    .filter((k) => a[k] !== b[k])
    .map((k) => ({ label: k, was: a[k] || "None", now: b[k] || "None" }));
}
/** A builder query as a question, for the history and the board. */
export const sentence = (c: any, p: any) =>
  `${name(p.metric)} by ${name(p.group_by)}` +
  (p.group_by === filterDim(c) && !p[filterKey(c)] ? "" : ` ${speak(c.catalog.dataset).join} ${place(c, p[filterKey(c)])}`) +
  `, ${period(p.start, p.end_exclusive)}`;
