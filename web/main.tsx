import {Schema, Commerce} from "./commerce";
import { Answer, Results } from "./answer";
import Studio from "./studio";
import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  FlaskConical,
  Database,
  ChevronDown,
  BookOpen,
  ArrowUp,
  ArrowUpRight,
  ArrowRight,
  Check,
  CheckCircle2,
  CalendarDays,
  X,
  History,
  Sparkles,
  MessageSquareText,
  Plus,
  Layers3,
  ChevronRight,
  Plane,
  Package,
  Flag,
  RefreshCw,
  CodeXml,
  SlidersHorizontal,
  Clock3,
} from "lucide-react";
import { Chart, Metrics, Grid, keyOf, labels, fmt } from "./charts";
const cloud = (window as any).querytide;
const pack = (window as any).PACK;
const names: Record<string, string> = {
  delivery: "Delivery orders",
  flights: "NYC flights",
  racing: "Formula 1",
};
const titles: Record<string, string> = {
  delivery: "Delivery performance",
  flights: "Flight performance",
  racing: "Race performance",
};
const icons: Record<string, any> = {
  delivery: Package,
  flights: Plane,
  racing: Flag,
};
const selectedDB =
  new URLSearchParams(location.search).get("dataset") || "delivery";
const db = Object.hasOwn(names, selectedDB) ? selectedDB : "delivery";
const Icon = icons[db] || Database;
function Mark() {
  return (
    <svg viewBox="0 0 42 42" width="39" height="39">
      <path d="M3 12L21 2l18 10-18 10Z" fill="#30cbae" />
      <path d="M3 12l18 10v18L3 30Z" fill="#005b53" />
      <path d="M21 22l18-10v18L21 40Z" fill="#009782" />
      <path d="M12 17L30 7l.1 11-9 5v10L12 28Z" fill="#d0fff0" />
    </svg>
  );
}
function Landscape() {
  return (
    <svg
      className="sky"
      viewBox="0 0 360 148"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="sky" x2="1" y2=".35">
          <stop stopColor="#103b38" />
          <stop offset="1" stopColor="#146a61" />
        </linearGradient>
        <linearGradient id="sun" x2="0" y2="1">
          <stop stopColor="#fffac2" />
          <stop offset="1" stopColor="#ffb87c" />
        </linearGradient>
      </defs>
      <path d="M0 0H360V148H0Z" fill="url(#sky)" />
      <circle cx="225" cy="68" r="30" fill="url(#sun)" />
      {Array.from({ length: 43 }, (_, i) => (
        <path
          key={i}
          d={`M-2 ${86 + i * 2} C70 ${60 + i * 2} 95 ${135 + i} 172 ${90 + i * 2} S265 ${28 + i * 3} 380 ${87 + i * 0.9}`}
          fill="none"
          stroke="#7fdec0"
          strokeWidth=".7"
          opacity=".63"
        />
      ))}
      {Array.from({ length: 39 }, (_, i) => (
        <path
          key={i}
          d={`M-8 ${59 + i * 3} C70 ${61 + i * 3} 105 ${127 + i * 1.3} 215 ${110 + i * 1.8} S304 ${57 + i * 2} 368 ${48 + i * 2}`}
          fill="none"
          stroke="#5be0b5"
          strokeWidth=".95"
          opacity=".9"
        />
      ))}
    </svg>
  );
}
function Details({ a }: { a: any }) {
  return (
    <>
      {[
        "lineage",
        "sql",
        "parameters",
        "plan",
        "analysis",
        "definition",
        "data_version",
        "model",
        "usage",
        "context_hash",
      ].map(
        (k) =>
          a[k] != null && (
            <div key={k}>
              <h3>{k.replaceAll("_", " ")}</h3>
              <pre>{k === "sql" ? a[k] : JSON.stringify(a[k], null, 2)}</pre>
            </div>
          ),
      )}
    </>
  );
}
function Bench({
  report,
  detail,
}: {
  report: any[];
  detail: (r: any) => void;
}) {
  const [pick, set] = useState("all"),
    [level, L] = useState("All");
  const results = report.filter(
    (r) =>
      (pick === "all" || r.dataset === pick) &&
      (level === "All" || r.difficulty === level),
  );
  const first = report.filter((r) => r.first_pass).length,
    good = report.filter((r) => r.correct).length;
  return (
    <>
      <div className="spread mast">
        <div>
          <div className="kicker">TOK / DEEPSEEK-V4.1-FLASH-1214</div>
          <h1>Model benchmarks</h1>
        </div>
        <span className="badge">Recorded live run</span>
      </div>
      <div className="scores">
        {[
          [first, "First pass"],
          [good, "After retries"],
          [report.filter((r) => r.chart_ok).length, "Chart type matched"],
        ].map(([n, l]) => (
          <section key={l}>
            <small>{l}</small>
            <strong>
              {n} <small>/ {report.length}</small>
            </strong>
            <progress value={Number(n)} max={report.length} />
          </section>
        ))}
      </div>
      <p>
        Five medium and five hard questions per database. Plans and values were
        checked against independent calculations. Two flight requests needed a
        retry. Open any question to see its chart and reference values.
      </p>
      <section>
        <div className="spread filters">
          <select
            aria-label="Database filter"
            value={pick}
            onChange={(e) => set(e.target.value)}
          >
            <option value="all">All databases</option>
            {Object.keys(names).map((n) => (
              <option key={n} value={n}>
                {names[n]}
              </option>
            ))}
          </select>
          <div className="toggle">
            {["All", "Medium", "Hard"].map((x) => (
              <button key={x} onClick={() => L(x)} aria-pressed={level === x}>
                {x}
              </button>
            ))}
          </div>
        </div>
        {results.map((r) => (
          <button key={r.key} className="case" onClick={() => detail(r)}>
            <small>
              {names[r.dataset]} · {r.difficulty}
            </small>
            <span>{r.question}</span>
            <b className={r.first_pass ? "pass" : "retry"}>
              {r.first_pass ? <Check /> : <RefreshCw />}
              {r.first_pass ? "Passed" : r.correct ? "Retried" : "Review"}
            </b>
            <ChevronRight />
          </button>
        ))}
      </section>
    </>
  );
}
function Builder({ c, plan, run }: any) {
  const end = new Date(Date.parse(c.snapshot.stop_day) - 86400000)
    .toISOString()
    .slice(0, 10);
  const filter = c.states ? "state" : "filter_value",
    choices = c.states || c.catalog.values;
  const [error, setError] = useState("");
  const [detail, mode] = useState(false);
  const [schema, S] = useState<any>();
  const [field, F] = useState("");
  useEffect(() => {
    if (cloud)
      fetch("/" + db + ".schema.json")
        .then((r) => r.json())
        .then(S)
        .catch(() => setError("Unable to load record fields."));
  }, []);
  if (detail && schema)
    return (
      <form
        className="builder"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const fields = schema.columns;
          const where = field
            ? [{ field, op: form.get("operator"), value: form.get("value") }]
            : [];
          run({
            action: "query",
            queries: [
              {
                title: names[db] + " records",
                fields,
                where,
                limit: Number(form.get("limit")),
                order_by: form.get("order"),
                direction: form.get("direction"),
              },
            ],
          });
        }}
      >
        <div className="toggle">
          <button
            type="button"
            aria-pressed="false"
            onClick={() => mode(false)}
          >
            Summary
          </button>
          <button type="button" aria-pressed="true">
            Records
          </button>
        </div>
        <label>
          Filter by
          <select value={field} onChange={(e) => F(e.target.value)}>
            <option value="">All records</option>
            {schema.columns.map((k: string) => (
              <option key={k} value={k}>
                {k.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>
        {field && (
          <>
            <label>
              Condition
              <select name="operator">
                {["=", "contains", "!=", ">", ">=", "<", "<="].map((op) => (
                  <option key={op}>{op}</option>
                ))}
              </select>
            </label>
            <label>
              Value
              <input
                key={field}
                required
                name="value"
                list="known-values"
                maxLength={120}
                placeholder={field === "day" ? "YYYY-MM-DD" : "Filter value"}
              />
            </label>
            <datalist id="known-values">
              {schema.values[field]?.map((v: string) => (
                <option value={v} key={v} />
              ))}
            </datalist>
          </>
        )}
        <label>
          Order by
          <select name="order">
            {schema.columns.map((k: string) => (
              <option key={k} value={k}>
                {k.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>
        <label>
          Sort
          <select name="direction">
            <option value="asc">Ascending</option>
            <option value="desc">Descending</option>
          </select>
        </label>
        <label>
          Rows
          <input
            type="number"
            required
            min={1}
            max={1000}
            defaultValue={100}
            name="limit"
          />
        </label>
        <button type="submit" className="primary">
          Show records
        </button>
        <small>Runs without using an AI question.</small>
      </form>
    );
  return (
    <form
      className="builder"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const start = String(form.get("start")),
          last = String(form.get("end"));
        if (start > last) {
          setError("Start must be on or before end.");
          return;
        }
        const metric = String(form.get("metric")),
          group_by = String(form.get("dimension"));
        run({
          metric,
          group_by,
          start,
          end_exclusive: new Date(Date.parse(last) + 86400000)
            .toISOString()
            .slice(0, 10),
          [filter]: form.get("filter") || null,
        });
      }}
    >
      {cloud && (
        <div className="toggle">
          <button type="button" aria-pressed="true">
            Summary
          </button>
          <button
            type="button"
            disabled={!schema}
            aria-pressed="false"
            onClick={() => mode(true)}
          >
            Records
          </button>
        </div>
      )}
      <label>
        Metric
        <select name="metric" defaultValue={plan?.metric}>
          {Object.keys(c.catalog.metrics).map((k) => (
            <option value={k} key={k}>
              {labels[k] || k}
            </option>
          ))}
        </select>
      </label>
      <label>
        Group by
        <select name="dimension" defaultValue={plan?.group_by}>
          {c.catalog.dimensions.map((k: string) => (
            <option value={k} key={k}>
              {labels[k] || k.replaceAll("_", " ")}
            </option>
          ))}
        </select>
      </label>
      <label>
        {c.states ? "State" : c.catalog.filter.replaceAll("_", " ")}
        <select name="filter" defaultValue={plan?.[filter] || ""}>
          <option value="">All</option>
          {choices.map((k: string) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <label>
        Start date
        <input
          name="start"
          type="date"
          required
          min={c.snapshot.first_day}
          max={end}
          defaultValue={plan?.start || c.snapshot.first_day}
        />
      </label>
      <label>
        End date
        <input
          name="end"
          type="date"
          required
          min={c.snapshot.first_day}
          max={end}
          defaultValue={
            plan
              ? new Date(Date.parse(plan.end_exclusive) - 86400000)
                  .toISOString()
                  .slice(0, 10)
              : end
          }
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="primary">
        Run query
      </button>
      <small>Runs in your browser without using an AI question.</small>
    </form>
  );
}
function App() {
  const [tab, T] = useState(
      !pack && location.hash === "#studio"
        ? "studio"
        : location.hash === "#tests"
          ? "tests"
          : "dashboard",
    ),
    [report, R] = useState<any[]>(pack?.report || []),
    [c, C] = useState<any>(),
    [a, A] = useState<any>(),
    [k, K] = useState(""),
    [q, Q] = useState(""),
    [submitted, submit] = useState(""),
    [msg, M] = useState(""),
    [busy, B] = useState(false),
    [panel, P] = useState(""),
    [live, L] = useState(false),
    [epoch, tick] = useState(0),
    [history, H] = useState<any[]>([]),
    [selected, D] = useState<any>();
  const show = (d: any) => {
    A(d);
    K(keyOf(d));
    M("");
    Q("");
    P("");
  };
  async function ask(question: string, start = false, custom?: any) {
    if (busy || !question.trim()) return;
    submit(question);
    B(true);
    M("");
    P("");
    try {
      const prev = start ? null : a?.id;
      const d = cloud
        ? await cloud.ask(
            db,
            question,
            start ? null : a?.plan,
            live && !start && !custom,
            custom,
          )
        : pack
          ? question === "Just SP, same months." && a
            ? pack.data[db].followups[a.question] ||
              pack.data[db].answers[question]
            : pack.data[db].answers[question]
          : await (
              await fetch("/ask", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  dataset: db,
                  mode: live && !start ? "live" : "replay",
                  question,
                  previous: prev,
                }),
              })
            ).json();
      if (!d || d.action !== "query") {
        M(d?.message || d?.detail || "Choose a saved question in Examples.");
        return;
      }
      const next = {
        ...d,
        question: pack && d.followupOf ? d.followupOf : question,
      };
      show(next);
      H((h) => [next, ...h].slice(0, 15));
    } catch (e: any) {
      M(
        cloud
          ? e.message
          : "Unable to load this answer. Check the server and try again.",
      );
    } finally {
      B(false);
      if (cloud && !start)
        requestAnimationFrame(() =>
          document
            .querySelector(".responseCard")
            ?.scrollIntoView({ behavior: "smooth", block: "nearest" }),
        );
    }
  }
  useEffect(() => {
    async function load() {
      try {
        const catalog = cloud
          ? await cloud.catalog(db)
          : pack
            ? pack.data[db].catalog
            : await (
                await fetch("/catalog?dataset=" + encodeURIComponent(db))
              ).json();
        if (!catalog.examples) throw Error();
        Object.keys(catalog.catalog.metrics).forEach((k) => {
          if (!labels[k]) labels[k] = k.replaceAll("_", " ");
        });
        if (cloud) {
          L(catalog.live && !catalog.quota?.blocked);
          if (!catalog.admin && location.hash === "#studio") T("dashboard");
        }
        C(catalog);
        ask(catalog.examples[0], true);
        if (!pack) R(await (await fetch("/benchmark.json")).json());
      } catch {
        M("Cannot load the workspace.");
      }
    }
    load();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") P("");
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    if (!cloud || !cloud.account.quota?.reset) return;
    const delay = cloud.account.quota.reset - Date.now();
    const timer = setTimeout(
      async () => {
        try {
          const r = await fetch("/account", { cache: "no-store" });
          if (!r.ok) return;
          Object.assign(cloud.account, await r.json());
          tick((x) => x + 1);
          if (!cloud.account.quota?.blocked && cloud.account.live) L(true);
        } catch {}
      },
      Math.max(1000, delay + 500),
    );
    return () => clearTimeout(timer);
  }, [epoch, cloud?.account.quota?.reset]);
  const navigate = (x: string) => {
    T(x);
    location.hash = x;
    P("");
  };
  const p = a?.results ? undefined : a?.plan;
  const date = (s: string, off = 0) =>
    new Date(Date.parse(s) - off).toLocaleDateString("en-US", {
      timeZone: "UTC",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  const choices = db === "delivery" ? [0, 1, 3, 4] : [0, 1, 2, 3];
  const inspect = () => P("Query details");
  return (
    <>
      <header>
        <nav>
          <div className="brand">
            <Mark />
            Query<span>Tide</span>
          </div>
          <div className="tabs">
            {[
              ["dashboard", "Dashboard", LayoutDashboard],
              ["tests", "Benchmarks", FlaskConical],
              ...(!pack && (!cloud || c?.admin)
                ? [["studio", "Developer", CodeXml]]
                : []),
            ].map(([id, name, I]: any) => (
              <button
                key={id}
                onClick={() => navigate(id)}
                aria-pressed={tab === id}
              >
                <I />
                {name}
              </button>
            ))}
          </div>
          <div className="tools">
            {cloud && db !== "delivery" && <button onClick={()=>P("Relationships")} aria-label="Relationships"><Layers3/><span>Schema</span></button>}
            <button
              onClick={() => P("Metric catalog")}
              aria-label="Metric catalog"
            >
              <BookOpen />
              <span>Catalog</span>
            </button>
            <div className="db">
              <Icon />
              <select
                value={db}
                aria-label="Database"
                onChange={(e) => {
                  location.href =
                    location.href.split(/[?#]/)[0] +
                    "?dataset=" +
                    e.target.value +
                    "#" +
                    tab;
                }}
              >
                {Object.keys(names).map((n) => (
                  <option key={n} value={n}>
                    {names[n]}
                  </option>
                ))}
                {cloud && <option value="commerce">Global Commerce</option>}
              </select>
              <ChevronDown />
            </div>
          </div>
        </nav>
      </header>
      <main>
        {tab === "studio" && (!cloud || c?.admin) ? (
          <Studio db={db} />
        ) : tab === "tests" ? (
          <Bench
            report={report}
            detail={(r) => {
              D(r);
              P("Benchmark result");
            }}
          />
        ) : (
          <>
            <div className="spread mast">
              <div>
                <div className="kicker">
                  <Database />
                  {c?.backend || "DuckDB"} <span>/</span>{" "}
                  {db === "delivery" ? "Synthetic orders" : c?.snapshot.version}
                </div>
                <h1>{titles[db]}</h1>
              </div>
              <div className="row">
                {p && !msg && !busy && (
                  <div className="dates">
                    <CalendarDays />
                    {date(p.start)} – {date(p.end_exclusive, 86400000)}
                  </div>
                )}
                <button
                  className="outline"
                  aria-label="Analysis history"
                  onClick={() => P("Analysis history")}
                >
                  <History />
                </button>
              </div>
            </div>
            {!cloud && msg && (
              <p className="notice" role="status">
                {String(msg)}
              </p>
            )}
            <div className="layout">
              <div className="left">
                {cloud && (a || busy || msg) && (
                  <Answer
                    a={a}
                    busy={busy}
                    msg={msg}
                    question={submitted}
                    inspect={inspect}
                    retry={() => {
                      Q(submitted);
                      document.querySelector("textarea")?.focus();
                    }}
                  />
                )}
                {cloud && (busy || msg) ? null : a?.results ? (
                  <Results key={a.id} a={a} inspect={inspect} />
                ) : a ? (
                  <>
                    <Metrics a={a} metric={k} set={K} />
                    <Chart a={a} key={a.id + k} k={k} inspect={inspect} />
                    <section className="data">
                      <div className="spread">
                        <h2>Underlying data</h2>
                        <small>{a.rows.length} groups</small>
                      </div>
                      <Grid rows={a.rows} />
                      <p>
                        {a.definition.description} {a.warnings.join(". ")}
                      </p>
                    </section>
                  </>
                ) : (
                  <section>
                    {busy
                      ? "Loading analysis…"
                      : "Choose an example or ask a question to begin."}
                  </section>
                )}
              </div>
              <div className="right">
                <section className="assistant">
                  <div className="banner">
                    <Landscape />
                    <h2>
                      <Sparkles />
                      Ask QueryTide
                    </h2>
                    <button onClick={() => P("Connection")}>
                      <b />
                      {live ? "Live" : cloud ? "Explore" : "Replay"}
                      <ChevronDown />
                    </button>
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      ask(q);
                    }}
                  >
                    {cloud && c && (
                      <div className="cloudQuota">
                        <button type="button" onClick={() => P("Build query")}>
                          <SlidersHorizontal />
                          Build query
                        </button>
                        <span>
                          {c.admin
                            ? "Admin"
                            : cloud.account.quota?.unavailable
                              ? "Explore only"
                              : (cloud.account.quota?.remaining ?? 10) +
                                " / 10 AI left"}
                        </span>
                      </div>
                    )}
                    <textarea
                      aria-label="Question"
                      rows={3}
                      maxLength={800}
                      value={q}
                      onChange={(e) => Q(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          ask(q);
                        }
                      }}
                      placeholder={
                        live
                          ? "Ask a question about your data…"
                          : "Choose a question to explore…"
                      }
                    />
                    <div className="spread">
                      <button type="button" onClick={() => P("Examples")}>
                        <MessageSquareText />
                        Examples
                      </button>
                      <button
                        className="send"
                        aria-label="Submit question"
                        disabled={busy || !q.trim()}
                      >
                        <ArrowUp />
                      </button>
                    </div>
                  </form>
                  <div className="suggest">
                    <div className="kicker">Suggested questions</div>
                    {cloud && db === "racing" && (
                      <button
                        disabled={busy}
                        onClick={() =>
                          ask(
                            "Which Chinese drivers raced in F1, and in which seasons?",
                            true,
                            {
                              action: "query",
                              queries: [
                                {
                                  title: "Entries by season",
                                  fields: ["season"],
                                  measures: ["entries", "total_points"],
                                  where: [
                                    {
                                      field: "driver_origin",
                                      op: "=",
                                      value: "china",
                                    },
                                  ],
                                  chart: "bar",
                                },
                                {
                                  title: "Drivers",
                                  fields: ["driver"],
                                  measures: ["entries", "best_finish"],
                                  where: [
                                    {
                                      field: "driver_origin",
                                      op: "=",
                                      value: "china",
                                    },
                                  ],
                                },
                                {
                                  title: "Race records",
                                  fields: [
                                    "day",
                                    "driver",
                                    "grand_prix",
                                    "constructor",
                                    "finish",
                                    "points",
                                  ],
                                  where: [
                                    {
                                      field: "driver_origin",
                                      op: "=",
                                      value: "china",
                                    },
                                  ],
                                },
                              ],
                            },
                          )
                        }
                      >
                        Which Chinese drivers raced in F1, and in which seasons?
                        <ArrowUpRight />
                      </button>
                    )}
                    {c &&
                      choices.map((i) => (
                        <button
                          key={i}
                          disabled={busy}
                          onClick={() => ask(c.examples[i], !!cloud)}
                        >
                          {c.examples[i]}
                          <ArrowUpRight />
                        </button>
                      ))}
                  </div>
                </section>
                {!cloud && (
                  <section className="current">
                    <div className="spread">
                      <div className="kicker">Current analysis</div>
                      <button
                        aria-label="Reset analysis"
                        disabled={busy}
                        onClick={() => {
                          A(undefined);
                          Q("");
                          M("");
                        }}
                      >
                        <Plus />
                      </button>
                    </div>
                    {busy ? (
                      <p>Running analysis…</p>
                    ) : a ? (
                      <>
                        <p>{a.question}</p>
                        {a.change_pp != null && !a.analysis && (
                          <p>
                            {fmt("change_pp", a.change_pp)} from the prior month
                          </p>
                        )}
                        {a.analysis?.limit && (
                          <p>
                            Totals cover the {a.rows.length} displayed groups
                            only.
                          </p>
                        )}
                        <div className="row">
                          <span className="badge">
                            {a.mode === "live"
                              ? "Live"
                              : cloud
                                ? "Query"
                                : "Replay"}
                          </span>
                          {(p.state || p.filter_value) && (
                            <span className="badge">
                              {p.state || p.filter_value}
                            </span>
                          )}
                          <small>{a.total_ms} ms</small>
                        </div>
                      </>
                    ) : (
                      <p>New analysis</p>
                    )}
                  </section>
                )}
              </div>
            </div>
          </>
        )}
      </main>
      {panel && (
        <div className="overlay" onClick={() => P("")}>
          <div
            className={"drawer " + (panel === "Benchmark result" ? "wide" : "")}
            role="dialog"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="spread">
              <h2>{panel}</h2>
              <button onClick={() => P("")} aria-label="Close">
                <X />
              </button>
            </div>
            {panel === "Examples" &&
              c?.examples.map((x: string, i: number) => (
                <button
                  disabled={busy}
                  className="option"
                  key={i}
                  onClick={() =>
                    ask(
                      x,
                      !!cloud && x !== "Just SP, same months.",
                      cloud && x === "Just SP, same months." && p
                        ? { ...p, state: "SP" }
                        : undefined,
                    )
                  }
                >
                  {x}
                  <ArrowUpRight />
                </button>
              ))}
            {panel === "Analysis history" &&
              history.map((x: any, i: number) => (
                <button
                  className="option"
                  disabled={busy}
                  key={i}
                  onClick={() => show(x)}
                >
                  {x.question}
                  <ChevronRight />
                </button>
              ))}
            {panel === "Build query" && c && (
              <Builder
                c={c}
                plan={p}
                run={(v: any) =>
                  ask(
                    v.queries
                      ? v.queries[0].title
                      : (labels[v.metric] || v.metric) +
                          " by " +
                          v.group_by.replaceAll("_", " "),
                    true,
                    v,
                  )
                }
              />
            )}
            {panel === "Connection" && cloud && c && (
              <>
                <p>
                  Live questions use DeepSeek Flash through Tok. Examples and
                  the query builder are free. Your question, metric definitions
                  and previous plan go to the provider. Database rows stay in
                  your browser.
                </p>
                {c.admin ? (
                  <p>
                    Administrator ·{" "}
                    {c.ending
                      ? "Tok key ending in " + c.ending
                      : "AI key missing"}{" "}
                    · No visitor cap
                  </p>
                ) : (
                  <p>
                    {cloud.account.quota?.unavailable
                      ? "AI is unavailable because the network address could not be verified."
                      : (cloud.account.quota?.remaining ?? 10) +
                        " of 10 AI questions left for this IP across all datasets. The six-hour window starts with your first request."}{" "}
                    {cloud.account.quota?.reset &&
                      "Resets " +
                        new Date(cloud.account.quota.reset).toLocaleString() +
                        "."}
                  </p>
                )}
                <button
                  className="option"
                  disabled={!c.live || cloud.account.quota?.blocked}
                  onClick={() => {
                    L(true);
                    P("");
                  }}
                >
                  Live · DeepSeek Flash {live && <Check />}
                </button>
                <button
                  className="option"
                  onClick={() => {
                    L(false);
                    P("");
                  }}
                >
                  Explore examples {!live && <Check />}
                </button>
                <button className="option" onClick={() => P("Build query")}>
                  Build query · Unlimited
                </button>
                {!c.admin && (
                  <a
                    className="option"
                    target="_top"
                    href="/signin-with-chatgpt?returnTo=%2F%23studio"
                  >
                    Administrator sign-in
                  </a>
                )}
                <p>
                  <a href="/credits.txt" target="_blank" rel="noreferrer">
                    Data sources and licenses
                  </a>
                </p>
              </>
            )}
            {panel === "Connection" && !cloud && (
              <>
                <p>
                  Replay uses saved questions. Live sends your question, model
                  definitions and prior plan to the selected provider.
                </p>
                <button
                  className="option"
                  onClick={() => {
                    L(false);
                    P("");
                  }}
                >
                  Replay {!live && <Check />}
                </button>
                <button
                  className="option"
                  disabled={!c?.live}
                  onClick={() => {
                    L(true);
                    P("");
                  }}
                >
                  Live · {c?.model}
                  {live && <Check />}
                </button>
                {!c?.live && (
                  <p>
                    To enable Tok, start the local app with{" "}
                    <code>python run.py --live --provider tok</code> and enter
                    the key in your terminal.
                  </p>
                )}
              </>
            )}
            {panel === "Metric catalog" && c && (
              <>
                {Object.entries(c.catalog.metrics).map(([id, m]: any) => (
                  <div key={id}>
                    <h3>{labels[id]}</h3>
                    <p>{m.description}</p>
                    <code>
                      {m.numerator ? m.numerator + " / " + m.denominator : id}
                    </code>
                  </div>
                ))}
                <h3>Workflow</h3>
                <p>{c.comparison_skill?.instructions}</p>
              </>
            )}
            {panel === "Relationships" && <Schema db={db} active={a?.results?.flatMap((r:any)=>r.lineage)}/>}
            {panel === "Query details" && a && <Details a={a} />}
            {panel === "Benchmark result" && selected && (
              <>
                <h3>
                  {names[selected.dataset]} · {selected.difficulty}
                </h3>
                <p>{selected.question}</p>
                <p className="badge">
                  {selected.correct ? "Reference matched" : "Review needed"} ·{" "}
                  {selected.first_pass ? "First pass" : "On retry"} ·{" "}
                  {selected.answer.chart}
                </p>
                {selected.first_error && (
                  <p>First attempt — {selected.first_error}</p>
                )}
                {selected.answer.rows && (
                  <>
                    <Chart a={selected.answer} k={keyOf(selected.answer)} />
                    <h3>Reference comparison</h3>
                    <table>
                      <thead>
                        <tr>
                          <th>Group</th>
                          <th>Expected</th>
                          <th>Returned</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selected.expected.map(([b, v]: any, i: number) => (
                          <tr key={b}>
                            <td>{b}</td>
                            <td>{fmt(keyOf(selected.answer), v)}</td>
                            <td>
                              {selected.actual[i]
                                ? fmt(
                                    keyOf(selected.answer),
                                    selected.actual[i][1],
                                  )
                                : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}
                <Details a={selected.answer} />
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(cloud && selectedDB==="commerce" ? <Commerce/> : <App />);
