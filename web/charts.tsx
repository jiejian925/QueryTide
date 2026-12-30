import { useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { useWidth } from "./frame";
import { useLook } from "./look";
import { bucket, cap, fmt, isRate, monthName, name, nextMonth, period, tag, value } from "./view";
import type { View, Wave } from "./view";

/** Orange is above the average and teal below it. A measure without an average gets one color. */
export const tone = (view: View, v: number) =>
  view.avg !== undefined && view.rows.length > 1
    ? v >= view.avg
      ? "var(--up)"
      : "var(--down)"
    : view.k === "change_pp"
      ? v > 0
        ? "var(--up)"
        : "var(--down)"
      : "var(--flat)";

/** Round axis steps that hold every value and always include zero. */
export function scale(values: number[]) {
  let lo = Math.min(0, ...values);
  let hi = Math.max(0, ...values);
  if (lo === hi) hi = 1;
  const raw = (hi - lo) / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x * 4 >= (hi - lo) * 0.999999)!;
  const ticks: number[] = [];
  for (let i = Math.floor(lo / step + 1e-9); i <= Math.ceil(hi / step - 1e-9); i++) ticks.push(i * step);
  return { ticks, lo: ticks[0], hi: ticks.at(-1)! };
}
const axis = (k: string, v: number) =>
  isRate(k)
    ? +(100 * v).toFixed(2) + "%"
    : Math.abs(v) >= 1e4
      ? v.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 2 })
      : +v.toFixed(2) + "";

