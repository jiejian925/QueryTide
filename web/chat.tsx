import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { MessagesSquare, Plus, TriangleAlert } from "lucide-react";
import { KEPT, titleOf } from "./chats";
import type { Chat, Chats, Open, Turn } from "./chats";
import { mismatches, reading, titles } from "./view";

/** What the question box offers while a chat is open. */
export const followUp = (open?: Open) =>
  open && "Ask a follow-up" + (open.at < open.chat.turns.length - 1 ? " to question " + (open.at + 1) : "");
const count = (n: number) => (n === 1 ? "1 question" : n + " questions");
/** The number and sentence that the full answer leads with. */
function gist({ a }: Turn, c: any) {
  const index = Math.max(0, (a.results || []).findIndex((r: any) => r.chart !== "table"));
  const { num, head } = reading({ a, c, index });
  return { num, head };
}
function Row({ turn, i, c, now, disabled, onOpen }: { turn: Turn; i: number; c: any; now: boolean; disabled: boolean; onOpen: () => void }) {
  const { num, head } = gist(turn, c);
  const before = turn.a.previous?.clarification && turn.a.previous;
  return (
    <li>
      <button type="button" aria-current={now || undefined} disabled={disabled} onClick={onOpen}>
        <span className="n">{i + 1}</span>
        <span className="said">
          {before && (
            <small>
              {before.question} <i>{before.clarification}</i>
            </small>
          )}
          {turn.a.question}
          {turn.after !== undefined && turn.after !== i - 1 && <small>Follows question {turn.after + 1}</small>}
        </span>
        <span className="gist">
          {mismatches(turn.a).length > 0 && <TriangleAlert aria-label="Check this answer" />}
          {num && <b>{num}</b>} {head}
        </span>
      </button>
    </li>
  );
}
/** The questions of a chat in order, one line each, above the full answer to the open one, which is `children`. */
export function Thread({ open, busy, msg, c, onOpen, onNew, children }: {
  open?: Open;
  busy: boolean;
  /** Why the last question has no answer. */
  msg: string;
  c?: any;
  onOpen: (at: number) => void;
  onNew: () => void;
  children: ReactNode;
}) {
  const list = useRef<HTMLOListElement>(null);
  const turns = open?.chat.turns || [];
  // The work on a question, or its message, belongs to no turn yet.
  const working = busy || !!msg;
  const at = working ? turns.length : (open?.at ?? 0);
  useEffect(() => {
    // A long chat scrolls inside its own list, so the answer stays where it is.
    const row = list.current?.children[Math.min(at, turns.length - 1)] as HTMLElement | undefined;
    if (row) list.current!.scrollTop = row.offsetTop + row.offsetHeight - list.current!.clientHeight;
    scrollTo({ top: 0 });
  }, [open?.chat.id, at, turns[at]?.a, working]);
  return (
    <>
      {turns.length > (working ? 0 : 1) && (
        <section className="chat" aria-label="This chat">
          <div className="spread">
            <h2>
              <MessagesSquare />
              This chat
              <span>{count(turns.length)}</span>
            </h2>
            <button type="button" className="quiet" disabled={busy} onClick={onNew}>
              <Plus />
              New analysis
            </button>
          </div>
          <ol ref={list}>
            {turns.map((turn, i) => (
              <Row key={i} turn={turn} i={i} c={c} now={i === at} disabled={busy} onOpen={() => onOpen(i)} />
            ))}
          </ol>
        </section>
      )}
      {children}
    </>
  );
}
/** The saved chats of this dataset. Each stands under its first question, with what was asked after it. */
export function Past({ chats, db, disabled, onOpen, onClear }: {
  chats: Chats;
  db: string;
  disabled: boolean;
  onOpen: (chat: Chat) => void;
  onClear: () => void;
}) {
  /** Undefined until the first press. */
  const [sure, S] = useState<boolean>();
  const [error, E] = useState("");
  const { all, open, kept } = chats;
  useEffect(() => void chats.load(), []);
  if (!all.length) return <p>Your questions about {titles[db]} will be listed here, each with its follow-ups.</p>;
  return (
    <>
      {all.map((chat) => {
        const more = chat.turns.slice(1);
        return (
          <button
            type="button"
            className="option past"
            key={chat.id}
            disabled={disabled}
            aria-current={chat.id === open?.chat.id || undefined}
            onClick={() => onOpen(chat)}
          >
            <b>{titleOf(chat)}</b>
            {more.slice(0, 3).map((t, i) => (
              <span key={i}>{t.a.question}</span>
            ))}
            {more.length > 3 && <span>and {more.length - 3} more</span>}
            <small>
              {count(chat.turns.length)}, {new Date(chat.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
              {chat.id === open?.chat.id && ", open now"}
            </small>
          </button>
        );
      })}
      <p>
        {kept
          ? `Your last ${KEPT} chats about ${titles[db]} are kept in this browser, not on the server. Anyone who uses this browser can read them.`
          : "This browser does not store new chats, so they last until you close or reload this page."}
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="row">
        {sure ? (
          <>
            {/* It stands where Clear history was, so a double press deletes nothing. */}
            <button type="button" key="keep" className="quiet" autoFocus onClick={() => S(false)}>
              Keep them
            </button>
            <button
              type="button"
              key="delete"
              className="primary"
              disabled={disabled}
              onClick={() => chats.clear().then(onClear, () => E("The chats could not be deleted. Try again."))}
            >
              Delete {all.length === 1 ? "1 chat" : all.length + " chats"}
            </button>
          </>
        ) : (
          <button type="button" key="clear" className="quiet" autoFocus={sure === false} disabled={disabled} onClick={() => S(true)}>
            Clear history
          </button>
        )}
      </div>
    </>
  );
}
