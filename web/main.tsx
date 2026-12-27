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
const db = new URLSearchParams(location.search).get("dataset") || "delivery";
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
    [msg, M] = useState(""),
    [busy, B] = useState(false),
    [panel, P] = useState(""),
    [live, L] = useState(false),
    [history, H] = useState<any[]>([]),
    [selected, D] = useState<any>();
  const show = (d: any) => {
    A(d);
    K(keyOf(d));
    M("");
    Q("");
    P("");
  };
  async function ask(question: string, start = false) {
    if (busy || !question.trim()) return;
    B(true);
    M("");
    P("");
    try {
      const prev = start ? null : a?.id;
      const d = pack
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
    } catch {
      M("Unable to load this answer. Check the server and try again.");
    } finally {
      B(false);
    }
  }
  useEffect(() => {
    async function load() {
      try {
        const catalog = pack
          ? pack.data[db].catalog
          : await (
              await fetch("/catalog?dataset=" + encodeURIComponent(db))
            ).json();
        if (!catalog.examples) throw Error();
        Object.keys(catalog.catalog.metrics).forEach((k) => {
          if (!labels[k]) labels[k] = k.replaceAll("_", " ");
        });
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
  const navigate = (x: string) => {
    T(x);
    location.hash = x;
    P("");
  };
  const p = a?.plan;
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
              ...(!pack ? [["studio", "Developer", CodeXml]] : []),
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
              </select>
              <ChevronDown />
            </div>
          </div>
        </nav>
      </header>
      <main>
        {tab === "studio" ? (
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
                {p && (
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
            {msg && (
              <p className="notice" role="status">
                {String(msg)}
              </p>
            )}
            <div className="layout">
              <div className="left">
                {a ? (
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
                      Ask Lens
                    </h2>
                    <button onClick={() => P("Connection")}>
                      <b />
                      {live ? "Live" : "Replay"}
                      <ChevronDown />
                    </button>
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      ask(q);
                    }}
                  >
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
                    {c &&
                      choices.map((i) => (
                        <button
                          key={i}
                          disabled={busy}
                          onClick={() => ask(c.examples[i])}
                        >
                          {c.examples[i]}
                          <ArrowUpRight />
                        </button>
                      ))}
                  </div>
                </section>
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
                          {a.mode === "live" ? "Live" : "Replay"}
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
                  onClick={() => ask(x)}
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
            {panel === "Connection" && (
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
createRoot(document.getElementById("root")!).render(<App />);
