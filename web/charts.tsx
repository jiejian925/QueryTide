import { useState, useId } from "react";
import {
  ChartLine,
  ChartColumn,
  Table2,
  Download,
  CodeXml,
  Lightbulb,
  ArrowUpRight,
  Hash,
  Clock3,
  Percent,
  Layers,
} from "lucide-react";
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
  purchase_month: "purchase month",
  pit_band: "pit stop band",
  driver_origin: "driver nationality",
  destination_zone: "destination time zone",
  circuit_type: "circuit type",
  aircraft: "engine type",
};
export const fmt = (k: string, v: number) =>
  k.endsWith("_rate")
    ? (100 * v).toFixed(2) + "%"
    : k === "change_pp"
      ? (v > 0 ? "+" : "") + v.toFixed(2) + " pp"
      : v.toLocaleString("en-US");
/** Short labels keep large values inside the chart. The table shows every digit. */
const tag = (k: string, v: number) =>
  Math.abs(v) < 1e6 || k.endsWith("_rate") || k === "change_pp"
    ? fmt(k, v)
    : v.toLocaleString("en-US", { notation: "compact", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const month = (b: string) =>
  /^\d{4}-\d\d-\d\d$/.test(b)
    ? new Date(b).toLocaleDateString("en-US", {
        month: "short",
        timeZone: "UTC",
      })
    : b;
const time = (p: any) =>
  ["month", "purchase_month", "season"].includes(p.group_by);
const chartOf = (a: any) =>
  a.analysis?.chart ||
  (time(a.plan) ? "line" : a.rows.length > 5 ? "horizontal" : "bar");
export const keyOf = (a: any) =>
  a.analysis?.operation === "change" ? "change_pp" : a.plan.metric;
const palette = ["#008778", "#6265d9", "#e4833a"];
function Spark({ numbers, color }: { numbers: number[]; color: string }) {
  const id = useId(),
    lo = Math.min(...numbers),
    hi = Math.max(...numbers);
  const path = numbers
    .map(
      (v, i) =>
        (i ? "L" : "M") +
        (2 + (i * 96) / (numbers.length - 1 || 1)) +
        "," +
        (32 - (26 * (v - lo)) / (hi - lo || 1)),
    )
    .join(" ");
  return (
    <svg className="spark" viewBox="0 0 100 42">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor={color} stopOpacity=".22" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={path + " L98 42 H2 Z"} fill={"url(#" + id + ")"} />
      <path
        d={path}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}
export function Metrics({
  a,
  metric,
  set,
}: {
  a: any;
  metric: string;
  set: (k: string) => void;
}) {
  const { rows, definition: d, plan: p } = a;
  if (!rows.length) return null;
  const sum = (k: string) => rows.reduce((s: number, r: any) => s + r[k], 0);
  const metrics = d.denominator
    ? [p.metric, d.denominator, d.numerator]
    : [p.metric];
  if (keyOf(a) === "change_pp") return null;
  return (
    <div
      className="metrics"
      style={{ gridTemplateColumns: "repeat(" + metrics.length + ",1fr)" }}
    >
      {metrics.map((k, i) => {
        let Icon = [d.denominator ? Percent : Hash, Layers, Clock3][i];
        return (
          <button
            key={k}
            aria-pressed={metric === k}
            onClick={() => set(k)}
            className="metric"
            style={{ "--accent": palette[i] } as any}
          >
            <div className="row">
              <i>
                <Icon />
              </i>
              {labels[k]}
            </div>
            <div className="spread">
              <strong>
                {fmt(
                  k,
                  k === p.metric && d.denominator
                    ? sum(d.numerator) / sum(d.denominator)
                    : sum(k),
                )}
              </strong>
              {rows.length > 1 && (
                <Spark
                  numbers={rows.map((r: any) => r[k])}
                  color={palette[i]}
                />
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}
export function Plot({
  rows,
  k,
  kind,
}: {
  rows: any[];
  k: string;
  kind: string;
}) {
  const [idx, hover] = useState<number | null>(null),
    id = useId();
  const values = rows.map((r) => r[k]),
    max = Math.max(...values),
    peak = values.indexOf(max),
    active = idx ?? peak;
  const bound = Math.max(...values.map(Math.abs)) || 1,
    neg = kind === "diverging" || Math.min(...values) < 0;
  const unit = Math.pow(10, Math.floor(Math.log10(bound / 4))),
    top = Math.ceil(bound / (4 * unit)) * 4 * unit;
  const y = (v: number) =>
    neg ? 50 - (47 * v) / bound : 100 - (v * 100) / top;
  const x = (i: number) => (100 * (i + 0.5)) / rows.length;
  const path = values
    .map((v, i) => (i ? "L" : "M") + x(i) + "," + y(v))
    .join(" ");
  if (kind === "horizontal")
    return (
      <div className="horizontal" data-chart={kind}>
        {rows.map((r, i) => (
          <div key={r.bucket}>
            <span>{month(r.bucket)}</span>
            <div>
              <b
                style={{ width: Math.max(0, (values[i] * 100) / bound) + "%" }}
              />
            </div>
            <strong title={fmt(k, values[i])}>{tag(k, values[i])}</strong>
          </div>
        ))}
      </div>
    );
  return (
    <div className="scroll">
      <div
        className="plotwrap"
        style={{
          minWidth: Math.max(
            260,
            rows.length *
              (kind === "line"
                ? 21
                : Math.max(
                    36,
                    Math.max(...rows.map((r: any) => month(r.bucket).length)) *
                      7 +
                      14,
                  )),
          ),
        }}
      >
        <div
          className="plot"
          data-chart={kind}
          onMouseLeave={() => hover(null)}
        >
          {[0, 1, 2, 3, 4].map((j) => {
            const v = neg ? (bound * (2 - j)) / 2 : (top * (4 - j)) / 4;
            return (
              <div
                className="grid"
                style={{
                  top: y(v) + "%",
                  borderTop: neg && v === 0 ? "1px solid #607b75" : undefined,
                }}
                key={j}
              >
                <span>
                  {k.endsWith("_rate")
                    ? +(v * 100).toFixed(2) + "%"
                    : +v.toFixed(2)}
                </span>
              </div>
            );
          })}
          {kind === "line" && (
            <svg viewBox="0 0 100 100" preserveAspectRatio="none">
              <defs>
                <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                  <stop stopColor="#11b196" stopOpacity=".27" />
                  <stop offset="1" stopColor="#11b196" stopOpacity=".02" />
                </linearGradient>
              </defs>
              <path
                d={
                  path + " L" + x(rows.length - 1) + ",100 L" + x(0) + ",100 Z"
                }
                fill={"url(#" + id + ")"}
              />
              <path
                d={path}
                stroke="#008778"
                strokeWidth="3"
                fill="none"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          )}
          {rows.map((r, i) => (
            <div
              className={"point " + (active === i ? "active" : "")}
              key={r.bucket}
              tabIndex={0}
              onMouseEnter={() => hover(i)}
              onFocus={() => hover(i)}
              onBlur={() => hover(null)}
              aria-label={r.bucket + " " + fmt(k, values[i])}
            >
              {kind === "line" ? (
                <>
                  <div className="guide" />
                  <i style={{ top: y(values[i]) + "%" }} />
                </>
              ) : (
                <b
                  style={{
                    top: Math.min(y(values[i]), y(0)) + "%",
                    height: Math.abs(y(values[i]) - y(0)) + "%",
                    background: values[i] < 0 ? "#e68a59" : "#129681",
                  }}
                />
              )}
              {i === active && (
                <em style={{ top: y(values[i]) + "%" }}>{tag(k, values[i])}</em>
              )}
              <span>{month(r.bucket)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
export function Grid({ rows }: { rows: any[] }) {
  if (!rows.length) return null;
  const cols = Object.keys(rows[0]);
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {cols.map((k) => (
              <th key={k}>{labels[k] || k}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.bucket}>
              {cols.map((k) => (
                <td key={k}>{k === "bucket" ? r[k] : fmt(k, r[k])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Chart({
  a,
  k,
  inspect,
}: {
  a: any;
  k: string;
  inspect?: () => void;
}) {
  const [view, V] = useState("auto"),
    base = chartOf(a),
    kind = view === "auto" ? base : view;
  const { rows, plan: p } = a;
  if (!rows.length) return <section>No matching rows.</section>;
  const peak = rows.reduce((a: any, b: any) => (a[k] >= b[k] ? a : b));
  const csv = [Object.keys(rows[0]), ...rows.map((r: any) => Object.values(r))]
    .map((row) =>
      row
        .map((v: any) => '"' + String(v).replaceAll('"', '""') + '"')
        .join(","),
    )
    .join("\n");
  const views: any[] = [
    ["auto", base === "line" ? ChartLine : ChartColumn, "Suggested chart"],
    ...(time(p) && base === "line" ? [["bar", ChartColumn, "Bars"]] : []),
    ["table", Table2, "Table"],
  ];
  const group = labels[p.group_by] || p.group_by;
  return (
    <section className="chart">
      <div className="spread">
        <h2>
          {k === "change_pp" ? labels[p.metric] + " change" : labels[k]} by{" "}
          {group}
        </h2>
        <div className="row">
          <div className="toggle">
            {views.map(([v, Icon, title]) => (
              <button
                key={v}
                aria-label={title}
                aria-pressed={v === view}
                onClick={() => V(v)}
              >
                <Icon />
              </button>
            ))}
          </div>
          <a
            className="icon"
            aria-label="Export CSV"
            download={a.dataset + ".csv"}
            href={"data:text/csv;charset=utf-8," + encodeURIComponent(csv)}
          >
            <Download />
          </a>
        </div>
      </div>
      {kind === "table" ? (
        <Grid rows={rows} />
      ) : (
        <Plot key={k + kind} rows={rows} k={k} kind={kind} />
      )}
      <div className="foot spread">
        <span>
          <Lightbulb />{" "}
          {k === "change_pp"
            ? "Largest signed change"
            : a.analysis?.operation === "lowest"
              ? "Lowest"
              : "Peak"}{" "}
          ·{" "}
          {month(
            a.analysis?.operation === "lowest" ? rows[0].bucket : peak.bucket,
          )}{" "}
          · {fmt(k, a.analysis?.operation === "lowest" ? rows[0][k] : peak[k])}
        </span>
        {inspect && (
          <button onClick={inspect}>
            <CodeXml />
            Inspect SQL
          </button>
        )}
      </div>
    </section>
  );
}
