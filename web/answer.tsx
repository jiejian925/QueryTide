import { useState } from "react";
import { TriangleAlert, Sparkles, CodeXml, ChartColumn, Table2, Download } from "lucide-react";
import { Plot, labels, fmt } from "./charts";
const name = (k: string) =>
  Object.hasOwn(labels, k) ? labels[k] : k.replaceAll("_", " ");
const value = (k: string, v: any) =>
  v == null ? "—" : /(^|_)(year|season|id)$/i.test(k) ? String(v) :
    typeof v === "number" ? fmt(k, v) : String(v);
const list = (a: any[]) => new Intl.ListFormat("en").format(a.map(String));
function describe(r: any) {
  const { fields: f, rows, measures: m, metric: k, truncated } = r;
  if (!rows.length) return "No matching records.";
  const first = rows[0];
  const stats = (row: any) =>
    m.map((key: string) => name(key) + " " + value(key, row[key])).join(" · ");
  if (!f.length) return stats(first);
  if (!m.length)
    return rows.length === 1
      ? f.map((x: string) => name(x) + " " + value(x, first[x])).join(" · ")
      : (truncated ? "First " : "") + rows.length + " matching records";
  if (rows.length <= 4)
    return rows
      .map(
        (row: any) =>
          f.map((x: string) => value(x, row[x])).join(" / ") +
          " · " +
          stats(row),
      )
      .join("  •  ");
  const valid = rows.filter((v: any) => typeof v[k] === "number");
  if (!valid.length) return "No recorded values for " + name(k);
  if (
    !truncated &&
    r.period &&
    f.length === 1 &&
    valid.length === rows.length &&
    rows.length > 4
  ) {
    const ordered = [...valid].sort((a, b) =>
      String(a[r.period]).localeCompare(String(b[r.period])),
    );
    const a = ordered[0],
      b = ordered.at(-1);
    return (
      name(k) +
      " went from " +
      value(k, a[k]) +
      " in " +
      a[r.period] +
      " to " +
      value(k, b[k]) +
      " in " +
      b[r.period] +
      "."
    );
  }
  const peak = valid.reduce((x: any, y: any) => (x[k] >= y[k] ? x : y));
  return (
    "Highest " +
    name(k).toLowerCase() +
    " among " +
    rows.length +
    " displayed groups was " +
    value(k, peak[k]) +
    " for " +
    f.map((x: string) => value(x, peak[x])).join(" / ") +
    "."
  );
}
function summary(a: any) {
  const results = a.results;
  if (results) {
    if (a.dataset === "racing") {
      const byYear = results.find(
        (r: any) => r.rows.length && r.fields.includes("season"),
      );
      const rows = results.flatMap((r: any) => r.rows);
      const drivers = [
        ...new Set(rows.map((r: any) => r.driver).filter(Boolean)),
      ];
      const seasons = [
        ...new Set(rows.map((r: any) => r.season).filter(Boolean)),
      ].sort();
      const origin = results
        .map(
          (r: any) =>
            r.filters.find(
              (x: any) =>
                x.field === "driver_origin" &&
                ["=", "in"].includes(x.op || "="),
            )?.value,
        )
        .find(Boolean);
      const consistent = results.every(
        (r: any) =>
          JSON.stringify(r.filters) === JSON.stringify(results[0].filters),
      );
      if (
        consistent &&
        drivers.length === 1 &&
        seasons.length &&
        seasons.length <= 10 &&
        !results.some((r: any) => r.truncated)
      ) {
        const sum =
          byYear?.rows.every((r: any) => typeof r.entries === "number") &&
          byYear.rows.reduce((n: number, r: any) => n + r.entries, 0);
        const nationality = origin
          ? String(origin)
              .split("-")
              .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
              .join(" ")
          : "";
        return [
          list(drivers) + " raced in " + list(seasons) + ".",
          [
            nationality ? "Driver nationality · " + nationality : "",
            sum ? sum + " Grand Prix result rows" : "",
          ]
            .filter(Boolean)
            .join("  /  "),
        ];
      }
    }
    const answers = results.map(describe);
    return [answers[0], answers.slice(1, 3).join("   ")];
  }
  const k = a.plan.metric,
    rows = a.rows;
  if (!rows?.length) return ["No matching records.", ""];
  const peak = rows.reduce((x: any, y: any) => (x[k] >= y[k] ? x : y));
  const group = /^\d{4}-\d\d-01$/.test(peak.bucket)
    ? new Date(peak.bucket).toLocaleDateString("en", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      })
    : peak.bucket;
  return [
    name(k) +
      (rows.length > 1 ? " peaked at " : " was ") +
      fmt(k, peak[k]) +
      " in " +
      group +
      ".",
    a.definition.description,
  ];
}
/** What differs from the question, with the results it belongs to. */
function mismatches(a: any): [string, string[]][] {
  const found = new Map<string, string[]>();
  for (const r of a?.results || [])
    for (const text of r.warning || [])
      found.set(text, [...(found.get(text) || []), r.title]);
  return [...found];
}
const sides = [
  ["code", "Checked by code"],
  ["ai", "Chosen by the AI"],
];
function Receipt({ rows }: any) {
  return (
    <div className="receipt">
      <h3>How this answer was scoped</h3>
      <div className="sides">
        {sides.map(([by, title]) => {
          const part = rows.filter((x: any) => x.by === by);
          return part.length > 0 && (
            <div key={by}>
              <h4>{title}</h4>
              <dl>
                {part.map((x: any, i: number) => (
                  <div key={i}>
                    <dt>{x.label}</dt>
                    <dd>
                      {x.text}
                      {x.note && <small>{x.note}</small>}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          );
        })}
      </div>
    </div>
  );
}
export function Answer({ a, busy, msg, question, inspect, retry, again }: any) {
  const [headline, body] = busy
    ? [
        "Working through your question…",
        "Choosing the data, checking the query and preparing your answer.",
      ]
    : msg
      ? ["Let’s refine this question", msg]
      : summary(a);
  const warnings = busy || msg ? [] : mismatches(a);
  return (
    <section
      className={"responseCard" + (busy ? " working" : warnings.length ? " check" : "")}
      role="status"
      aria-live="polite"
    >
      <div className="spread">
        <div className="kicker">
          {warnings.length ? <TriangleAlert /> : <Sparkles />}
          {busy ? "Analyzing" : msg ? "Query help" : warnings.length ? "Check this answer" : "Answer"}
        </div>
        {!msg && !busy && (
          <button onClick={inspect}>
            <CodeXml />
            {a.results?.length || 1} SQL{" "}
            {a.results?.length > 1 ? "queries" : "query"}
          </button>
        )}
      </div>
      <div className="asked">{busy || msg ? question : a.question}</div>
      <h2>{headline}</h2>
      {body && <p>{body}</p>}
      {warnings.length > 0 && (
        <ul>
          {warnings.map(([text, titles]) => (
            <li key={text}>
              {text}
              {a.results.length > 1 && <small>In {list(titles)}</small>}
            </li>
          ))}
        </ul>
      )}
      {!busy&&!msg&&a?.assumptions&&<p><b>The AI’s note:</b> {a.assumptions}</p>}
      {!busy&&!msg&&a?.revision&&<small>Generated SQL · GitLab {a.revision.slice(0,8)} · schema.yml + skills.md</small>}
      {!busy&&!msg&&a?.cached&&<p>Saved answer from {new Date(a.cached).toLocaleString([],{dateStyle:"medium",timeStyle:"short"})}. No AI question was used. <button onClick={again}>Ask again</button></p>}
      {msg && <button onClick={retry}>Edit question</button>}
    </section>
  );
}
function download(rows: any[], cols: string[]) {
  const csv = [cols, ...rows.map((r) => cols.map((k) => r[k]))]
    .map((row) =>
      row
        .map(
          (v: any) =>
            '"' +
            (typeof v === "string" && /^[=+@-]/.test(v) ? "'" : "") +
            String(v ?? "").replaceAll('"', '""') +
            '"',
        )
        .join(","),
    )
    .join("\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  link.download = "querytide-results.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
function Comparison({ r, metric }: any) {
  const times: string[] = Array.from(
    new Set<string>(r.rows.map((v: any) => v[r.period])),
  ).sort();
  const groups: string[] = Array.from(
    new Set<string>(r.rows.map((v: any) => String(v[r.split] ?? "Unknown"))),
  ).sort();
  const colors = [
    "#00796e",
    "#635ad2",
    "#d67930",
    "#2577b9",
    "#bb4779",
    "#587725",
  ];
  const vals = r.rows.map((v: any) => v[metric]).filter(Number.isFinite);
  if (!vals.length) return null;
  const lo = Math.min(0, ...vals),
    hi = Math.max(...vals, 0),
    width = Math.max(640, times.length * 87);
  const x = (i: number) => 80 + (i * (width - 138)) / (times.length - 1);
  const y = (v: number) => 224 - ((v - lo) * 190) / (hi - lo || 1);
  return (
    <div className="comparePlot">
      <div className="axisName">
        {name(metric)} by {name(r.period)} and {name(r.split)}
      </div>
      <div className="row">
        {groups.map((v, i) => (
          <span key={v}>
            <i style={{ background: colors[i] }} />
            {v}
          </span>
        ))}
      </div>
      <div className="scroll">
        <svg
          role="img"
          aria-label={r.title}
          viewBox={"0 0 " + width + " 270"}
          style={{ minWidth: width * 0.8, width: "100%", display: "block" }}
        >
          {[0, 1, 2, 3, 4].map((i) => {
            const v = lo + ((hi - lo) * i) / 4;
            return (
              <g key={i}>
                <line
                  x1={70}
                  x2={width - 30}
                  y1={y(v)}
                  y2={y(v)}
                  stroke="#dce9e6"
                />
                <text x={60} y={y(v) + 4} textAnchor="end">
                  {value(
                    metric,
                    +v.toFixed(2 + (metric.endsWith("_rate") ? 2 : 0)),
                  )}
                </text>
              </g>
            );
          })}
          {times.map((v, i) => (
            <text textAnchor="middle" x={x(i)} y={251} key={i}>
              {r.period.includes("month") ? v.slice(0, 7) : v}
            </text>
          ))}
          {groups.map((group, j) => {
            const points = times.map(
              (t) =>
                r.rows.find(
                  (v: any) =>
                    String(v[r.split] ?? "Unknown") === group &&
                    v[r.period] === t,
                )?.[metric],
            );
            return (
              <g key={group}>
                <path
                  d={points
                    .map((v, i) =>
                      Number.isFinite(v)
                        ? (Number.isFinite(points[i - 1]) ? "L" : "M") +
                          x(i) +
                          " " +
                          y(v)
                        : "",
                    )
                    .join(" ")}
                  fill="none"
                  stroke={colors[j]}
                  strokeWidth={3}
                />
                {points.map(
                  (v, i) =>
                    Number.isFinite(v) && (
                      <circle
                        key={i}
                        cx={x(i)}
                        cy={y(v)}
                        r={5}
                        fill="white"
                        stroke={colors[j]}
                        strokeWidth={3}
                      >
                        <title>
                          {group + " · " + times[i] + " · " + value(metric, v)}
                        </title>
                      </circle>
                    ),
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
function Sheet({ r, inspect }: any) {
  const [key, K] = useState(r.metric),
    [kind, V] = useState(r.chart),
    [page, P] = useState(0);
  if (!r.rows.length)
    return (
      <section className="sheet">
        No records match these filters.{" "}
        <button onClick={inspect}>Inspect SQL</button>
        {r.receipt?.length > 0 && <Receipt rows={r.receipt} />}
      </section>
    );
  const cols = Object.keys(r.rows[0]),
    plottable =
      r.fields.length === 1 &&
      r.measures.length &&
      r.rows.length > 1 &&
      r.rows.length <= 100;
  const points = plottable
    ? r.rows
        .filter((x: any) => typeof x[key] === "number")
        .map((row: any) => ({
          bucket: String(row[r.fields[0]] ?? "Unknown"),
          [key]: row[key],
        }))
    : [];
  const modes =
    r.chart === "comparison"
      ? ["comparison", "table"]
      : plottable
        ? ["line", "bar", "horizontal", "table"]
        : ["table"];
  const pages = Math.ceil(r.rows.length / 15);
  return (
    <section className="sheet">
      <div className="spread">
        <h2>{r.title}</h2>
        <div className="row">
          {r.measures.length > 1 && (
            <select
              aria-label="Chart metric"
              value={key}
              onChange={(e) => K(e.target.value)}
            >
              {r.measures.map((m: string) => (
                <option value={m} key={m}>
                  {name(m)}
                </option>
              ))}
            </select>
          )}
          {plottable || r.chart === "comparison" ? (
            <select
              aria-label="Visualization"
              value={kind}
              onChange={(e) => V(e.target.value)}
            >
              {modes.map((x) => (
                <option key={x} value={x}>
                  {x === "comparison"
                    ? "Compare"
                    : x === "horizontal"
                      ? "Ranked bars"
                      : x === "bar"
                        ? "Columns"
                        : x === "line"
                          ? "Line"
                          : "Table"}
                  {x === r.chart ? " · Suggested" : ""}
                </option>
              ))}
            </select>
          ) : null}
          <button
            aria-label="Export CSV"
            onClick={() => download(r.rows, cols)}
          >
            <Download />
          </button>
        </div>
      </div>
      {r.filters.length > 0 && (
        <div className="chips">
          {r.filters.map((w: any, i: number) => (
            <span key={i}>
              {name(w.field)} {w.op || "="} {String(w.value ?? "")}
            </span>
          ))}
        </div>
      )}
      {kind === "comparison" && <Comparison r={r} metric={key} />}
      {kind !== "table" && points.length > 0 && (
        <div className="answerPlot">
          <div className="axisName">
            {name(key)} by {name(r.fields[0])}
          </div>
          <Plot
            key={kind + key}
            k={key}
            rows={points}
            kind={
              kind === "horizontal" && points.some((v: any) => v[key] < 0)
                ? "diverging"
                : kind
            }
          />
        </div>
      )}
      {r.receipt?.length > 0 && <Receipt rows={r.receipt} />}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {cols.map((k) => (
                <th key={k}>{name(k)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {r.rows
              .slice(page * 15, page * 15 + 15)
              .map((v: any, i: number) => (
                <tr key={i}>
                  {cols.map((k) => (
                    <td key={k}>{value(k, v[k])}</td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <div className="spread resultFoot">
        <span>
          {r.truncated ? "First " : ""}
          {r.rows.length} {r.rows.length===1?"row":"rows"} · {r.elapsed} ms{r.rollup?" · from daily totals":""}
        </span>
        {pages > 1 && (
          <div className="row">
            <button disabled={!page} onClick={() => P(page - 1)}>
              Previous
            </button>
            {page + 1} / {pages}
            <button disabled={page + 1 === pages} onClick={() => P(page + 1)}>
              Next
            </button>
          </div>
        )}
        <button onClick={inspect}>
          <CodeXml />
          Inspect SQL
        </button>
      </div>
    </section>
  );
}
export function Results({ a, inspect }: any) {
  const [index, I] = useState(() =>
    Math.max(
      0,
      a.results.findIndex((r: any) => r.chart !== "table"),
    ),
  );
  return (
    <div className="answerSheets">
      {a.results.length > 1 && (
        <div className="sheetTabs">
          {a.results.map((r: any, i: number) => (
            <button aria-pressed={i === index} key={i} onClick={() => I(i)}>
              {r.warning?.length ? <TriangleAlert aria-label="Check this result" /> : r.chart === "table" ? <Table2 /> : <ChartColumn />}
              {r.title}
            </button>
          ))}
        </div>
      )}
      <Sheet key={index} r={a.results[index]} inspect={inspect} />
    </div>
  );
}
