import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { BookOpen, Check, CodeXml, Flag, FlaskConical, History, Plus, Settings2, Table2 } from "lucide-react";
import { Answer } from "./answer";
import { AddToBoard, Board, BoardNotice, BoardTray } from "./board";
import { fromBoard, remember, startsOnBoard, useBack, useBoards } from "./boards";
import { followUp, Past, Thread } from "./chat";
import { join, useChats } from "./chats";
import { Commerce } from "./commerce";
import { Dialog, Frame } from "./frame";
import type { MenuItem } from "./frame";
import { failure, flaggedText, offersDeepSeek, setModel, useModel } from "./model";
import type { Model } from "./model";
import { Benchmark, Benchmarks, Catalog, Details, Records } from "./panels";
import { Queue } from "./queue";
import { useSteps } from "./steps";
import Studio from "./studio";
import { dailyWave, filterKey, sentence, titles, totals } from "./view";
import { Workbench } from "./workbench";

const cloud = (window as any).querytide;
const pack = (window as any).PACK;
const picked = new URLSearchParams(location.search).get("dataset") || "delivery";
const names = ["delivery", "flights", "racing"];
const db = names.includes(picked) ? picked : "delivery";
const datasets = cloud ? [...names, "commerce"] : names;
const LAST = "Just SP, same months.";
const openDataset = (x: string) => {
  location.href = location.href.split(/[?#]/)[0] + "?dataset=" + x + (location.hash === "#board" ? "" : location.hash);
};
type Ask = {
  free?: boolean;
  plan?: any;
  records?: any[];
  /** An earlier question to ask once more, after the same turn as before. */
  again?: { previous: any };
  /** Skips a saved answer. */
  fresh?: boolean;
  /** For this question only. The choice in the question box stays. */
  model?: Model;
  step?: boolean;
  /** The answer the page starts with, which leaves an opened board on the screen. */
  start?: boolean;
};
type Tab = "dashboard" | "tests" | "studio" | "board";
function App() {
  const [tab, T] = useState<Tab>(
    !pack && location.hash === "#studio"
      ? "studio"
      : location.hash === "#tests"
        ? "tests"
        : cloud && startsOnBoard()
          ? "board"
          : "dashboard",
  );
  const [report, R] = useState<any[]>(pack?.report || []);
  const [c, C] = useState<any>();
  /** The answer the page starts with, which belongs to no chat. */
  const [first, A] = useState<any>();
  const chats = useChats(db, !!cloud);
  const a = chats.a || first;
  const [q, Q] = useState("");
  const [asked, S] = useState("");
  const [msg, M] = useState("");
  const [failed, F] = useState<any>();
  const [busy, B] = useState(false);
  const [waiting, W] = useState<Model>();
  const { steps, clear, add } = useSteps();
  const model = useModel();
  const [panel, P] = useState("");
  const [live, L] = useState(false);
  const [epoch, tick] = useState(0);
  const [result, D] = useState<any>();
  const latest = useRef(0);
  const board = useBoards({ on: !!cloud, showing: tab === "board", run: cloud?.run });
  // Only the owner adds to boards. Everyone else sees them once there is one.
  const owner = !!cloud && !!c?.admin;
  const boards = !!cloud && (owner || tab === "board" || !!board.list?.length);
  const account = cloud?.account;
  const quota = account?.quota;
  /** Bring the answer to the front, once `change` has said which one it is. */
  const show = (change: () => void, start = false) => {
    change();
    M("");
    Q("");
    P("");
    if (!start) T((x) => (x === "studio" ? x : "dashboard"));
  };
  const bring = (d: any) => show(() => chats.bring(d));
  /** The reader turns to something else, so a change that is still on its way comes too late. */
  const turnTo = (change: () => void) => {
    latest.current++;
    show(change);
  };
  const leave = () => {
    turnTo(chats.leave);
    // A quicker question can have overtaken the answer the page starts with.
    if (!first && c) void ask(c.examples[0], { free: true, start: true });
  };
  async function ask(question: string, o: Ask = {}) {
    if (busy || !question.trim()) return;
    const mine = ++latest.current;
    const free = o.free || !!o.plan || !!o.records;
    const useAI = !free && (live || !!o.again);
    const to = o.model || model;
    const previous = o.again ? o.again.previous : question === LAST || (!free && chats.open) ? a?.plan : null;
    // An example is a question of its own. Everything else goes on with the open chat.
    // The answer the page starts with joins a chat only when it is changed or followed itself.
    const into =
      o.free && question !== LAST
        ? undefined
        : chats.open || (first && (o.step || question === LAST) ? join(undefined, db, first) : undefined);
    S(question);
    B(useAI);
    W(cloud && useAI ? to : undefined);
    clear();
    M("");
    F(undefined);
    P("");
    if (!o.start) T("dashboard");
    try {
      const d = cloud
        ? await cloud.ask(
            db,
            question,
            previous,
            useAI,
            o.records ? { action: "query", queries: o.records } : o.plan,
            !!o.fresh,
            to,
            (step: any) => mine === latest.current && add(step),
          )
        : pack
          ? (question === LAST && a && pack.data[db].followups[a.followupOf || a.question]) || pack.data[db].answers[question]
          : await (
              await fetch("/ask", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  dataset: db,
                  mode: useAI ? "live" : "replay",
                  question,
                  previous: question === LAST || (!free && chats.open) ? a?.id : null,
                }),
              })
            ).json();
      // A quicker choice made after this one has already answered.
      if (mine !== latest.current) return;
      if (d?.action !== "query") return M(String(d?.message || d?.detail || "Choose one of the example questions."));
      const next = { ...d, question };
      show(() => (o.start ? A(next) : chats.add(into, next, { step: o.step, again: !!o.again })), o.start);
    } catch (e: any) {
      if (mine !== latest.current) return;
      const { title, text } = failure(e.reply || { detail: e.message });
      M(cloud ? text : "This answer could not load. Check the server and try again.");
      F({ title, question, previous, from: e.reply?.model });
    } finally {
      if (mine === latest.current) B(false);
    }
  }
  useEffect(() => {
    (async () => {
      try {
        const catalog = cloud
          ? await cloud.catalog(db)
          : pack
            ? pack.data[db].catalog
            : await (await fetch("/catalog?dataset=" + db)).json();
        if (!catalog.examples) throw Error();
        if (cloud) L(catalog.live && !catalog.quota?.blocked);
        C(catalog);
        await ask(catalog.examples[0], { free: true, start: true });
        if (cloud)
          try {
            const opened = await fromBoard(cloud.run);
            if (opened) bring(opened);
          } catch (e: any) {
            M(e.message);
          }
        if (!pack) R(await (await fetch("/benchmark.json")).json());
      } catch {
        M("QueryTide could not load. Refresh the page to try again.");
      }
    })();
  }, []);
  const shared = board.board?.id;
  useEffect(() => {
    if (cloud && (tab === "board" || (tab === "dashboard" && startsOnBoard()))) remember(db, tab === "board", shared);
  }, [tab, shared]);
  useBack(board, (onBoard) => {
    const hash = location.hash.slice(1);
    if (cloud && hash !== "studio") T(onBoard ? "board" : hash === "tests" ? hash : "dashboard");
  });
  // The six-hour allowance can end while the page is open.
  useEffect(() => {
    if (!quota?.reset) return;
    const timer = setTimeout(
      async () => {
        try {
          const r = await fetch("/account", { cache: "no-store" });
          if (!r.ok) return;
          Object.assign(account, await r.json());
          tick((x) => x + 1);
          if (!account.quota?.blocked && account.live) L(true);
        } catch {
          // The next question reads the allowance again.
        }
      },
      Math.max(1000, quota.reset - Date.now() + 500),
    );
    return () => clearTimeout(timer);
  }, [epoch, quota?.reset]);
  const go = (x: Tab) => {
    P("");
    if (cloud && x === "studio") return void (location.hash = x);
    T(x);
    // The address of a board has its id, which remember() writes.
    if (!cloud || (x !== "board" && !(x === "dashboard" && tab === "board"))) location.hash = x;
    scrollTo({ top: 0 });
  };
  const run = cloud ? (plan: any) => ask(sentence(c, plan), { plan, step: true }) : undefined;
  const daily = cloud
    ? async (scope: any) => {
        const plan = {
          metric: scope.metric,
          group_by: c.catalog.dimensions[0],
          start: scope.start,
          end_exclusive: scope.end,
          [filterKey(c)]: scope.filter?.[1] ?? null,
        };
        if (!c.catalog.metrics[scope.metric]) return;
        const rows = await cloud.days(c, plan);
        return { wave: dailyWave(c, scope.metric, rows), totals: totals(c, plan, rows) };
      }
    : undefined;
  const turn = chats.open?.chat.turns[chats.open.at];
  const troubled = msg
    ? failed
    : a?.answered_by && { question: a.question, previous: a.previous, from: a.answered_by.model };
  // Some saved questions only show what QueryTide declines. Typing one still does.
  const examples: string[] = (c?.examples || []).filter((x: string, i: number) =>
    x === LAST ? !!a?.plan?.metric : c.plans ? !!c.plans[i]?.plan : true,
  );
  const note = !cloud
    ? undefined
    : c?.admin
      ? "You can ask the AI without a limit."
      : (!live
          ? "The AI is off."
          : quota?.remaining === undefined
            ? "AI questions are limited."
            : quota.remaining + " of 10 AI questions left.") + " Examples are free.";
  const menu: MenuItem[] = [
    ...(cloud ? [{ text: "Records", icon: Table2, run: () => P("Records") }] : []),
    { text: "Metric catalog", icon: BookOpen, run: () => P("Metric catalog") },
    { text: "History", icon: History, run: () => P("History") },
    { text: "Benchmarks", icon: FlaskConical, run: () => go("tests") },
    ...(cloud && c?.admin ? [{ text: flaggedText(account?.flags), icon: Flag, href: "#review" }] : []),
    ...(!pack && (!cloud || c?.admin) ? [{ text: "Developer", icon: CodeXml, run: () => go("studio") }] : []),
    ...(!pack ? [{ text: "AI questions", icon: Settings2, run: () => P("AI questions") }] : []),
  ];
  return (
    <Frame
      db={db}
      datasets={datasets}
      view={tab === "dashboard" ? "answer" : tab === "board" ? "board" : "page"}
      board={boards ? board.board?.tiles.length || 0 : undefined}
      onView={(v) => go(v === "board" ? "board" : "dashboard")}
      onDataset={openDataset}
      menu={menu}
      ask={{
        placeholder: live || !cloud ? followUp(chats.open) || "Ask about " + titles[db] : "Choose an example",
        examples,
        note,
        busy,
        text: q,
        setText: Q,
        ask: (x) => ask(x),
        example: (x) => ask(x, { free: true }),
        model: cloud ? { value: model, set: setModel, states: account.models } : undefined,
      }}
    >
      {tab === "studio" ? (
        <main className="page">
          <Studio db={db} />
        </main>
      ) : tab === "tests" ? (
        <Benchmarks
          report={report}
          open={(r) => {
            D(r);
            P("Benchmark result");
          }}
        />
      ) : tab === "board" ? (
        <Board board={board} owner={owner} db={db} open={bring} />
      ) : a || busy || msg ? (
        <Thread
          open={chats.open}
          busy={busy}
          msg={msg}
          c={c}
          onOpen={(at) => turnTo(() => chats.show(chats.open!.chat, at))}
          onNew={leave}
        >
          <Answer
            a={a}
            c={c}
            run={run}
            query={cloud?.query}
            daily={daily}
            busy={busy}
            msg={msg}
            title={failed?.title}
            asked={asked}
            waiting={waiting}
            steps={steps}
            deeper={
              troubled && offersDeepSeek(troubled.from, account)
                ? () => ask(troubled.question, { again: troubled, model: "deepseek" })
                : undefined
            }
            again={() => ask(a.question, { again: a, fresh: true, model: a.answered_by?.model })}
            retry={() => {
              Q(asked);
              document.getElementById("question")?.focus();
            }}
            dismiss={() => M("")}
            back={
              turn?.step && turn.after !== undefined
                ? () => turnTo(() => chats.show(chats.open!.chat, turn.after))
                : undefined
            }
            actions={
              chats.open?.chat.turns.length === 1 && (
                <button type="button" className="quiet" onClick={leave}>
                  <Plus />
                  New analysis
                </button>
              )
            }
            details={() => P("Query details")}
            tray={
              owner
                ? (x) => (
                    <BoardTray board={board} open={() => go("board")}>
                      <AddToBoard key={x.title} board={board} item={x} />
                    </BoardTray>
                  )
                : undefined
            }
          />
        </Thread>
      ) : (
        <main className="message">
          <p>Loading {titles[db]}…</p>
        </main>
      )}
      {boards && <BoardNotice board={board} />}
      {panel && (
        <Dialog title={panel} wide={panel === "Benchmark result"} onClose={() => P("")}>
          {panel === "Records" && (
            <Records db={db} run={(records) => ask(records[0].title, { records, step: true })} />
          )}
          {panel === "Metric catalog" && c && <Catalog c={c} />}
          {panel === "History" && (
            <Past chats={chats} db={db} disabled={busy} onOpen={(x) => turnTo(() => chats.show(x))} onClear={leave} />
          )}
          {panel === "AI questions" && c && (
            <AI
              c={c}
              live={live}
              set={(x) => {
                L(x);
                P("");
              }}
            />
          )}
          {panel === "Query details" && a && <Details a={a} />}
          {panel === "Benchmark result" && result && <Benchmark r={result} />}
        </Dialog>
      )}
    </Frame>
  );
}
/** Who answers a typed question, and what that costs. */
function AI({ c, live, set }: { c: any; live: boolean; set: (live: boolean) => void }) {
  const account = cloud?.account;
  const quota = account?.quota;
  const choice = (on: boolean, text: string, disabled = false) => (
    <button type="button" className="option" aria-pressed={live === on} disabled={disabled} onClick={() => set(on)}>
      {text}
      {live === on && <Check />}
    </button>
  );
  if (!cloud)
    return (
      <>
        <p>Saved questions replay their answers. Live questions send your text, the model definitions and the plan before it to the chosen provider.</p>
        {choice(false, "Use saved questions")}
        {choice(true, "Ask " + (c.model || "the AI"), !c.live)}
        {!c.live && (
          <p>
            To ask the AI, start the local app with <code>python run.py --live --provider tok</code> and enter the key in
            your terminal.
          </p>
        )}
      </>
    );
  return (
    <>
      <p>
        Typed questions go to the model you choose in the question box, with the metric definitions and the plan before
        them: DeepSeek through Tok, or a free model through OpenRouter. OpenRouter also steps in when DeepSeek cannot answer. Both are asked to think at High. The host of a free model may keep your question and train on it, so leave private information out. Database rows stay in your
        browser. Examples, records and changes to the question on the page never use the AI.
      </p>
      {c.admin ? (
        <p>
          {c.ending ? "The Tok key ends in " + c.ending + "." : "The Tok key is missing."}{" "}
          {account.models?.free.reason === "key"
            ? "The OpenRouter key is missing or was refused."
            : account.models?.free.free_left !== undefined &&
              "OpenRouter has " + account.models.free.free_left + " free requests left today for everyone."}{" "}
          You have no question limit.{" "}
          <a href="#admin">GitLab settings</a>
        </p>
      ) : (
        <p>
          {quota?.unavailable
            ? "The AI is unavailable because your network address could not be verified."
            : (quota?.remaining ?? 10) +
              " of 10 AI questions left for your network address, across both models and all datasets. The six hours start with the first one."}
          {quota?.reset && " They reset " + new Date(quota.reset).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) + "."}
        </p>
      )}
      {choice(true, "Ask the AI", !c.live || quota?.blocked)}
      {choice(false, "Only explore")}
      {!c.admin && (
        <a className="option" target="_top" href="/signin-with-chatgpt?returnTo=%2F%23studio">
          Administrator sign-in
        </a>
      )}
      <p>
        <a href="/credits.txt" target="_blank" rel="noreferrer">
          Data sources and licenses
        </a>
      </p>
    </>
  );
}
function Root() {
  const [route, R] = useState(location.hash);
  useEffect(() => {
    const change = () => R(location.hash);
    addEventListener("hashchange", change);
    return () => removeEventListener("hashchange", change);
  }, []);
  if (cloud && ["#studio", "#admin"].includes(route))
    return <Workbench db={picked === "commerce" ? "commerce" : db} admin={route === "#admin"} />;
  if (cloud && route === "#review") return <Queue db={picked === "commerce" ? "commerce" : db} />;
  return cloud && picked === "commerce" ? <Commerce /> : <App />;
}
createRoot(document.getElementById("root")!).render(<Root />);
