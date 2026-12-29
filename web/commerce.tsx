import { useEffect, useRef, useState } from "react";
import { BookOpen, CodeXml, History, Plus, Settings2 } from "lucide-react";
import { Answer } from "./answer";
import { Sea } from "./charts";
import { Dialog, Frame } from "./frame";
import { waveOf } from "./view";
import type { Scope } from "./view";

/** The months of one reviewed measure, from the daily totals in the cloud. It never reaches the AI. */
async function daily({ metric, filter }: Scope) {
  const query = new URLSearchParams({ metric, ...(filter ? { field: filter[0], value: filter[1] } : {}) });
  const r = await fetch("/months?" + query);
  const { points } = r.ok ? await r.json() : { points: null };
  return points ? { wave: waveOf(metric, "month", points) } : undefined;
}
function Definitions() {
  return (
    <>
      <p>Revenue is sales after discounts, before tax. Estimated gross profit subtracts the supplier’s cost for the quantity sold.</p>
      <p>
        Each delivery is one order line, dated when it arrived. Country refers to the customer unless you specify the
        supplier. The last complete year is 1997.
      </p>
      <p>The data holds 2,699,249 synthetic TPC-H order lines. Orders run from January 1992 to August 1998, and receipts to December 1998.</p>
    </>
  );
}
export function Commerce() {
  const [history, H] = useState<any[]>([]);
  const [a, A] = useState<any>();
  const [account, C] = useState<any>();
  const [panel, P] = useState("");
  const [busy, B] = useState(false);
  const [q, Q] = useState("");
  const [asked, S] = useState("");
  const [msg, M] = useState("");
  const [sales, W] = useState<any>();
  const clarification = useRef<any>(null);
  const refresh = () =>
    fetch("/account", { cache: "no-store" })
      .then((r) => r.json())
      .then(C)
      .catch(() => M("Your AI allowance could not load. Refresh the page to try again."));
  useEffect(() => {
    void refresh();
    daily({ metric: "revenue", start: "", end: "" }).then((x) => W(x?.wave), () => {});
  }, []);
  function show(next?: any) {
    clarification.current = null;
    A(next);
    P("");
    M("");
    Q("");
    S(next?.question || "");
    scrollTo({ top: 0 });
  }
  async function ask(text: string, again?: any) {
    text = text.trim();
    if (!text || busy) return;
    B(true);
    M("");
    S(text);
    P("");
    const previous = again ? again.previous : clarification.current || a?.plan;
    try {
      const response = await fetch("/plan", {
        method: "POST",
        headers: { "X-QueryTide": "studio", "Content-Type": "application/json" },
        body: JSON.stringify({ dataset: "commerce", question: text, previous, fresh: !!again }),
      });
      const { decision, results, revision, detail, cached } = await response.json();
      if (decision?.action === "clarify") {
        clarification.current = { question: text, clarification: decision.message };
        Q("");
      }
      if (!response.ok || !results?.length) throw Error(detail || decision?.message || "The query could not run.");
      const item = {
        id: crypto.randomUUID(),
        dataset: "commerce",
        question: text,
        results,
        revision,
        cached,
        previous,
        plan: { question: text, queries: decision.queries },
        assumptions: decision.assumptions,
      };
      show(item);
      H((h) => [item, ...h].slice(0, 15));
    } catch (e: any) {
      M(e.message);
    } finally {
      B(false);
      void refresh();
    }
  }
  const left = account?.quota?.remaining;
  const fresh = !a && !busy && !msg;
  return (
    <Frame
      db="commerce"
      datasets={["delivery", "flights", "racing", "commerce"]}
      view="answer"
      onView={() => show()}
      onDataset={(x) => (location.href = "?dataset=" + x)}
      menu={[
        { text: "What the numbers mean", icon: BookOpen, run: () => P("What the numbers mean") },
        ...(history.length ? [{ text: "History", icon: History, run: () => P("History") }] : []),
        ...(account?.admin
          ? [
              { text: "Developer", icon: CodeXml, href: "#studio" },
              { text: "GitLab settings", icon: Settings2, href: "#admin" },
            ]
          : []),
      ]}
      ask={{
        placeholder: clarification.current ? "Clarify the question" : a ? "Ask a follow-up" : "Ask about Global Commerce",
        examples: [],
        note: !account
          ? undefined
          : !account.live
            ? "The AI is unavailable."
            : account.admin
              ? "You can ask the AI without a limit."
              : (left ?? 10) + " of 10 AI questions left. The six hours start with the first one.",
        busy: busy || !account?.live,
        text: q,
        setText: Q,
        ask: (x) => ask(x),
        example: Q,
      }}
    >
      {fresh ? (
        <>
          {sales && <Sea wave={sales} chosen={["1992-01-01", "1999-01-01"]} />}
          <main className="page intro">
            <h1>Global Commerce</h1>
            <p className="lede">Explore sales, deliveries, suppliers and margins across 25 countries.</p>
            <h2>What the numbers mean</h2>
            <Definitions />
          </main>
        </>
      ) : (
        <Answer
          a={a}
          daily={daily}
          busy={busy}
          msg={msg}
          asked={asked}
          again={() => ask(a.question, a)}
          retry={() => {
            Q(asked);
            document.getElementById("question")?.focus();
          }}
          dismiss={() => M("")}
          actions={
            <button type="button" className="quiet" onClick={() => show()}>
              <Plus />
              New analysis
            </button>
          }
        />
      )}
      {panel && (
        <Dialog title={panel} onClose={() => P("")}>
          {panel === "History"
            ? history.map((x) => (
                <button type="button" className="option" key={x.id} disabled={busy} onClick={() => show(x)}>
                  {x.question}
                </button>
              ))
            : <Definitions />}
        </Dialog>
      )}
    </Frame>
  );
}
