import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight, CircleCheck, MoveHorizontal, Plus, X } from "lucide-react";
import type { Item } from "./answer";
import { Bars, Columns, tone } from "./charts";
import { Seg } from "./frame";

/*
 * A board of answers, kept only while the page is open. The server decides whether anyone sees it, because a board
 * that cannot be saved would lose people's work.
 */
type Tile = Item & { form: "answer" | "chart" | "both"; w: 2 | 3 | 4 | 6 };
const wider = { 2: 3, 3: 4, 4: 6, 6: 2 } as const;
const widths = { 2: "a third", 3: "half", 4: "two thirds", 6: "full" };
const plots = (t: Item) => t.view.rows.length > 1 && t.view.kind !== "comparison";
export function useBoard() {
  const [tiles, T] = useState<Tile[]>([]);
  const [notice, N] = useState<{ text: string; undo: Tile[] }>();
  const change = (next: Tile[], text?: string) => {
    if (text) N({ text, undo: tiles });
    T(next);
  };
  return {
    tiles,
    notice,
    has: (x: Item) => tiles.some((t) => t.title === x.title && t.a.dataset === x.a.dataset),
    add: (x: Item) => change([...tiles, { ...x, form: plots(x) ? "both" : "answer", w: 3 }], "Added to the board"),
    remove: (i: number) => change(tiles.filter((_, j) => j !== i), "Removed from the board"),
    set: (i: number, next: Partial<Tile>) => change(tiles.map((t, j) => (j === i ? { ...t, ...next } : t))),
    move: (from: number, to: number) => {
      if (to < 0 || to >= tiles.length || from === to) return;
      const next = tiles.filter((_, j) => j !== from);
      next.splice(to, 0, tiles[from]);
      change(next);
    },
    undo: () => {
      if (notice) T(notice.undo);
      N(undefined);
    },
    settle: () => N(undefined),
  };
}
type Boards = ReturnType<typeof useBoard>;
/** The last change in words, with its way back. */
export function BoardNotice({ board }: { board: Boards }) {
  const { notice, settle } = board;
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(settle, 6000);
    return () => clearTimeout(timer);
  }, [notice]);
  return (
    <div className="toast" role="status">
      {notice && (
        <>
          <span>{notice.text}</span>
          <button type="button" onClick={board.undo}>
            Undo
          </button>
        </>
      )}
    </div>
  );
}
export function AddToBoard({ board, item }: { board: Boards; item: Item }) {
  const on = board.has(item);
  return (
    <button type="button" className="primary add" disabled={on || item.warned} onClick={() => board.add(item)}>
      {!item.warned && (on ? <CircleCheck /> : <Plus />)}
      {item.warned ? "Resolve the check to add" : on ? "On your board" : "Add to board"}
    </button>
  );
}
/** The Add button over a small picture of the board, which opens it. */
export function BoardTray({ board, open, children }: { board: Boards; open: () => void; children: ReactNode }) {
  return (
    <div className="tray">
      {children}
      {board.tiles.length > 0 && (
        <button type="button" className="mini" aria-label="Open the board" onClick={open}>
          {board.tiles.map((t, i) => {
            const top = Math.max(...t.view.rows.map((r) => Math.abs(r.v)));
            return (
              <span key={i} className={t.form === "answer" ? "a" : undefined} style={{ gridColumn: "span " + t.w }}>
                {t.form === "answer"
                  ? t.view.num
                  : t.view.rows
                      .slice(0, 12)
                      .map((r) => (
                        <i key={r.key} style={{ height: (100 * Math.abs(r.v)) / top + "%", background: tone(t.view, r.v) }} />
                      ))}
              </span>
            );
          })}
        </button>
      )}
    </div>
  );
}
export function Board({ board, open }: { board: Boards; open: (a: any) => void }) {
  const [edit, E] = useState(false);
  const [held, H] = useState<number>();
  const grid = useRef<HTMLDivElement>(null);
  // Moving a tile moves its buttons too, and the next press should move the same tile again.
  const step = (i: number, by: number, label: string) => {
    board.move(i, i + by);
    requestAnimationFrame(() =>
      grid.current?.children[i + by]?.querySelector<HTMLElement>(`[aria-label="${label}"]`)?.focus({ preventScroll: true }),
    );
  };
  return (
    <main className="board" data-edit={edit || undefined}>
      <div className="spread">
        <h1>Board</h1>
        {board.tiles.length > 0 && (
          <button type="button" className="quiet" aria-pressed={edit} onClick={() => E(!edit)}>
            {edit ? "Done" : "Arrange"}
          </button>
        )}
      </div>
      {!board.tiles.length && <p>Add an answer to start this board.</p>}
      <div className="tiles" ref={grid}>
        {board.tiles.map((t, i) => {
          const words = t.form !== "chart";
          return (
            <article
              key={t.a.id + t.title}
              className={"tile" + (t.form === "answer" ? " a" : "")}
              style={{ "--w": t.w } as any}
              draggable={edit}
              data-held={held === i || undefined}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", t.title);
                H(i);
              }}
              onDragOver={(e) => held !== undefined && e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (held !== undefined) board.move(held, i);
              }}
              onDragEnd={() => H(undefined)}
            >
              {edit && (
                <div className="edit">
                  {plots(t) && (
                    <Seg
                      label="Show as"
                      value={t.form}
                      options={[
                        ["answer", "Answer"],
                        ["chart", "Chart"],
                        ["both", "Both"],
                      ]}
                      onPick={(form) => board.set(i, { form })}
                    />
                  )}
                  <button type="button" className="icon" aria-label="Move earlier" disabled={!i} onClick={() => step(i, -1, "Move earlier")}>
                    <ChevronLeft />
                  </button>
                  <button
                    type="button"
                    className="icon"
                    aria-label="Move later"
                    disabled={i === board.tiles.length - 1}
                    onClick={() => step(i, 1, "Move later")}
                  >
                    <ChevronRight />
                  </button>
                  <button
                    type="button"
                    className="icon"
                    aria-label={"Width: " + widths[t.w] + ". Change to " + widths[wider[t.w]]}
                    onClick={() => board.set(i, { w: wider[t.w] })}
                  >
                    <MoveHorizontal />
                  </button>
                  <button type="button" className="icon" aria-label="Remove" onClick={() => board.remove(i)}>
                    <X />
                  </button>
                </div>
              )}
              <button type="button" className="q" onClick={() => open(t.a)}>
                {t.title}
              </button>
              {words && (
                <>
                  {t.view.num && <div className="num">{t.view.num}</div>}
                  <h2>{t.view.head}</h2>
                  <p>{t.view.body}</p>
                </>
              )}
              {t.form !== "answer" &&
                (t.view.time ? (
                  <Columns view={t.view} small height={words ? 150 : 190} />
                ) : (
                  <Bars view={t.view} small />
                ))}
            </article>
          );
        })}
      </div>
    </main>
  );
}
