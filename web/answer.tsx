import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { ChevronLeft, CircleCheck, Download, TriangleAlert } from "lucide-react";
import { Bars, Columns, Comparison, Sea } from "./charts";
import { FlagAnswer } from "./flag";
import { Dialog, Pick, Seg, useWidth } from "./frame";
import { useLook } from "./look";
import { nameOf } from "./model";
import type { Model } from "./model";
import {
  cap,
  changeText,
  correction,
  definitionsOf,
  differences,
  drills,
  filterDim,
  filterKey,
  filterValues,
  fmt,
  isRate,
  isTime,
  matching,
  mismatches,
  name,
  period,
  periods,
  place,
  reading,
  sentence,
  shift,
  speak,
  tag,
  titles,
  value,
} from "./view";
import type { Change, Scope, View, Wave } from "./view";

const list = (a: any[]) => new Intl.ListFormat("en").format(a.map(String));
/** One fact of the receipt: what it says, and why the query has it. */
type Fact = { label: string; text: string; note?: string };
function Facts({ rows }: { rows: Fact[] }) {
  return (
    <dl>
      {rows.map((x, i) => (
        <div key={i}>
          <dt>{x.label}</dt>
          <dd>
            {x.text}
            {x.note && <small>{x.note}</small>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
export function download(rows: any[], file: string) {
  const cols = Object.keys(rows[0]);
  const csv = [cols, ...rows.map((r) => cols.map((k) => r[k]))]
    .map((row) =>
      row
        .map(
          (v: any) =>
            '"' +
            // A spreadsheet would run text that starts like a formula.
            (typeof v === "string" && /^[=+@-]/.test(v) ? "'" : "") +
            String(v ?? "").replaceAll('"', '""') +
            '"',
        )
        .join(","),
    )
    .join("\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  link.download = file;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
/** The builder's groups with their counts and one total. */
function Groups({ view, definition, limited }: { view: View; definition: any; limited: boolean }) {
  const rate = view.avg !== undefined;
  const l = view.rows.reduce((s, r) => s + (r.l || 0), 0);
  const n = view.rows.reduce((s, r) => s + (r.n || 0), 0);
  const counts = view.rows[0]?.n !== undefined;
  return (
    <div className="scroll" tabIndex={0} role="group" aria-label="Table">
      <table>
        <thead>
          <tr>
            <th>{cap(name(view.dim || "group"))}</th>
            <th>{name(view.k)}</th>
            {counts && <th>{name(definition.numerator)}</th>}
            {counts && <th>{name(definition.denominator)}</th>}
          </tr>
        </thead>
        <tbody>
          {view.rows.map((r) => (
            <tr key={r.key}>
              <td>{r.name}</td>
              <td>{fmt(view.k, r.v)}</td>
              {counts && <td>{fmt("", r.l!)}</td>}
              {counts && <td>{fmt("", r.n!)}</td>}
            </tr>
          ))}
        </tbody>
        {(rate || !counts) && view.rows.length > 1 && (
          <tfoot>
            <tr>
              <td>{limited ? "Groups shown" : "All"}</td>
              <td>{fmt(view.k, rate ? view.avg! : view.rows.reduce((s, r) => s + r.v, 0))}</td>
              {counts && <td>{fmt("", l)}</td>}
              {counts && <td>{fmt("", n)}</td>}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
const PAGE = 15;
/** What a changed definition said when the answer was saved, and what it says now. */
export function Changes({ changed }: { changed: Change[] }) {
  return changed.map((x) => (
    <dl className="changes" key={x.metric}>
      {differences(x).map((d) => (
        <div key={d.label}>
          <dt>
            {d.label} of {name(x.metric).toLowerCase()}
          </dt>
          <dd>
            <span>
              <b>Before</b> {d.was}
            </span>
            <span>
              <b>Now</b> {d.now}
            </span>
          </dd>
        </div>
      ))}
    </dl>
  ));
}
/** The rows of a generated query, as it returned them. */
export function Rows({ r }: { r: any }) {
  const [page, P] = useState(0);
  if (!r.rows.length) return null;
  const cols = Object.keys(r.rows[0]);
  // The number above the table is the whole answer.
  if (r.rows.length === 1 && cols.length === 1) return null;
  const pages = Math.ceil(r.rows.length / PAGE);
  return (
    <>
      <div className="scroll" tabIndex={0} role="group" aria-label="Table">
        <table>
          <thead>
            <tr>
              {cols.map((k) => (
                <th key={k}>{cap(name(k))}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {r.rows.slice(page * PAGE, (page + 1) * PAGE).map((v: any, i: number) => (
              <tr key={i}>
                {cols.map((k) => (
                  <td key={k}>{value(k, v[k])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="pages">
          <span>
            Rows {page * PAGE + 1} to {Math.min(r.rows.length, (page + 1) * PAGE)} of{" "}
            {r.truncated ? "the first " : ""}
            {r.rows.length}
          </span>
          <button type="button" className="quiet" disabled={!page} onClick={() => P(page - 1)}>
            Previous
          </button>
          <button type="button" className="quiet" disabled={page + 1 === pages} onClick={() => P(page + 1)}>
            Next
          </button>
        </div>
      )}
    </>
  );
}
function Dates({ c, plan, run, close }: any) {
  const [error, E] = useState("");
  const last = shift(c.snapshot.stop_day, -1);
  const field = { type: "date", required: true, min: c.snapshot.first_day, max: last };
  return (
    <Dialog title="Exact dates" onClose={close}>
      <form
        className="fields"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const start = String(form.get("start"));
          const end = String(form.get("end"));
          if (start > end) return E("The first day must be on or before the last day.");
          close();
          run({ ...plan, start, end_exclusive: shift(end, 1) });
        }}
      >
        <p>{speak(c.catalog.dataset).date}</p>
        <label>
          First day
          <input name="start" {...field} defaultValue={plan.start} />
        </label>
        <label>
          Last day
          <input name="end" {...field} defaultValue={shift(plan.end_exclusive, -1)} />
        </label>
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="primary">
          Show these dates
        </button>
      </form>
    </Dialog>
  );
}
/** The question as a sentence whose words are the builder's own fields. */
function Scoped({ c, plan, totals, run }: { c: any; plan: any; totals?: Record<string, number>; run: (p: any) => void }) {
  const [exact, X] = useState(false);
  const say = speak(c.catalog.dataset);
  const f = filterKey(c);
  const now = plan.start + "/" + plan.end_exclusive;
  const known = periods(c).map(([a, b, t]) => [a + "/" + b, cap(t)] as [string, string]);
  const text = known.find(([v]) => v === now)?.[1];
  return (
    <>
      <Pick
        label="Measure"
        text={name(plan.metric)}
        value={plan.metric}
        options={Object.keys(c.catalog.metrics).map((k) => [
          k,
          name(k) + (totals && totals[k] !== undefined ? ": " + fmt(k, totals[k]) : ""),
        ])}
        onPick={(metric) => run({ ...plan, metric })}
      />{" "}
      by{" "}
      <Pick
        label="Group by"
        text={name(plan.group_by)}
        value={plan.group_by}
        options={c.catalog.dimensions.map((k: string) => [k, cap(name(k))])}
        onPick={(group_by) => run({ ...plan, group_by })}
      />{" "}
      {say.join}{" "}
      <Pick
        label={cap(name(filterDim(c)))}
        text={place(c, plan[f])}
        value={plan[f] || ""}
        options={[["", cap(say.all)], ...filterValues(c).map((v) => [v, place(c, v)] as [string, string])]}
        onPick={(v) => run({ ...plan, [f]: v || null })}
      />{" "}
      {say.when}{" "}
      <Pick
        label="Period"
        text={text ? (text === "All seasons" ? "all seasons" : text) : period(plan.start, plan.end_exclusive)}
        value={now}
        options={[
          ...(text ? [] : [[now, period(plan.start, plan.end_exclusive)] as [string, string]]),
          ...known,
          ["exact", "Exact dates…"],
        ]}
        onPick={(v) => {
          if (v === "exact") return X(true);
          const [start, end_exclusive] = v.split("/");
          run({ ...plan, start, end_exclusive });
        }}
      />
      {exact && <Dates c={c} plan={plan} run={run} close={() => X(false)} />}
    </>
  );
}
const kinds: Record<string, string> = { columns: "Columns", line: "Line", bars: "Bars", comparison: "Compare", table: "Table" };
/** The chart or table of one answer, with the line that reads the chosen mark. */
export function Figure({ view, table, hollow, tools, file, rows, next, avgLabel }: any) {
  const [kind, K] = useState<string>(view.kind);
  const [pick, P] = useState<string>(view.peak);
  const { density } = useLook();
  const [box, width] = useWidth(860);
  const phone = width < 560;
  const at = view.rows.find((r: any) => r.key === pick);
  const { avg, k } = view;
  const height = phone ? 214 : Math.round(286 * (density === "compact" ? 0.84 : 1));
  return (
    <div className="figure" ref={box}>
      <div className="tool">
        <div className="key">
          {avg !== undefined && view.rows.length > 1 && kind !== "table" && (
            <>
              <span>
                <i style={{ background: "var(--up)" }} />
                Above {kind === "bars" ? "average" : fmt(k, avg) + (phone ? "" : avgLabel || " average")}
              </span>
              <span>
                <i style={{ background: "var(--down)" }} />
                Below
              </span>
            </>
          )}
        </div>
        {tools}
        {view.kinds.length > 1 && (
          <Seg label="Chart type" value={kind} options={view.kinds.map((x: string) => [x, kinds[x]])} onPick={K} />
        )}
        {rows.length > 0 && (
          <button type="button" className="icon" aria-label="Export CSV" title="Export CSV" onClick={() => download(rows, file)}>
            <Download />
          </button>
        )}
      </div>
      {kind === "table" ? (
        table
      ) : kind === "comparison" ? (
        view.comparison
      ) : kind === "bars" ? (
        <Bars view={view} pick={pick} onPick={P} hollow={hollow} />
      ) : (
        <Columns view={view} pick={pick} onPick={P} hollow={hollow} line={kind === "line"} height={height} />
      )}
      {at && kind !== "table" && kind !== "comparison" && (
        <div className="read">
          <span>
            <b>{at.name}</b> {fmt(k, at.v)}
            {at.n !== undefined && k !== "change_pp" && ", " + fmt("", at.l) + " of " + fmt("", at.n)}
            {avg !== undefined &&
              view.rows.length > 1 &&
              ", " + Math.abs(100 * (at.v - avg)).toFixed(2) + " points " + (at.v >= avg ? "above" : "below") + " average"}
          </span>
          {next?.(at)}
        </div>
      )}
    </div>
  );
}
function Sql({ sql, parameters, rollup, details }: any) {
  const [open, O] = useState(false);
  return (
    <div className="sql">
      <div className="row">
        <button type="button" className="link" aria-expanded={open} onClick={() => O(!open)}>
          {open ? "Hide" : "Show"} SQL
        </button>
      </div>
      {open && (
        <>
          <pre tabIndex={0}>
            {sql}
            {parameters?.length > 0 && "\n\n" + JSON.stringify(parameters)}
          </pre>
          {rollup && <p>Read from daily totals.</p>}
          {details && (
            <button type="button" className="link" onClick={details}>
              All details
            </button>
          )}
        </>
      )}
    </div>
  );
}
/** What a board needs of an answer: the result and measure it shows, and the definitions behind them. */
export type Item = {
  a: any;
  view: View;
  title: string;
  warned: boolean;
  index: number;
  metric?: string;
  c?: any;
  match?: any;
  definitions?: Record<string, any>;
  /** Asks the same question again. */
  again?: () => void;
  r?: any;
};
type Props = {
  a?: any;
  /** The catalog, where one exists. With `run` it makes the question editable. */
  c?: any;
  run?: (plan: any, step?: boolean) => void;
  query?: (c: any, plan: any) => Promise<any>;
  daily?: (scope: Scope) => Promise<{ wave?: Wave; totals?: Record<string, number> } | undefined>;
  busy?: boolean;
  msg?: string;
  /** The headline of `msg`, when the model itself failed. */
  title?: string;
  asked?: string;
  /** The model at work. The local edition names none. */
  waiting?: Model;
  /** Sends the same question to DeepSeek. Given only while the page may offer it. */
  deeper?: () => void;
  again?: () => void;
  retry?: () => void;
  dismiss?: () => void;
  back?: () => void;
  details?: () => void;
  actions?: ReactNode;
  tray?: (item: Item) => ReactNode;
};
/** Counts the seconds. Nobody can measure how far the model has come. */
function Waited() {
  const [seconds, S] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const timer = setInterval(() => S(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  // Inside a status region every second would be read aloud.
  return <span aria-hidden="true">{seconds + (seconds === 1 ? " second" : " seconds")} so far.</span>;
}
export function Answer(props: Props) {
  const { a, busy, msg, title, asked, waiting, deeper, retry, dismiss } = props;
  const [index, I] = useState(() => 0);
  // A new answer opens on its first result that draws a chart.
  const [last, L] = useState<any>();
  if (a && a !== last) {
    L(a);
    // One from a board opens on the result that its tile shows.
    I(a.shown?.index ?? Math.max(0, (a.results || []).findIndex((r: any) => r.chart !== "table")));
  }
  if (busy || msg)
    return (
      <main className="message" role="status">
        <p className="asked">{asked}</p>
        <h1>
          {!busy
            ? title || "Let’s refine this question"
            : waiting
              ? nameOf(waiting) + " is thinking"
              : "Working through your question…"}
        </h1>
        <p>
          {!busy ? (
            msg
          ) : waiting ? (
            <>
              High thinking takes longer. <Waited />
            </>
          ) : (
            "Choosing the data, checking the query and preparing your answer."
          )}
        </p>
        {!busy && (
          <div className="row">
            {deeper && (
              <button type="button" className="primary" onClick={deeper}>
                Ask DeepSeek
              </button>
            )}
            {retry && asked && (
              <button type="button" className="quiet" onClick={retry}>
                Edit question
              </button>
            )}
            {dismiss && a && (
              <button type="button" className="quiet" onClick={dismiss}>
                Back to the last answer
              </button>
            )}
          </div>
        )}
      </main>
    );
  if (!a) return null;
  const at = a.results ? Math.min(index, a.results.length - 1) : 0;
  return <Shown key={(a.id || "") + at} {...props} a={a} index={at} pick={I} />;
}
/** The same answer in the terms of the page: its view, its dates, and the builder query behind it if there is one. */
function useShown({ a, c, run, query, daily, index }: any) {
  const r = a.results?.[index];
  const [metric, M] = useState(a.shown?.index === index ? (a.shown.metric ?? r?.metric) : r?.metric);
  const [match, S] = useState<any>();
  const [sea, W] = useState<any>();
  const warnings = mismatches(a);
  useEffect(() => {
    if (!r || !c || !run) return;
    let live = true;
    matching(c, r, query).then((x) => live && x && S(x));
    return () => void (live = false);
  }, []);
  const read = reading({ a, c, index, metric, match });
  const { exact, scope } = read;
  const plan = run && c ? (r ? exact?.plan : a.analysis ? undefined : a.plan) : undefined;
  const wanted = JSON.stringify(scope);
  useEffect(() => {
    if (!daily || !scope) return W(undefined);
    let live = true;
    daily(scope).then(
      (x: any) => live && W(x),
      () => live && W(undefined),
    );
    return () => void (live = false);
  }, [wanted]);
  return { ...read, plan, sea, metric, match, setMetric: M, warnings, definition: exact?.definition || a.definition };
}
function Shown(props: any) {
  const { a, c, index, pick, run, again, deeper, back, details, actions, tray } = props;
  const shown = useShown(props);
  const { r, view, plan, scope, sea, metric, match, built, where } = shown;
  const changed: Change[] = a.changed || [];
  // The server puts a changed definition among the warnings of a generated query. A builder query has no such list.
  const moved = changed.map((x) => changeText(x, !!r));
  const warnings: [string, string[]][] = r ? shown.warnings : moved.map((x) => [x, []]);
  // The notice covers the whole answer. The number and marks turn hollow only on a result it names.
  const flagged = r ? r.warning?.length > 0 : moved.length > 0;
  const differs = r?.warning?.some((x: string) => !moved.includes(x));
  const fix = plan && differs ? correction(c, plan, r.warning) : undefined;
  const facts: Fact[] = r
    ? (r.receipt || []).filter((x: any) => x.by === "code")
    : [
        { label: "Measure", text: a.definition.description },
        ...(c ? [{ label: "Date", text: speak(c.catalog.dataset).date }] : []),
        ...(plan || !c
          ? []
          : [
              { label: "Period", text: period(built.start, built.end_exclusive) },
              ...(built[filterKey(c)] ? [{ label: cap(name(filterDim(c))), text: place(c, built[filterKey(c)]) }] : []),
            ]),
      ];
  const chosen = (r?.receipt || [])
    .filter((x: any) => x.by === "ai")
    .map((x: any) => (a.review && /\bAI\b/.test(x.note) ? { ...x, note: "a formula written for this question" } : x));
  const notes = [
    ...(r ? [] : a.warnings || []).map((x: string) => x.replace(/\.?$/, ".")),
    ...(a.analysis?.limit ? [`Totals cover only the ${a.rows.length} groups shown.`] : []),
    ...(a.change_pp != null && !a.analysis ? [fmt("change_pp", a.change_pp) + " from the month before."] : []),
  ];
  const Comp = r?.chart === "comparison" ? <Comparison r={r} metric={metric} hollow={flagged} /> : undefined;
  const groups = !r || view.avg !== undefined;
  return (
    <>
      {sea?.wave && scope && (
        <Sea
          wave={sea.wave}
          chosen={[scope.start, scope.end]}
          where={where}
          onDates={plan && ((start, end_exclusive) => run({ ...plan, start, end_exclusive }))}
        />
      )}
      <main className="answer" data-hollow={flagged || undefined}>
        <div className="lead">
          <div className="scope">
            {back && (
              <button type="button" className="back" onClick={back}>
                <ChevronLeft />
                Back
              </button>
            )}
            {plan ? (
              <Scoped c={c} plan={plan} totals={sea?.totals} run={run} />
            ) : (
              <span className="asked">{a.question}</span>
            )}
            {!plan && run && c && (
              <button type="button" className="quiet" onClick={() => run(c.plans.find((p: any) => p?.plan).plan)}>
                Build a question
              </button>
            )}
            {actions}
          </div>
          {warnings.length > 0 && (
            <div className="warn" role="status">
              <TriangleAlert />
              <div>
                <b>Check this answer</b>
                {warnings.map(([text, results]: any) => (
                  <p key={text}>
                    {text}
                    {a.results?.length > 1 && " This is in " + list(results) + "."}
                  </p>
                ))}
                <Changes changed={changed} />
              </div>
              {fix && (
                <button type="button" onClick={() => run(fix.plan)}>
                  {fix.label}
                </button>
              )}
              {deeper && (
                <button type="button" onClick={deeper}>
                  Ask DeepSeek
                </button>
              )}
              {r && moved.length > 0 && again && (
                <button type="button" onClick={again}>
                  Ask again
                </button>
              )}
            </div>
          )}
          {a.results?.length > 1 && (
            <div className="results" role="group" aria-label="Results">
              {a.results.map((x: any, i: number) => (
                <button type="button" aria-pressed={i === index} key={i} onClick={() => pick(i)}>
                  {x.warning?.length > 0 && <TriangleAlert aria-label="Check this result" />}
                  {x.title}
                </button>
              ))}
            </div>
          )}
          <div className="says" aria-live="polite">
            {shown.num && <div className="num">{shown.num}</div>}
            <div>
              <h1>{shown.head}</h1>
              {shown.body && <p>{shown.body}</p>}
            </div>
          </div>
          <Figure
            key={metric + (view.avg !== undefined)}
            view={{ ...view, comparison: Comp }}
            hollow={flagged}
            rows={r ? r.rows : a.rows}
            file={"querytide-" + a.dataset + ".csv"}
            avgLabel={isTime(view.dim) ? " average" : undefined}
            tools={
              r?.measures.length > 1 && (
                <select aria-label="Chart measure" value={metric} onChange={(e) => shown.setMetric(e.target.value)}>
                  {r.measures.map((m: string) => (
                    <option value={m} key={m}>
                      {cap(name(m))}
                    </option>
                  ))}
                </select>
              )
            }
            table={
              groups ? (
                <Groups view={view} definition={shown.definition} limited={!!a.analysis?.limit} />
              ) : (
                <Rows r={r} />
              )
            }
            next={
              plan && !flagged
                ? (at: any) => {
                    const steps = drills(c, plan, at.key);
                    return (
                      steps.length > 0 && (
                        <div className="next">
                          Open {at.name.replace(/ \(.*/, "")} by
                          {steps.map((s) => (
                            <button type="button" className="quiet" key={s.by} onClick={() => run(s.plan, true)}>
                              {name(s.by)}
                            </button>
                          ))}
                        </div>
                      )
                    );
                  }
                : undefined
            }
          />
        </div>
        <aside className="rail">
          <div className="receipt">
            {(facts.length > 0 || flagged) && (
              <h2>
                {flagged ? <TriangleAlert /> : <CircleCheck />}
                {differs ? "Differs from your question" : flagged ? "Definition changed" : "Checked by code"}
              </h2>
            )}
            {flagged && facts.length > 0 && <h3>Checked by code</h3>}
            <Facts rows={facts} />
            {a.answered_by && (
              <Facts
                rows={[{ label: "Answered by", text: a.answered_by.name + (a.answered_by.served ? " (" + a.answered_by.served + ")" : "") + ", " + a.answered_by.level + " thinking" }]}
              />
            )}
            {a.answered_by?.backup && (
              <p>DeepSeek could not answer, so a free model did through OpenRouter. Its host may keep the question and train on it.</p>
            )}
            {(chosen.length > 0 || a.assumptions) && (
              <>
                <h3>Chosen by the {a.review ? "reviewer" : "AI"}</h3>
                <Facts rows={chosen} />
                {a.assumptions && (
                  <p>
                    <b>The AI’s note:</b> {a.assumptions}
                  </p>
                )}
              </>
            )}
            {notes.map((x) => (
              <p key={x}>{x}</p>
            ))}
            {a.cached && (
              <p>
                Saved answer from{" "}
                {new Date(a.cached).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}. No AI question was
                used.{" "}
                <button type="button" className="link" onClick={again}>
                  {/* A saved answer can come from the other model, so the button names the one it will ask. */}
                  {a.answered_by ? "Ask " + a.answered_by.name + " again" : "Ask again"}
                </button>
              </p>
            )}
            {a.review && (
              <p>
                Reviewed on {new Date(a.review.on + "T12:00").toLocaleDateString([], { dateStyle: "medium" })}. No AI
                question was used.{" "}
                <button type="button" className="link" onClick={again}>
                  Ask again
                </button>
              </p>
            )}
            <Sql sql={r ? r.sql : a.sql} parameters={r ? r.parameters : a.parameters} rollup={r?.rollup} details={details} />
          </div>
          {(a.answered_by || a.review) && <FlagAnswer key={a.id} a={a} />}
          {tray?.({
            a,
            view,
            title: plan ? sentence(c, plan) : r?.title || a.question,
            warned: flagged,
            index,
            metric,
            c,
            match,
            r,
            again,
            ...(!r && c && { definitions: definitionsOf(c, a.plan.metric) }),
          })}
        </aside>
      </main>
    </>
  );
}
