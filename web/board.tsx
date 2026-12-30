import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Link,
  MoveHorizontal,
  Pencil,
  Plus,
  RotateCw,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { Changes } from "./answer";
import type { Item } from "./answer";
import { draws, linkTo, openElsewhere } from "./boards";
import type { Boards, Form, Run, Tile } from "./boards";
import { Bars, Columns, Comparison, tone } from "./charts";
import { Dialog, Pick, Seg } from "./frame";
import { cap, changeText, name, reading, titles, value } from "./view";

const wider = { 2: 3, 3: 4, 4: 6, 6: 2 } as const;
const widths = { 2: "a third", 3: "half", 4: "two thirds", 6: "full" };
const forms: [Form, string][] = [
  ["answer", "Answer"],
  ["chart", "Chart"],
  ["both", "Both"],
];
const NEW = "new";
/** The tile in the terms of its answer window. Nothing until its query has run once. */
const readTile = (t: Tile, run?: Run) =>
  run?.a
    ? reading({ a: run.a, c: run.c, index: t.source.show ?? 0, metric: t.source.metric, match: run.match })
    : undefined;
const plots = (view: any) => view.kind !== "comparison" && view.rows.length > 1;
/** The time alone for today, and the day with it for anything older. */
const when = (at: number) => {
  const d = new Date(at);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : d.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
};
/** The last change in words, with its way back. It waits while someone is reading or using it. */
export function BoardNotice({ board }: { board: Boards }) {
  const { notice, settle } = board;
  const [held, H] = useState(false);
  useEffect(() => {
    if (!notice || held) return;
    const timer = setTimeout(settle, 8000);
    return () => clearTimeout(timer);
  }, [notice, held]);
  return (
    <div
      className="toast"
      role="status"
      onMouseEnter={() => H(true)}
      onMouseLeave={() => H(false)}
      onFocus={() => H(true)}
      onBlur={() => H(false)}
    >
      {notice && (
        <>
          <span>{notice.text}</span>
          {notice.undo && (
            <button
              type="button"
              onClick={() => {
                notice.undo!();
                H(false);
                settle();
              }}
            >
              Undo
            </button>
          )}
        </>
      )}
    </div>
  );
}
/** Ask for the name of a board. */
function Naming({ title, value, save, close }: { title: string; value: string; save: (v: string) => void; close: () => void }) {
  const field = useRef<HTMLInputElement>(null);
  // An opening dialog focuses its first button, so this comes after it.
  useEffect(() => field.current!.select(), []);
  return (
    <Dialog title={title} onClose={close}>
      <form
        className="fields"
        onSubmit={(e) => {
          e.preventDefault();
          const next = String(new FormData(e.currentTarget).get("name")).trim();
          if (!next) return;
          close();
          save(next);
        }}
      >
        <label>
          Name
          <input name="name" ref={field} required maxLength={80} defaultValue={value} autoComplete="off" />
        </label>
        <button type="submit" className="primary">
          Save
        </button>
      </form>
    </Dialog>
  );
}
/** The open board, the others and a way to start one. */
function Chooser({ board, owner, start }: { board: Boards; owner: boolean; start: () => void }) {
  const list = board.list || [];
  const at = board.board;
  if (!owner && (list.length < 2 || !at)) return <>{at?.title || "Board"}</>;
  const none = !board.list ? (board.error ? "Boards did not load" : "Loading boards…") : list.length ? "Choose a board" : "No board yet";
  return (
    <Pick
      label="Board"
      text={at?.title || none}
      value={at?.id || ""}
      options={[
        ...(at ? [] : [["", none] as [string, string]]),
        ...list.map((b) => [b.id, b.title] as [string, string]),
        ...(owner ? [[NEW, "New board…"] as [string, string]] : []),
      ]}
      onPick={(id) => (id === NEW ? start() : id && void board.open(id))}
    />
  );
}
const nextName = (board: Boards) => "Board " + ((board.list?.length || 0) + 1);
/** What to add of the answer on the page, and to which board. */
export function AddToBoard({ board, item }: { board: Boards; item: Item }) {
  const chart = draws(item);
  const [form, F] = useState<Form>("both");
  const [naming, N] = useState(false);
  const shown = chart ? form : "answer";
  const on = board.has(item, shown);
  const old = on !== true && !item.warned && board.old(item);
  return (
    <>
      {!item.warned && (
        <div className="target">
          <span>
            Add to <Chooser board={board} owner start={() => N(true)} />
          </span>
          {chart && <Seg label="Add as" value={form} options={forms} onPick={F} />}
        </div>
      )}
      <button
        type="button"
        className="primary add"
        disabled={on === true || item.warned || board.adding || (old && !item.again)}
        onClick={() => (old ? item.again!() : board.add(item, shown))}
      >
        {!item.warned && (on === true ? <CircleCheck /> : on || old ? <RotateCw /> : <Plus />)}
        {item.warned
          ? "Resolve the check to add"
          : board.adding
            ? "Adding…"
            : on === true
              ? "On your board"
              : old
                ? "Ask again to " + (on ? "update" : "add")
                : on
                  ? "Update on board"
                  : "Add to board"}
      </button>
      {item.warned && (
        <p className="why">
          {item.outdated
            ? "A definition changed after this answer was saved. Ask the question again, then add the new answer."
            : "This answer may not match your question. Reword the question, then add the new answer."}
        </p>
      )}
      {board.error && <p role="alert">{board.error}</p>}
      {naming && (
        <Naming title="New board" value={nextName(board)} save={(x) => void board.create(x)} close={() => N(false)} />
      )}
    </>
  );
}
/** The Add button over a small picture of the board, which opens it. */
export function BoardTray({ board, open, children }: { board: Boards; open: () => void; children: ReactNode }) {
  const tiles = board.board?.tiles || [];
  return (
    <div className="tray">
      {children}
      {tiles.length > 0 && (
        <button type="button" className="mini" aria-label={"Open " + board.board!.title} onClick={open}>
          {tiles.map((t) => {
            const read = readTile(t, board.runs[t.id]);
            const words = t.form === "answer" || !read || !plots(read.view);
            const top = read ? Math.max(...read.view.rows.map((r) => Math.abs(r.v))) || 1 : 1;
            return (
              <span key={t.id} className={words ? "a" : undefined} style={{ gridColumn: "span " + t.w }}>
                {words
                  ? read?.num
                  : read!.view.rows
                      .slice(0, 12)
                      .map((r) => (
                        <i key={r.key} style={{ height: (100 * Math.abs(r.v)) / top + "%", background: tone(read!.view, r.v) }} />
                      ))}
              </span>
            );
          })}
        </button>
      )}
    </div>
  );
}
const FEW = 6;
/** The first rows of an answer that has no chart. */
function Few({ r }: { r: any }) {
  const cols = Object.keys(r.rows[0]);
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
            {r.rows.slice(0, FEW).map((v: any, i: number) => (
              <tr key={i}>
                {cols.map((k) => (
                  <td key={k}>{value(k, v[k])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {r.rows.length > FEW && <p>{r.rows.length - FEW} more in the full answer</p>}
    </>
  );
}
function Body({ tile, run }: { tile: Tile; run: Run }) {
  const { r, view, num, head, body } = readTile(tile, run)!;
  const words = tile.form !== "chart";
  const hollow = !!run.changed?.length || r?.warning?.length > 0;
  return (
    <>
      {words && (
        <>
          {num && <div className="num">{num}</div>}
          <h2>{head}</h2>
          {body && <p>{body}</p>}
        </>
      )}
      {tile.form !== "answer" &&
        (view.kind === "comparison" ? (
          <Comparison r={r} metric={tile.source.metric ?? r.metric} hollow={hollow} height={words ? 200 : 240} />
        ) : !plots(view) ? (
          r?.rows.length > 1 && <Few r={r} />
        ) : view.time ? (
          <Columns view={view} small line={view.kind === "line"} hollow={hollow} height={words ? 150 : 190} />
        ) : (
          <Bars view={view} small hollow={hollow} />
        ))}
    </>
  );
}
type PageProps = {
  board: Boards;
  owner: boolean;
  /** The dataset whose answers this page can show. */
  db: string;
  open: (a: any) => void;
};
export function Board({ board, owner, db, open }: PageProps) {
  const [arrange, E] = useState(false);
  const [held, H] = useState<string>();
  const [asking, A] = useState<"new" | "rename" | "delete">();
  const grid = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLButtonElement>(null);
  const { board: at, runs, list } = board;
  const tiles = at?.tiles || [];
  const edit = owner && arrange && !!at;
  const busy = tiles.some((t) => runs[t.id]?.busy);
  // Moving or removing a tile takes its buttons with it. The next press should still have something under it.
  const focus = (id: string | undefined, ...labels: string[]) =>
    requestAnimationFrame(() => {
      const card = id && grid.current?.querySelector(`[data-tile="${id}"]`);
      const found = labels
        .map((x) => card && card.querySelector<HTMLButtonElement>(`[aria-label="${x}"]:not(:disabled)`))
        .find(Boolean);
      (found || top.current)?.focus({ preventScroll: true });
    });
  const step = (t: Tile, to: number, ...labels: string[]) => {
    board.move(t, to);
    focus(t.id, ...labels);
  };
  const show = (t: Tile) => {
    const run = runs[t.id];
    if (t.dataset === db && run?.a) return open(run.a);
    openElsewhere(at!.id, t);
  };
  async function copy() {
    const link = linkTo(at!.id);
    try {
      await navigator.clipboard.writeText(link);
      board.say("Link copied");
    } catch {
      board.say(link);
    }
  }
  return (
    <main className="board" data-edit={edit || undefined}>
      <div className="spread">
        <h1>
          <Chooser board={board} owner={owner} start={() => A("new")} />
        </h1>
        {at && (
          <div className="row">
            {tiles.length > 0 && (
              <button type="button" className="quiet" aria-busy={busy} onClick={() => !busy && void board.refresh(true)}>
                <RotateCw />
                {busy ? "Refreshing…" : "Refresh"}
              </button>
            )}
            <button type="button" className="quiet" onClick={copy}>
              <Link />
              Copy link
            </button>
            {owner && (
              <button type="button" className="quiet" ref={top} aria-pressed={arrange} onClick={() => E(!arrange)}>
                {arrange ? "Done" : "Arrange"}
              </button>
            )}
          </div>
        )}
      </div>
      {edit && (
        <div className="row manage">
          <button type="button" className="quiet" onClick={() => A("rename")}>
            <Pencil />
            Rename
          </button>
          <button type="button" className="quiet" onClick={() => A("delete")}>
            <Trash2 />
            Delete board
          </button>
        </div>
      )}
      {board.error && (
        <p className="problem" role="alert">
          {board.error}
        </p>
      )}
      {!list && !board.error && <p role="status">Loading the board…</p>}
      {list && !at && !board.error && (
        <p>{owner ? "Add an answer to start a board." : list.length ? "Choose a board." : "There are no boards yet."}</p>
      )}
      {at && !tiles.length && <p>{owner ? "Add an answer to start this board." : "This board is empty."}</p>}
      <div className="tiles" ref={grid}>
        {tiles.map((t, i) => {
          const run = runs[t.id];
          const read = readTile(t, run);
          const changed = run?.changed || [];
          const generated = t.source.kind !== "plan";
          const moved = changed.map((x) => changeText(x, generated));
          const warned = (read?.r?.warning || []).filter((x: string) => !moved.includes(x));
          const hollow = moved.length + warned.length > 0;
          return (
            <article
              key={t.id}
              data-tile={t.id}
              aria-label={t.title}
              aria-busy={!!run?.busy}
              className={"tile" + (t.form === "answer" ? " a" : "")}
              style={{ "--w": t.w } as any}
              draggable={edit}
              data-held={held === t.id || undefined}
              data-hollow={hollow || undefined}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", t.title);
                H(t.id);
              }}
              onDragOver={(e) => held !== undefined && e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const from = tiles.find((x) => x.id === held);
                if (from && from !== t) board.move(from, i);
              }}
              onDragEnd={() => H(undefined)}
            >
              {edit && (
                <div className="edit">
                  {(!read || draws(read)) && (
                    <Seg label="Show as" value={t.form} options={forms} onPick={(form) => board.set(t, { form })} />
                  )}
                  <button
                    type="button"
                    className="icon"
                    aria-label="Move earlier"
                    disabled={!i}
                    onClick={() => step(t, i - 1, "Move earlier", "Move later")}
                  >
                    <ChevronLeft />
                  </button>
                  <button
                    type="button"
                    className="icon"
                    aria-label="Move later"
                    disabled={i === tiles.length - 1}
                    onClick={() => step(t, i + 1, "Move later", "Move earlier")}
                  >
                    <ChevronRight />
                  </button>
                  <button
                    type="button"
                    className="icon"
                    aria-label={"Width: " + widths[t.w] + ". Change to " + widths[wider[t.w]]}
                    onClick={() => board.set(t, { w: wider[t.w] })}
                  >
                    <MoveHorizontal />
                  </button>
                  <button
                    type="button"
                    className="icon"
                    aria-label="Remove"
                    onClick={() => {
                      board.remove(t);
                      focus((tiles[i + 1] || tiles[i - 1])?.id, "Remove");
                    }}
                  >
                    <X />
                  </button>
                </div>
              )}
              <button type="button" className="q" onClick={() => show(t)}>
                <small>{titles[t.dataset]}</small>
                {t.title}
              </button>
              {hollow && (
                <div className="notice">
                  <TriangleAlert />
                  <div>
                    {[...moved, ...warned].map((x) => (
                      <p key={x}>{x}</p>
                    ))}
                    <Changes changed={changed} />
                    {owner && moved.length > 0 && (
                      <button type="button" onClick={() => (generated ? show(t) : void board.accept(t))}>
                        {generated ? "Open to ask again" : "Accept the new definition"}
                      </button>
                    )}
                  </div>
                </div>
              )}
              {run?.error && (
                <div className="notice" role="status">
                  <TriangleAlert />
                  <div>
                    <p>{run.error}</p>
                    <button type="button" onClick={() => void board.one(t)}>
                      Try again
                    </button>
                  </div>
                </div>
              )}
              {read ? <Body tile={t} run={run!} /> : !run?.error && <p>Running this query…</p>}
              {run?.ran && (
                <p className="ran">
                  Last run <time dateTime={new Date(run.ran).toISOString()}>{when(run.ran)}</time>
                </p>
              )}
            </article>
          );
        })}
      </div>
      {asking === "new" && (
        <Naming title="New board" value={nextName(board)} save={(x) => void board.create(x)} close={() => A(undefined)} />
      )}
      {asking === "rename" && at && (
        <Naming title="Rename board" value={at.title} save={(x) => void board.rename(x)} close={() => A(undefined)} />
      )}
      {asking === "delete" && at && (
        <Dialog title="Delete this board?" onClose={() => A(undefined)}>
          <p>
            {at.title} has {tiles.length === 1 ? "1 tile" : tiles.length + " tiles"}. Its link will stop working for everyone, and a
            deleted board cannot be restored.
          </p>
          <div className="row">
            <button
              type="button"
              className="primary"
              onClick={() => {
                A(undefined);
                E(false);
                void board.drop();
              }}
            >
              Delete board
            </button>
            <button type="button" className="quiet" onClick={() => A(undefined)}>
              Keep it
            </button>
          </div>
        </Dialog>
      )}
    </main>
  );
}
