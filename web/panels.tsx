import { useEffect, useState } from "react";
import { Check, ChevronRight, RefreshCw } from "lucide-react";
import { Figure } from "./answer";
import { Grid } from "./charts";
import { Seg } from "./frame";
import { cap, catalogView, fmt, name, titles } from "./view";

/** Everything an answer carries, for someone who checks it. */
export function Details({ a }: { a: any }) {
  return (
    <>
      {["sql", "parameters", "plan", "analysis", "definition", "data_version", "model", "usage", "context_hash"].map(
        (k) =>
          a[k] != null && (
            <div key={k}>
              <h3>{k === "sql" ? "SQL" : cap(name(k))}</h3>
              <pre tabIndex={0}>{k === "sql" ? a[k] : JSON.stringify(a[k], null, 2)}</pre>
            </div>
          ),
      )}
    </>
  );
}
export function Catalog({ c }: { c: any }) {
  return (
    <>
      {Object.entries<any>(c.catalog.metrics).map(([id, m]) => (
        <div key={id}>
          <h3>{name(id)}</h3>
          <p>{m.description}</p>
          <code>{m.numerator ? m.numerator + " / " + m.denominator : id}</code>
        </div>
      ))}
      {c.comparison_skill && (
        <>
          <h3>Workflow</h3>
          <p>{c.comparison_skill.instructions}</p>
        </>
      )}
    </>
  );
}
/** Reads single records with one filter. It runs in the browser and uses no AI question. */
export function Records({ db, run }: { db: string; run: (queries: any[]) => void }) {
  const [schema, S] = useState<any>();
  const [error, E] = useState("");
  const [field, F] = useState("");
  useEffect(() => {
    fetch("/" + db + ".schema.json")
      .then((r) => r.json())
      .then(S)
      .catch(() => E("The record fields could not load. Close this and try again."));
  }, []);
  if (error) return <p role="alert">{error}</p>;
  if (!schema) return <p>Loading the record fields…</p>;
  const columns = schema.columns.map((k: string) => (
    <option key={k} value={k}>
      {cap(k.replaceAll("_", " "))}
    </option>
  ));
  return (
    <form
      className="fields"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        run([
          {
            title: titles[db] + " records",
            fields: schema.columns,
            where: field ? [{ field, op: form.get("operator"), value: form.get("value") }] : [],
            limit: Number(form.get("limit")),
            order_by: form.get("order"),
            direction: form.get("direction"),
          },
        ]);
      }}
    >
      <label>
        Filter by
        <select value={field} onChange={(e) => F(e.target.value)}>
          <option value="">All records</option>
          {columns}
        </select>
      </label>
      {field && (
        <>
          <label>
            Condition
            <select name="operator">
              {[
                ["=", "Is"],
                ["contains", "Contains"],
                ["!=", "Is not"],
                [">", "More than"],
                [">=", "At least"],
                ["<", "Less than"],
                ["<=", "At most"],
              ].map(([op, text]) => (
                <option key={op} value={op}>
                  {text}
                </option>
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
              placeholder={field === "day" ? "YYYY-MM-DD" : undefined}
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
        <select name="order">{columns}</select>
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
        <input type="number" required min={1} max={1000} defaultValue={100} name="limit" />
      </label>
      <button type="submit" className="primary">
        Show records
      </button>
    </form>
  );
}
export function Benchmarks({ report, open }: { report: any[]; open: (r: any) => void }) {
  const [db, D] = useState("all");
  const [level, L] = useState("All");
  const shown = report.filter((r) => (db === "all" || r.dataset === db) && (level === "All" || r.difficulty === level));
  const count = (k: string) => report.filter((r) => r[k]).length;
  return (
    <main className="page">
      <h1>Model benchmarks</h1>
      <p>
        One recorded live run of DeepSeek V4.1 Flash through Tok, with five medium and five hard questions per database.
        Plans and values were checked against independent calculations. Two flight requests needed a retry. Open any
        question to see its chart and reference values.
      </p>
      <dl className="scores">
        {[
          ["First pass", count("first_pass")],
          ["After retries", count("correct")],
          ["Chart type matched", count("chart_ok")],
        ].map(([text, n]) => (
          <div key={text}>
            <dt>{text}</dt>
            <dd>
              {n} <small>of {report.length}</small>
            </dd>
          </div>
        ))}
      </dl>
      <div className="tool">
        <select aria-label="Database filter" value={db} onChange={(e) => D(e.target.value)}>
          <option value="all">All databases</option>
          {[...new Set(report.map((r) => r.dataset))].map((n) => (
            <option key={n} value={n}>
              {titles[n]}
            </option>
          ))}
        </select>
        <Seg label="Difficulty" value={level} options={["All", "Medium", "Hard"].map((x) => [x, x])} onPick={L} />
      </div>
      {shown.map((r) => (
        <button type="button" key={r.key} className="case" onClick={() => open(r)}>
          <small>{titles[r.dataset]}</small>
          <small>{r.difficulty}</small>
          <span>{r.question}</span>
          <b className={r.first_pass ? "pass" : "retry"}>
            {r.first_pass ? <Check /> : <RefreshCw />}
            {r.first_pass ? "Passed" : r.correct ? "Retried" : "Review"}
          </b>
          <ChevronRight />
        </button>
      ))}
    </main>
  );
}
export function Benchmark({ r }: { r: any }) {
  const a = r.answer;
  const view = a.rows?.length ? catalogView(a) : undefined;
  return (
    <>
      <p>
        <b>{r.question}</b>
      </p>
      <p>
        {titles[r.dataset]}, {String(r.difficulty).toLowerCase()} question.{" "}
        {r.correct ? "The values match the reference" : "The values need a review"}
        {r.first_pass ? " on the first pass." : " after a retry."}
      </p>
      {r.first_error && <p>First attempt: {r.first_error}</p>}
      {view && (
        <>
          <Figure view={view} rows={a.rows} file={"querytide-" + r.dataset + ".csv"} table={<Grid rows={a.rows} />} />
          <h3>Reference comparison</h3>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Group</th>
                  <th>Expected</th>
                  <th>Returned</th>
                </tr>
              </thead>
              <tbody>
                {r.expected.map(([b, v]: any, i: number) => (
                  <tr key={b}>
                    <td>{b}</td>
                    <td>{fmt(view.k, v)}</td>
                    <td>{r.actual[i] ? fmt(view.k, r.actual[i][1]) : "Missing"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <Details a={a} />
    </>
  );
}
