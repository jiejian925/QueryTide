import { useEffect, useRef, useState } from "react";
import { BookOpen, CodeXml, Flag, History, Plus, Settings2 } from "lucide-react";
import { Answer } from "./answer";
import { AddToBoard, Board, BoardNotice, BoardTray } from "./board";
import { fromBoard, remember, startsOnBoard, useBack, useBoards } from "./boards";
import { Sea } from "./charts";
import { followUp, Past, Thread } from "./chat";
import { useChats } from "./chats";
import { Dialog, Frame } from "./frame";
import { failure, flaggedText, offersDeepSeek, setModel, useModel } from "./model";
import type { Model } from "./model";
import { requestPlan } from "./plan";
import { useSteps } from "./steps";
import { waveOf } from "./view";
import type { Scope } from "./view";

const cloud = (window as any).querytide;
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
  const chats = useChats("commerce", true);
  const { a } = chats;
  const [account, C] = useState<any>();
  const [panel, P] = useState("");
  const [busy, B] = useState(false);
  const [q, Q] = useState("");
  const [asked, S] = useState("");
  const [msg, M] = useState("");
  const [failed, F] = useState<any>();
  const [waiting, N] = useState<Model>();
  const { steps, clear, add } = useSteps();
  const model = useModel();
  const [sales, W] = useState<any>();
  const [onBoard, T] = useState(startsOnBoard);
  const board = useBoards({ on: true, showing: onBoard, run: cloud.run });
  const owner = !!account?.admin;
  const shared = board.board?.id;
  useEffect(() => {
    if (onBoard || startsOnBoard()) remember("commerce", onBoard, shared);
  }, [onBoard, shared]);
  useBack(board, T);
  const clarification = useRef<any>(null);
  const refresh = () =>
    fetch("/account", { cache: "no-store" })
      .then((r) => r.json())
      .then(C)
      .catch(() => M("Your AI allowance could not load. Refresh the page to try again."));
  useEffect(() => {
    void refresh();
    daily({ metric: "revenue", start: "", end: "" }).then((x) => W(x?.wave), () => {});
    fromBoard(cloud.run).then((x) => x && bring(x), (e) => M(e.message));
  }, []);
  /** Bring the answer to the front, once `change` has said which one it is. */
  function show(change: () => void) {
    clarification.current = null;
    change();
    P("");
    M("");
    Q("");
    T(false);
  }
  const bring = (d: any) => show(() => chats.bring(d));
  const leave = () => show(chats.leave);
  /** `again` is an earlier question to ask once more, after the same turn as before. `to` is for this question only. */
  async function ask(text: string, again?: { previous: any }, to: Model = model, fresh = false) {
    text = text.trim();
    if (!text || busy) return;
    B(true);
    N(to);
    clear();
    M("");
    F(undefined);
    S(text);
    P("");
    T(false);
    const previous = again ? again.previous : clarification.current || a?.plan;
    const into = chats.open;
    try {
      const { ok, body } = await requestPlan({ dataset: "commerce", question: text, previous, fresh, model: to }, add);
      const { decision, results, revision, detail, cached, answered_by, review } = body;
      if (decision?.action === "clarify") {
        clarification.current = { question: text, clarification: decision.message };
        Q("");
      }
      if (!ok) {
        const { title, text: words } = failure(body);
        F({ title, question: text, previous, from: body.model });
        throw Error(words);
      }
      if (!results?.length) throw Error(detail || [decision?.message, decision?.note].filter(Boolean).join(" ") || "The query could not run.");
      const item = {
        id: crypto.randomUUID(),
        dataset: "commerce",
        question: text,
        results,
        revision,
        cached,
        answered_by,
        review,
        previous,
        plan: { question: text, queries: decision.queries, ...(review && { review }) },
        assumptions: decision.assumptions,
      };
      show(() => chats.add(into, item, { again: !!again }));
    } catch (e: any) {
      M(e.message);
    } finally {
      B(false);
      void refresh();
    }
  }
  const left = account?.quota?.remaining;
  const fresh = !a && !busy && !msg;
  const troubled = msg
    ? failed
    : a?.answered_by && { question: a.question, previous: a.previous, from: a.answered_by.model };
  return (
    <Frame
      db="commerce"
      datasets={["delivery", "flights", "racing", "commerce"]}
      view={onBoard ? "board" : "answer"}
      board={owner || onBoard || board.list?.length ? board.board?.tiles.length || 0 : undefined}
      onView={(v) => {
        // Coming back from the board returns to the answer that was open.
        if (v === "answer" && !onBoard) return leave();
        T(v === "board");
        scrollTo({ top: 0 });
      }}
      onDataset={(x) => (location.href = "?dataset=" + x)}
      menu={[
        { text: "What the numbers mean", icon: BookOpen, run: () => P("What the numbers mean") },
        { text: "History", icon: History, run: () => P("History") },
        ...(account?.admin
          ? [
              { text: flaggedText(account.flags), icon: Flag, href: "#review" },
              { text: "Developer", icon: CodeXml, href: "#studio" },
              { text: "GitLab settings", icon: Settings2, href: "#admin" },
            ]
          : []),
      ]}
      ask={{
        placeholder: clarification.current ? "Clarify the question" : followUp(chats.open) || "Ask about Global Commerce",
        examples: [],
        note: !account
          ? undefined
          : !account.live
            ? "The AI is unavailable. Questions with a reviewed answer still work."
            : account.admin
              ? "You can ask the AI without a limit."
              : (left ?? 10) + " of 10 AI questions left. The six hours start with the first one.",
        busy: busy || !account,
        text: q,
        setText: Q,
        ask: (x) => ask(x),
        example: Q,
        model: { value: model, set: setModel, states: account?.models },
      }}
    >
      {onBoard ? (
        <Board board={board} owner={owner} db="commerce" open={bring} />
      ) : fresh ? (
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
        <Thread
          open={chats.open}
          busy={busy}
          msg={msg}
          onOpen={(at) => show(() => chats.show(chats.open!.chat, at))}
          onNew={leave}
        >
          <Answer
            a={a}
            daily={daily}
            busy={busy}
            msg={msg}
            title={failed?.title}
            asked={asked}
            waiting={waiting}
            steps={steps}
            deeper={
              troubled && offersDeepSeek(troubled.from, account)
                ? () => ask(troubled.question, troubled, "deepseek")
                : undefined
            }
            again={() => ask(a.question, a, a.answered_by?.model, true)}
            retry={() => {
              Q(asked);
              document.getElementById("question")?.focus();
            }}
            dismiss={() => M("")}
            actions={
              chats.open?.chat.turns.length === 1 && (
                <button type="button" className="quiet" onClick={leave}>
                  <Plus />
                  New analysis
                </button>
              )
            }
            tray={
              owner
                ? (x) => (
                    <BoardTray board={board} open={() => T(true)}>
                      <AddToBoard key={x.title} board={board} item={x} />
                    </BoardTray>
                  )
                : undefined
            }
          />
        </Thread>
      )}
      <BoardNotice board={board} />
      {panel && (
        <Dialog title={panel} onClose={() => P("")}>
          {panel === "History" ? (
            <Past chats={chats} db="commerce" disabled={busy} onOpen={(x) => show(() => chats.show(x))} onClear={leave} />
          ) : (
            <Definitions />
          )}
        </Dialog>
      )}
    </Frame>
  );
}
