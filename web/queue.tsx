import { useEffect, useState } from "react";
import { ChevronLeft, CodeXml, Settings2 } from "lucide-react";
import { Rows } from "./answer";
import { Frame } from "./frame";
import { differences, reasons, wording } from "./reviewed.mjs";
import { cap, name, titles, value } from "./view";

const cloud = (window as any).querytide;
async function api(action: string, body: any = {}) {
  const r = await fetch("/admin/flags", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-QueryTide": "studio" },
    body: JSON.stringify({ action, ...body }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(Error(d.detail || "The queue could not be reached. Try again."), { status: r.status });
  return d;
}
const day = (at: number | string) => new Date(at).toLocaleDateString([], { dateStyle: "medium" });
const today = () => {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
};
/** The rows of one result. A single value needs no table. */
function Result({ title, r }: { title: string; r?: any }) {
  const single = r?.rows.length === 1 && Object.keys(r.rows[0]).length === 1 && Object.entries(r.rows[0])[0];
  return (
    <div>
      <h3>{title}</h3>
      {!r ? (
        <p>No result to show.</p>
      ) : !r.rows.length ? (
        <p>No rows.</p>
      ) : single ? (
        <p>
          {cap(name(single[0]))}: <b>{value(single[0], single[1])}</b>
        </p>
      ) : (
        <Rows r={{ ...r, truncated: r.truncated || r.cut }} />
      )}
    </div>
  );
}
/** `original` is the SQL as it was shown, `wrong` the flagged SQL that the test must catch, and `sql` what the owner edits. */
type Query = { title: string; sql: string; original: string; chart?: string; wrong?: string; before?: any; receipt?: any[]; warning?: string[] };
type Work = {
  id?: string;
  earlier?: string;
  dataset: string;
  question: string;
  /** The question as the visitor typed it. It may be another wording of a reviewed question. */
  asked?: string;
  previous?: any;
  variants: string[];
  reasons?: { reason: string; note: string; at: number }[];
  review?: { on: string };
  queries: Query[];
};
/** The corrected queries of one answer, their comparison with the flagged ones, and the change for GitLab. */
function Correction({ start, done, back }: { start: Work; done: (notice: any) => void; back: () => void }) {
  const [question, Q] = useState(start.question);
  const [variants, V] = useState(start.variants.join("\n"));
  const [queries, L] = useState(start.queries);
  const [found, F] = useState<any[]>();
  const [busy, B] = useState("");
  const [error, E] = useState("");
  const { dataset } = start;
  const edit = (i: number, x: Partial<Query>) => {
    F(undefined);
    L(queries.map((q, j) => (j === i ? { ...q, ...x } : q)));
  };
  async function work(label: string, f: () => Promise<void>) {
    B(label);
    E("");
    try {
      await f();
    } catch (e: any) {
      E(e.message);
    } finally {
      B("");
    }
  }
  const compare = () =>
    work("Comparing", async () => {
      F(undefined);
      const wrong = queries.map((q) => q.wrong);
      const checked = await api("check", {
        dataset,
        question,
        queries: queries.map(({ title, sql, chart }) => ({ title, sql, chart })),
        wrong: wrong.filter(Boolean),
      });
      F(await cloud.compare(dataset, { ...checked, wrong }));
    });
  const send = () =>
    work("Sending", async () => {
      const sent = await api("send", {
        id: start.id,
        earlier: start.earlier,
        dataset,
        question,
        variants: variants.split("\n").map((x) => x.trim()).filter(Boolean),
        on: today(),
        queries: queries.map(({ title, sql, chart, wrong }, i) => {
          const { after, caught, test } = found![i];
          return {
            title,
            sql,
            chart,
            ...test,
            ...(!after.truncated && after.rows.length <= 20 && { full: after.rows.map(Object.values) }),
            ...(caught && { wrong }),
          };
        }),
      });
      done(sent);
    });
  const ready = found?.every((x) => x.test);
  return (
    <>
      <button type="button" className="back" onClick={back} disabled={!!busy}>
        <ChevronLeft />
        Flagged answers
      </button>
      <h1>{start.question}</h1>
      <p>
        {titles[dataset]}
        {start.asked && wording(start.asked) !== wording(start.question) && ". Asked as “" + start.asked + "”"}
        {start.review && ". This was the reviewed answer of " + day(start.review.on + "T12:00")}
        {start.earlier && ". A metric definition behind this reviewed answer has changed, so visitors do not get it now"}.
      </p>
      {!!start.reasons?.length && (
        <ul>
          {start.reasons.map((x, i) => (
            <li key={i}>
              {(reasons as any)[x.reason]}
              {x.note && ": “" + x.note + "”"} <small>{day(x.at)}</small>
            </li>
          ))}
        </ul>
      )}
      {start.previous && (
        <p>
          It was asked after another answer{start.previous.question && ", “" + start.previous.question + "”"}. The reviewed answer is
          found by the words of the question only, so write it so that it stands alone.
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void (ready ? send() : compare());
        }}
      >
        <fieldset disabled={!!busy}>
          <label>
            Question
            <input
              required
              maxLength={800}
              value={question}
              onChange={(e) => {
                F(undefined);
                Q(e.target.value);
              }}
            />
          </label>
          <label>
            Other wordings with the same answer, one on each line
            <textarea rows={3} value={variants} onChange={(e) => V(e.target.value)} />
          </label>
          {queries.map((q, i) => (
            <section key={i}>
              <h2>{queries.length > 1 ? "Query " + (i + 1) : "Query"}</h2>
              {!!q.warning?.length && <p className="warn">{q.warning.join(" ")}</p>}
              <div className="sides">
                <div>
                  <h3>{start.earlier ? "Reviewed SQL" : "Flagged SQL"}</h3>
                  <pre tabIndex={0}>{q.original}</pre>
                  {!!q.receipt?.length && (
                    <details>
                      <summary>How it was scoped</summary>
                      <dl>
                        {q.receipt.map((x: any, j) => (
                          <div key={j}>
                            <dt>{x.label}</dt>
                            <dd>{x.text}</dd>
                          </div>
                        ))}
                      </dl>
                    </details>
                  )}
                </div>
                <div>
                  <label>
                    Corrected SQL
                    <textarea
                      className="code"
                      required
                      spellCheck={false}
                      maxLength={6000}
                      rows={10}
                      value={q.sql}
                      onChange={(e) => edit(i, { sql: e.target.value })}
                    />
                  </label>
                  <label>
                    Title
                    <input required maxLength={120} value={q.title} onChange={(e) => edit(i, { title: e.target.value })} />
                  </label>
                  {queries.length > 1 && (
                    <button
                      type="button"
                      className="quiet"
                      onClick={() => {
                        F(undefined);
                        L(queries.filter((_, j) => j !== i));
                      }}
                    >
                      Remove this query
                    </button>
                  )}
                </div>
              </div>
              {found?.[i] ? (
                <Compared x={found[i]} before={found[i].before || q.before} flagged={!!q.wrong} />
              ) : (
                q.before && <Result title="Flagged result" r={q.before} />
              )}
            </section>
          ))}
          {ready && (
            <p>
              Sending opens a merge request. The question, the queries and the sample rows become public in GitLab. Visitors get
              this answer after you merge and release it.
            </p>
          )}
          {error && (
            <p className="warn" role="alert">
              {error}
            </p>
          )}
          <div className="row">
            <button type="submit" className="primary">
              {busy ? busy + "…" : ready ? "Send to GitLab" : "Compare results"}
            </button>
            {start.id && (
              <button
                type="button"
                className="quiet"
                onClick={() =>
                  confirm("Dismiss this flag? It is deleted, and the answer stays as it is.") &&
                  work("Dismissing", async () => {
                    await api("dismiss", { id: start.id });
                    done({ dismissed: true });
                  })
                }
              >
                Dismiss
              </button>
            )}
          </div>
        </fieldset>
      </form>
    </>
  );
}
function Compared({ x, before, flagged }: { x: any; before?: any; flagged: boolean }) {
  const changed = before && !before.cut ? differences(before.rows, x.after.rows) : undefined;
  return (
    <>
      <div className="sides">
        {flagged && <Result title="Flagged result" r={before} />}
        <Result title="Corrected result" r={x.after} />
      </div>
      <p role="status">
        {changed !== undefined && (changed ? changed + (changed === 1 ? " row differs. " : " rows differ. ") : "The two results are the same. ")}
        {!x.test
          ? "No small test could be made for this query, so it cannot be sent. Try a simpler query."
          : x.caught
            ? "The test in this change fails with the flagged query and passes with yours."
            : x.same
              ? "You kept the query as it was, so the test checks only that it keeps its result."
              : flagged
                ? "No small sample tells the two queries apart, so the test checks only the new one."
                : "The test checks that this query keeps its result."}
      </p>
    </>
  );
}
export function Queue({ db }: { db: string }) {
  const [list, L] = useState<any>();
  const [open, O] = useState<Work>();
  const [error, E] = useState<any>();
  const [notice, N] = useState<any>();
  const load = () => api("list").then(L, E);
  useEffect(() => void load(), []);
  const show = (work?: Work) => {
    O(work);
    E(undefined);
    N(undefined);
    scrollTo({ top: 0 });
  };
  const openFlag = ({ id, sent }: any) =>
    api("open", { id }).then((x) => {
      // A correction that was sent before opens as it was sent.
      const last = sent?.sql.length === x.queries.length ? sent : undefined;
      show({
        ...x,
        question: last?.question || x.question,
        variants: last?.variants || x.variants,
        queries: x.queries.map((q: any, i: number) => ({ ...q, sql: last?.sql[i] || q.sql, original: q.sql, wrong: q.sql, before: x.results?.[i] })),
      });
    }, E);
  const waiting = list?.items.filter((x: any) => x.state === "open") || [];
  const sent = list?.items.filter((x: any) => x.state === "sent") || [];
  const row = (x: any, text: string, press: () => void) => (
    <button type="button" className="option" key={(x.id || "") + x.dataset + x.question} onClick={press}>
      <span>
        {x.question}
        <small>{text}</small>
      </span>
    </button>
  );
  return (
    <Frame
      db={db}
      datasets={["delivery", "flights", "racing", "commerce"]}
      view="page"
      onView={() => (location.hash = "dashboard")}
      onDataset={(x) => (location.href = "?dataset=" + x)}
      menu={[
        { text: "Developer", icon: CodeXml, href: "#studio" },
        { text: "GitLab settings", icon: Settings2, href: "#admin" },
      ]}
    >
      <main className="page queue">
        {open ? (
          <Correction
            key={(open.id || "") + open.question}
            start={open}
            back={() => show()}
            done={(x) => {
              show();
              N(x);
              void load();
            }}
          />
        ) : (
          <>
            <h1>Flagged answers</h1>
            {notice && (
              <p role="status">
                {notice.dismissed ? (
                  "The flag is dismissed."
                ) : (
                  <>
                    Sent to GitLab.{" "}
                    {notice.url ? (
                      <a href={notice.url} target="_blank" rel="noreferrer">
                        Open merge request !{notice.merge}
                      </a>
                    ) : (
                      notice.warning
                    )}
                  </>
                )}
              </p>
            )}
            {error &&
              (error.status === 403 ? (
                <p>
                  Only the site owner sees this page. <a href="/signin-with-chatgpt?returnTo=%2F%23review">Administrator sign-in</a>
                </p>
              ) : (
                <p className="warn" role="alert">
                  {error.message}
                </p>
              ))}
            {!list && !error && <p>Loading…</p>}
            {list && (
              <>
                {waiting.map((x: any) =>
                  row(
                    x,
                    `${titles[x.dataset]}. ${(reasons as any)[x.reason]}. ${x.count === 1 ? "Flagged once" : "Flagged " + x.count + " times"}, last on ${day(x.last)}`,
                    () => void openFlag(x),
                  ),
                )}
                {!waiting.length && <p>No flagged answers are waiting.</p>}
                {list.again.length > 0 && (
                  <>
                    <h2>Check again</h2>
                    <p>A metric definition behind these reviewed answers has changed. Visitors get them again after you check them.</p>
                    {list.again.map((x: any) =>
                      row(x, titles[x.dataset] + ". Reviewed on " + day(x.on + "T12:00"), () => show({ ...x, earlier: x.question, queries: x.queries.map((q: any) => ({ ...q, original: q.sql })) })),
                    )}
                  </>
                )}
                {sent.length > 0 && (
                  <>
                    <h2>Sent to GitLab</h2>
                    <p>These leave the list once the site gives the corrected answer. Open one to send it again.</p>
                    {sent.map((x: any) => (
                      <div className="sent" key={x.id}>
                        {row(x, titles[x.dataset], () => void openFlag(x))}
                        {x.url && (
                          <a href={x.url} target="_blank" rel="noreferrer">
                            Merge request !{x.merge}
                          </a>
                        )}
                      </div>
                    ))}
                  </>
                )}
              </>
            )}
          </>
        )}
      </main>
    </Frame>
  );
}