type Marks = { view: View; pick?: string; onPick?: (key: string) => void; hollow?: boolean; small?: boolean };
/** One stop in the tab order for the whole chart. The arrow keys move between its marks. */
function useArrows(view: View, pick: string | undefined, onPick?: (key: string) => void) {
  return (e: KeyboardEvent<Element>) => {
    if (!onPick) return;
    const at = view.rows.findIndex((r) => r.key === pick);
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    const next = e.key === "Home" ? 0 : e.key === "End" ? view.rows.length - 1 : step ? at + step : -1;
    const row = view.rows[next];
    const mark = row && e.currentTarget.querySelector<HTMLElement>(`[data-mark="${CSS.escape(row.key)}"]`);
    if (!mark) return;
    e.preventDefault();
    onPick(row.key);
    mark.focus({ preventScroll: true });
  };
}
export function Columns({ view, pick, onPick, hollow, small, line, height }: Marks & { line?: boolean; height: number }) {
  const [box, width] = useWidth(small ? 320 : 860);
  const arrows = useArrows(view, pick, onPick);
  const { rows, k, avg } = view;
  const { ticks, lo, hi } = scale(rows.map((r) => r.v));
  const left = small ? 0 : 12 + 7.6 * Math.max(...ticks.map((t) => axis(k, t).length));
  const right = small ? 0 : 8;
  const top = 26;
  const bottom = 24;
  const X = (width - left - right) / rows.length;
  const y = (v: number) => top + ((height - top - bottom) * (hi - v)) / (hi - lo);
  const bar = Math.min(small ? 24 : 34, X * 0.6);
  const band = Math.min(X - 2, 100);
  // Months keep three letters, or one where only that fits. Other labels are thinned instead.
  const months = rows.every((r) => /^[A-Z][a-z]+( \d{4})?$/.test(r.name)) && view.time;
  const label = (s: string) => (months ? (X < 27 && rows.length <= 12 ? s[0] : s.slice(0, 3) + s.replace(/^\S+/, "")) : s);
  const every = Math.ceil((Math.max(...rows.map((r) => label(r.name).length)) * 7 + 6) / X);
  const chosen = rows.find((r) => r.key === pick);
  const points = rows.map((r, i) => [left + X * (i + 0.5), y(r.v)]);
  return (
    <div className="plot" ref={box} onKeyDown={arrows}>
      <svg viewBox={`0 0 ${width} ${height}`} height={height} role="group" aria-label={name(k) + " by " + name(view.dim || "group")}>
        {ticks.map((t) =>
          small && t ? null : (
            <g key={t}>
              <path d={`M${left} ${y(t)}H${width - right}`} stroke={t ? "var(--hair)" : "var(--mute)"} strokeOpacity={t ? 1 : 0.6} />
              {!small && (
                <text x={left - 8} y={y(t) + 4} textAnchor="end">
                  {axis(k, t)}
                </text>
              )}
            </g>
          ),
        )}
        {line && (
          <path
            d={points.map(([x, v], i) => (i ? "L" : "M") + x.toFixed(1) + " " + v.toFixed(1)).join("")}
            fill="none"
            stroke="var(--flat)"
            strokeWidth="2"
            strokeLinejoin="round"
          />
        )}
        {rows.map((r, i) => {
          const [x, v] = points[i];
          const on = r === chosen;
          const color = tone(view, r.v);
          const tall = Math.abs(y(0) - v);
          const round = Math.min(4, tall, bar / 2);
          const down = r.v < 0 ? 1 : -1;
          return (
            <g
              key={r.key}
              className="mk"
              data-mark={r.key}
              {...(onPick
                ? {
                    tabIndex: on || (!chosen && !i) ? 0 : -1,
                    role: "button",
                    "aria-pressed": on,
                    onClick: () => onPick(r.key),
                    onKeyDown: (e: KeyboardEvent) => {
                      if (e.key !== "Enter" && e.key !== " ") return;
                      e.preventDefault();
                      onPick(r.key);
                    },
                  }
                : { role: "img" })}
              aria-label={r.name + ", " + fmt(k, r.v)}
            >
              {on && !small && (
                <rect x={x - band / 2} y={2} width={band} height={height - 4} rx={4} fill="var(--sunk)" />
              )}
              <rect
                className="hit"
                x={x - X / 2 + Math.min(1, X / 8)}
                y={2}
                width={Math.max(1, X - 2)}
                height={height - 4}
                rx={4}
                fill="transparent"
              />
              {line ? (
                (X >= 14 || on) && (
                  <circle
                    cx={x}
                    cy={v}
                    r={on ? 6 : 4.5}
                    fill={hollow ? "var(--bg)" : color}
                    stroke={hollow ? color : "var(--bg)"}
                    strokeWidth="2"
                  />
                )
              ) : (
                <path
                  d={`M${x - bar / 2} ${y(0)}v${down * (tall - round)}q0 ${down * round} ${round} ${down * round}h${bar - 2 * round}q${round} 0 ${round} ${-down * round}v${-down * (tall - round)}z`}
                  fill={hollow ? "var(--bg)" : color}
                  stroke={hollow ? color : undefined}
                  strokeWidth={hollow ? 2 : undefined}
                />
              )}
              {(on || (i % every === 0 && Math.abs(i - rows.indexOf(chosen!)) >= (chosen ? every : 0))) && (
                <text x={x} y={height - 6} textAnchor="middle" className={on ? "on" : undefined}>
                  {label(r.name)}
                </text>
              )}
            </g>
          );
        })}
        {avg !== undefined && rows.length > 1 && (
          <path
            d={`M${left} ${y(avg)}H${width - right}`}
            stroke="var(--ink)"
            strokeWidth="1.5"
            strokeDasharray="6 4"
            pointerEvents="none"
          />
        )}
        {(small ? rows.filter((r) => r.key === view.peak) : chosen ? [chosen] : []).map((r) => {
          const [x, v] = points[rows.indexOf(r)];
          const half = tag(k, r.v).length * 4;
          return (
            <text
              key={r.key}
              className="v"
              x={Math.min(width - right - half, Math.max(left + half, x))}
              y={Math.min(v, y(0)) - 8}
              textAnchor="middle"
              pointerEvents="none"
            >
              {tag(k, r.v)}
            </text>
          );
        })}
      </svg>
    </div>
  );
}
/** Ranked bars. The first ones open the list, and one press shows the rest. */
export function Bars({ view, pick, onPick, hollow, small }: Marks) {
  const [box, width] = useWidth(small ? 320 : 860);
  const [all, A] = useState(false);
  const arrows = useArrows(view, pick, onPick);
  const { k, avg } = view;
  const phone = width < 560;
  const limit = small ? 6 : phone ? 8 : 16;
  const cut = view.rows.length > limit + 2 && !all;
  const rows = cut ? view.rows.slice(0, limit) : view.rows;
  const lo = Math.min(0, ...view.rows.map((r) => r.v));
  const span = Math.max(0, ...view.rows.map((r) => r.v)) - lo || 1;
  const names = small ? 110 : phone ? 104 : 168;
  const room = Math.max(...rows.map((r) => tag(k, r.v).length)) * 8 + 12;
  // Sixteen airlines fit the same height as three airports.
  const pitch = Math.max(phone ? 28 : 25, Math.min(34, 420 / rows.length));
  const Tag = onPick ? "button" : "div";
  const chosen = rows.some((r) => r.key === pick);
  return (
    <div className="plot" ref={box} onKeyDown={arrows}>
      <div
        className="bars"
        role="group"
        aria-label={name(k) + " by " + name(view.dim || "group")}
        style={{ "--names": names + "px", "--room": room + "px", "--pitch": pitch + "px" } as any}
      >
        {rows.map((r, i) => (
          <Tag
            key={r.key}
            className="bar"
            data-mark={r.key}
            {...(onPick
              ? {
                  type: "button",
                  "aria-pressed": r.key === pick,
                  tabIndex: r.key === pick || (!chosen && !i) ? 0 : -1,
                  onClick: () => onPick(r.key),
                }
              : {})}
            aria-label={onPick ? r.name + ", " + fmt(k, r.v) : undefined}
          >
            <span>{r.name}</span>
            <span className="track">
              <i
                style={{
                  marginLeft: ((Math.min(0, r.v) - lo) / span) * 100 + "%",
                  width: (Math.abs(r.v) / span) * 100 + "%",
                  ...(hollow
                    ? { boxShadow: "inset 0 0 0 2px " + tone(view, r.v) }
                    : { background: tone(view, r.v) }),
                }}
              />
              <b>{tag(k, r.v)}</b>
            </span>
          </Tag>
        ))}
        {avg !== undefined && view.rows.length > 1 && (
          <div className="avg">
            <i style={{ left: (100 * (avg - lo)) / span + "%" }} />
            <em style={{ left: (100 * (avg - lo)) / span + "%" }}>Average {fmt(k, avg)}</em>
          </div>
        )}
      </div>
      {view.rows.length > limit + 2 &&
        (small ? (
          <p>{view.rows.length - limit} more in the full answer</p>
        ) : (
          <button type="button" className="link" onClick={() => A(!all)}>
            {all ? "Show the first " + limit : "Show all " + view.rows.length}
          </button>
        ))}
    </div>
  );
}
const lines = ["var(--c1)", "var(--c2)", "var(--c3)", "var(--c4)", "var(--c5)", "var(--c6)"];
/** One line per group over the same periods. */
export function Comparison({ r, metric, hollow, height = 286 }: { r: any; metric: string; hollow?: boolean; height?: number }) {
  const [box, full] = useWidth(860);
  const times = [...new Set<string>(r.rows.map((v: any) => String(v[r.period])))].sort((a, b) =>
    // Months can be the numbers 1 to 12.
    a.localeCompare(b, "en", { numeric: true }),
  );
  const groups = [...new Set<string>(r.rows.map((v: any) => String(v[r.split] ?? "Unknown")))].sort();
  const values = r.rows.map((v: any) => v[metric]).filter(Number.isFinite);
  if (!values.length) return null;
  const { ticks, lo, hi } = scale(values);
  const width = Math.max(full, times.length * 26 + 60);
  const left = 12 + 7.6 * Math.max(...ticks.map((t) => axis(metric, t).length));
  const x = (i: number) => left + 16 + (i * (width - left - 48)) / (times.length - 1 || 1);
  const y = (v: number) => 14 + ((height - 40) * (hi - v)) / (hi - lo);
  const label = (s: string) =>
    /^\d{4}-\d\d/.test(s) && r.period.includes("month") ? monthName(s.slice(0, 7) + "-01", true) + " " + s.slice(0, 4) : s;
  const every = Math.ceil((Math.max(...times.map((t) => label(t).length)) * 7 + 8) / (x(1) - x(0) || width));
  return (
    <div className="plot">
      <div className="key">
        {groups.map((g, i) => (
          <span key={g}>
            <i style={{ background: lines[i % 6] }} />
            {bucket(r.split, g)}
          </span>
        ))}
      </div>
      <div className="scroll" ref={box} tabIndex={0} role="group" aria-label={r.title}>
        <svg viewBox={`0 0 ${width} ${height}`} height={height} style={{ width }}>
          {ticks.map((t) => (
            <g key={t}>
              <path d={`M${left} ${y(t)}H${width}`} stroke="var(--hair)" />
              <text x={left - 8} y={y(t) + 4} textAnchor="end">
                {axis(metric, t)}
              </text>
            </g>
          ))}
          {times.map(
            (t, i) =>
              i % every === 0 && (
                <text textAnchor="middle" x={x(i)} y={height - 5} key={t}>
                  {label(t)}
                </text>
              ),
          )}
          {groups.map((g, j) => {
            const points = times.map(
              (t) => r.rows.find((v: any) => String(v[r.split] ?? "Unknown") === g && String(v[r.period]) === t)?.[metric],
            );
            return (
              <g key={g}>
                <path
                  d={points
                    .map((v, i) =>
                      Number.isFinite(v) ? (Number.isFinite(points[i - 1]) ? "L" : "M") + x(i) + " " + y(v) : "",
                    )
                    .join(" ")}
                  fill="none"
                  stroke={lines[j % 6]}
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                />
                {points.map(
                  (v, i) =>
                    Number.isFinite(v) && (
                      <circle
                        key={i}
                        cx={x(i)}
                        cy={y(v)}
                        r="4.5"
                        fill={hollow ? "var(--bg)" : lines[j % 6]}
                        stroke={hollow ? lines[j % 6] : "var(--bg)"}
                        strokeWidth="2"
                      >
                        <title>{bucket(r.split, g) + ", " + label(times[i]) + ": " + value(metric, v)}</title>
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
/** Rows as stored, for the model preview and the benchmark results. */
export function Grid({ rows }: { rows: any[] }) {
  if (!rows.length) return null;
  const cols = Object.keys(rows[0]);
  return (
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

const time = (iso: string) => Date.parse(iso);
/** What one press or one step of a drag can choose: a month of a year of days, a season, or a month. */
export function stops(wave: Wave): { from: string; to: string; name: string }[] {
  if (wave.unit !== "day") return wave.points.map((p) => ({ from: p.from, to: p.to, name: p.from.slice(0, 4) }));
  const out = [];
  const end = wave.points.at(-1)!.to;
  for (let s = wave.points[0].from.slice(0, 8) + "01"; s < end; s = nextMonth(s))
    out.push({ from: s, to: nextMonth(s), name: monthName(s, true) });
  return out;
}
/** Every day, month or season against the average. Dragging over it chooses dates. */
export function Sea({
  wave,
  chosen,
  where,
  onDates,
}: {
  wave: Wave;
  chosen: [string, string];
  where?: string;
  onDates?: (start: string, end: string) => void;
}) {
  const [box, width] = useWidth(1392);
  const { density } = useLook();
  const id = useId();
  const drag = useRef<{ a: number; moved: boolean } | null>(null);
  const [held, H] = useState<[string, string] | null>(null);
  const phone = width < 688;
  const height = Math.round((phone ? 78 : 118) * (density === "compact" ? 0.8 : 1));
  const top = 20;
  const bottom = 18;
  const { points, metric, avg, unit } = wave;
  const first = points[0].from;
  const last = points.at(-1)!.to;
  const [start, end] = held || [chosen[0] > first ? chosen[0] : first, chosen[1] < last ? chosen[1] : last];
  const X = (iso: string) => (width * (time(iso) - time(first))) / (time(last) - time(first));
  const mid = (p: { from: string; to: string }) => (X(p.from) + X(p.to)) / 2;
  const values = points.map((p) => p.v);
  const hi = Math.max(...values, avg);
  const lo = Math.min(...values, avg);
  const y = (v: number) => top + ((height - top - bottom) * (hi - v)) / (hi - lo || 1);
  const area =
    `M${mid(points[0])} ${y(avg)}` +
    points.map((p) => "L" + mid(p).toFixed(1) + " " + y(p.v).toFixed(1)).join("") +
    `L${mid(points.at(-1)!)} ${y(avg)}Z`;
  const inside = points.filter((p) => p.from >= start && p.to <= end);
  const peak = inside.length ? inside.reduce((a, b) => (b.v > a.v ? b : a)) : undefined;
  const whole = start <= first && end >= last;
  const when = (p: { from: string; to: string }) =>
    unit === "season"
      ? p.from.slice(0, 4)
      : unit === "month"
        ? monthName(p.from, true) + " " + p.from.slice(0, 4)
        : period(p.from, p.to).replace(/, \d{4}$/, "");
  const said = peak && when(peak) + ", " + (isRate(metric) ? (100 * peak.v).toFixed(0) + "%" : tag(metric, peak.v));
  const room = (said?.length || 0) * 6.8 + 7;
  const over = peak && Math.max(X(start) + room / 2, Math.min(X(end) - room / 2, mid(peak)));
  // The label of a short period stands beside its edge lines, never across them.
  const beside = !peak || whole || X(end) - X(start) > room + 60 ? 0 : X(start) > room ? X(start) - 7 : X(end) + 7;
  const away = beside && beside < X(start);
  const choices = stops(wave);
  const at = (e: { clientX: number; currentTarget: Element }) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * width;
    const i = choices.findIndex((s) => X(s.to) > x);
    return i < 0 ? choices.length - 1 : i;
  };
  const range = (a: number, b: number): [string, string] => [choices[Math.min(a, b)].from, choices[Math.max(a, b)].to];
  const labels =
    unit === "day"
      ? choices.map((s) => ({ x: (X(s.from) + X(s.to)) / 2, on: s.from < end && s.to > start, name: phone ? s.name[0] : s.name }))
      : [...new Set(points.map((p) => p.from.slice(0, 4)))]
          .filter((s) => unit === "month" || (Number(s) % (phone ? 20 : 10) === 0 && +s < +last.slice(0, 4)))
          .map((s) => ({ x: X(s + (unit === "month" ? "-07-01" : "-01-01")), on: s + "-01-01" < end && s + "-12-31" >= start, name: s }));
  const each = unit === "day" ? "each day of " + first.slice(0, 4) : unit === "season" ? "each season" : "each month";
  return (
    <div className="sea">
      <div className="cap">
        <span>
          <b>{cap(name(metric))}</b> {(where ? where + " " : "") + each}
          {onDates && !phone && (unit === "season" ? ". Drag to choose seasons." : ". Drag to choose months.")}
        </span>
        <span>
          {whole || phone ? "Average" : unit === "day" ? "Year’s average" : "Overall average"}{" "}
          {tag(metric, isRate(metric) ? avg : Math.round(avg))}
        </span>
      </div>
      <div
        className={"wave" + (onDates ? " drag" : "")}
        ref={box}
        {...(onDates && {
          onPointerDown: (e) => {
            if (e.button) return;
            drag.current = { a: at(e), moved: false };
            e.currentTarget.setPointerCapture(e.pointerId);
          },
          onPointerMove: (e) => {
            const d = drag.current;
            if (!d) return;
            const b = at(e);
            if (!d.moved && b === d.a) return;
            d.moved = true;
            H(range(d.a, b));
          },
          onPointerUp: (e) => {
            const d = drag.current;
            drag.current = null;
            H(null);
            if (!d) return;
            const next = range(d.a, d.moved ? at(e) : d.a);
            // Pressing the chosen month again returns to the whole period.
            if (!d.moved && next[0] === chosen[0] && next[1] === chosen[1]) return onDates(first, last);
            onDates(...next);
          },
          onPointerCancel: () => {
            drag.current = null;
            H(null);
          },
        })}
      >
        <svg
          viewBox={`0 0 ${width} ${height}`}
          height={height}
          role="img"
          aria-label={
            name(metric) + " " + each + " against the average." + (onDates ? " The Period list below chooses the same dates." : "")
          }
        >
          <defs>
            <clipPath id={id + "a"}>
              <rect width={width} height={y(avg)} />
            </clipPath>
            <clipPath id={id + "b"}>
              <rect y={y(avg)} width={width} height={height} />
            </clipPath>
          </defs>
          <path d={area} fill="var(--seaup)" clipPath={`url(#${id}a)`} />
          <path d={area} fill="var(--seadown)" clipPath={`url(#${id}b)`} />
          <path d={`M0 ${y(avg)}H${width}`} stroke="#fff" strokeOpacity=".7" />
          {!whole && (
            <>
              <path
                d={`M0 0H${X(start)}V${height - bottom}H0ZM${X(end)} 0H${width}V${height - bottom}H${X(end)}Z`}
                fill="var(--sea)"
                fillOpacity=".78"
              />
              <path
                d={`M${X(start)} 0V${height - bottom}M${X(end)} 0V${height - bottom}`}
                stroke="var(--glow)"
                strokeWidth="2"
              />
            </>
          )}
          {peak && (
            <text className="on" x={beside || over} y={beside ? Math.max(top, y(peak.v) + 4) : Math.max(14, y(peak.v) - 6)} textAnchor={beside ? (away ? "end" : "start") : "middle"}>
              {said}
            </text>
          )}
          {labels.map((l) => (
            <text
              key={l.name + l.x}
              x={unit === "day" ? l.x : Math.max(15, Math.min(width - 15, l.x))}
              y={height - 3}
              textAnchor="middle"
              className={l.on ? "on" : undefined}
            >
              {l.name}
            </text>
          ))}
        </svg>
      </div>
    </div>
  );
}