import { useEffect, useRef, useState } from "react";
import type { Item } from "./answer";
import type { View } from "./view";

/*
 * The boards of the hosted edition as this page sees them. The server keeps what to run, and this page runs it.
 * An edit shows at once and is sent in order. What the server answers replaces it, with the edits of other pages.
 */
export type Form = "answer" | "chart" | "both";
export type Tile = {
  id: string;
  dataset: string;
  title: string;
  form: Form;
  w: 2 | 3 | 4 | 6;
  saved: string;
  source: any;
  definitions: Record<string, any>;
  /** A generated answer that was saved under other definitions than those of today. */
  stale?: boolean;
};
type Saved = { id: string; title: string; version: number; updated: string; tiles: Tile[] };
/** What a tile shows. `at` is when this page last tried, and `ran` is when its query ran. */
export type Run = {
  at: number;
  busy?: boolean;
  error?: string;
  ran?: number;
  a?: any;
  c?: any;
  match?: any;
  changed?: { metric: string; was: any; now: any }[];
  definitions?: any;
};
const EVERY = 10 * 60 * 1000;
const LAST = "querytide.board";
const recall = () => {
  try {
    return localStorage.getItem(LAST) || undefined;
  } catch {
    return undefined;
  }
};
async function api(path = "", method = "GET", body?: any) {
  const r = await fetch("/boards" + path, {
    method,
    cache: "no-store",
    ...(method !== "GET" && {
      headers: { "Content-Type": "application/json", "X-QueryTide": "studio" },
      body: JSON.stringify(body || {}),
    }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(Error(d.detail || "The board could not be reached. Try again."), { status: r.status, revision: d.revision });
  return d;
}
const params = () => new URLSearchParams(location.search);
/** A link to a board opens it. Every other address opens on the answer. */
export const startsOnBoard = () => location.hash === "#board" || (!location.hash && params().has("board") && !params().has("open"));
/** The address of the open board, which anyone who can open the site can follow. */
export const linkTo = (id: string) => location.origin + location.pathname + "?board=" + id;
/** Keep the address in step with what is shown, so a reload, a copied address or the Back button returns to it. */
export function remember(dataset: string, onBoard: boolean, board?: string) {
  // The board of this address is still loading, or it could not be read and a reload may succeed.
  if (onBoard && !board && params().has("board")) return;
  const change = startsOnBoard() === onBoard ? "replaceState" : "pushState";
  history[change](null, "", "?dataset=" + dataset + (onBoard ? (board ? "&board=" + board : "") + "#board" : "#dashboard"));
}
/** The tile a board on another dataset's page sent the reader here to see in full. */
export async function fromBoard(run: Runner) {
  const id = params().get("board");
  const wanted = params().get("open");
  if (!id || !wanted) return;
  const { board } = await api("/" + id);
  const tile = board.tiles.find((t: Tile) => t.id === wanted);
  if (!tile) throw Error("The owner removed this answer from the board.");
  return (await run(id, tile)).a;
}
export const openElsewhere = (board: string, tile: Tile) => {
  location.href = "?dataset=" + tile.dataset + "&board=" + board + "&open=" + tile.id;
};

/** An answer with a chart, or with rows that read as a small table. */
export const draws = (x: { view: View; r?: any }) => x.view.rows.length > 1 || x.view.kind === "comparison" || x.r?.rows.length > 1;
/** What to run again. The catalog's own questions keep their plan, and generated ones keep the SQL of the whole answer. */
export function sourceOf({ a, index, metric }: Item) {
  if (!a.results) return { kind: "plan", plan: a.plan, ...(a.analysis && { analysis: a.analysis }) };
  const { queries } = a.plan;
  return {
    kind: queries[0].sql ? "sql" : "records",
    question: a.question,
    show: index,
    metric,
    queries,
    ...(a.previous && { previous: a.previous }),
    ...(a.assumptions && { assumptions: a.assumptions }),
  };
}
/** Two answers with the same identity are the same tile. */
export const identity = (dataset: string, s: any) =>
  JSON.stringify([
    dataset,
    s.kind === "plan"
      ? [Object.entries(s.plan).sort(), s.analysis]
      : [s.question, s.show, s.metric, s.kind === "sql" ? [s.queries[s.show].sql, s.queries[s.show].parameters] : s.queries],
  ]);

/** Back and Forward move between the board and the answer. */
export function useBack(board: Boards, show: (onBoard: boolean) => void) {
  const newest = useRef({ board, show });
  newest.current = { board, show };
  useEffect(() => {
    const moved = () => {
      const { board, show } = newest.current;
      const id = params().get("board");
      if (startsOnBoard() && id && id !== board.board?.id) void board.open(id);
      show(startsOnBoard());
    };
    addEventListener("popstate", moved);
    return () => removeEventListener("popstate", moved);
  }, []);
}
/** The same question after the same turn. Asked again under new definitions, its SQL is usually another one. */
export const asking = (dataset: string, s: any) => {
  const p = s.previous;
  return JSON.stringify([
    dataset,
    s.kind,
    s.question,
    s.show,
    s.metric,
    p && [
      ...["question", "clarification", "metric", "group_by", "start", "end_exclusive", "state", "filter_value"].map((k) => p[k]),
      p.queries?.map((q: any) => [q.sql, q.parameters]),
    ],
  ]);
};
type Runner = (board: string, tile: Tile) => Promise<Run>;
export function useBoards({ on, showing, run }: { on: boolean; showing: boolean; run: Runner }) {
  const [list, L] = useState<{ id: string; title: string; tiles: number }[]>();
  const [board, B] = useState<Saved>();
  const [runs, R] = useState<Record<string, Run>>({});
  const [error, E] = useState("");
  const [notice, N] = useState<{ text: string; undo?: () => void }>();
  const [adding, A] = useState(false);
  // Answers that the server refused as older than its definitions. A release can come back, so its name would not do.
  const [refused, V] = useState<string[]>([]);
  const subject = useRef("");
  // Timers and answers that arrive late need the newest state, not that of the render they started in.
  const now = useRef<{ board?: Saved; runs: Record<string, Run> }>({ runs: {} });
  const sent = useRef({ open: 0, last: Promise.resolve() as Promise<any> });
  const wanted = useRef("");
  // The board that is opening now. An answer added meanwhile waits for it.
  const opening = useRef<Promise<any>>(Promise.resolve());
  const offline = useRef(false);
  const set = (next?: Saved) => {
    now.current.board = next;
    B(next);
    if (next) count(next);
  };
  const count = (next: Saved) =>
    L((all) => (all || []).map((b) => (b.id === next.id ? { ...b, title: next.title, tiles: next.tiles.length } : b)));
  const keep = (id: string, next: Partial<Run>) => {
    now.current.runs = { ...now.current.runs, [id]: { ...(now.current.runs[id] || { at: 0 }), ...next } };
    R(now.current.runs);
  };
  const last = (id: string) => {
    try {
      localStorage.setItem(LAST, id);
    } catch {
      // The first board opens next time.
    }
  };
  const open = (id: string) => (opening.current = load(id));
  async function load(id: string) {
    E("");
    wanted.current = id;
    try {
      const d = await api("/" + id);
      // A board chosen after this one has already taken its place.
      if (wanted.current !== id) return;
      set(d.board);
      last(id);
    } catch (e: any) {
      if (wanted.current !== id) return;
      set(undefined);
      gone(id, e);
      E(e.message);
    }
  }
  /** Let go of a board that was deleted elsewhere. */
  const gone = (id: string, e: any) => {
    if (e.status !== 404) return;
    L((all) => all?.filter((b) => b.id !== id));
    if (now.current.board?.id === id) set(undefined);
  };
  /** The board as others left it. Edits still on their way are newer than what this reads. */
  async function reload() {
    const id = now.current.board?.id;
    if (!id || sent.current.open) return;
    try {
      const d = await api("/" + id);
      if (offline.current) E("");
      offline.current = false;
      const mine = now.current.board;
      // An edit made while this read was on its way is newer than what it found.
      if (!sent.current.open && mine?.id === id && d.board.version >= mine.version) set(d.board);
    } catch (e: any) {
      offline.current = true;
      gone(id, e);
      E(e.message);
    }
  }
  /** Send one edit after those before it. */
  function send(path: string, method: string, body?: any, early?: (b: Saved) => Saved) {
    E("");
    if (early && now.current.board) set(early(now.current.board));
    sent.current.open++;
    const job = sent.current.last.then(() => api(path, method, body));
    sent.current.last = job.catch(() => {});
    return job.then(
      (d) => {
        sent.current.open--;
        // The reader may have opened another board while this edit was on its way.
        if (d.board && now.current.board?.id !== d.board.id) count(d.board);
        else if (d.board && !sent.current.open) set(d.board);
        return d;
      },
      async (e) => {
        sent.current.open--;
        await reload();
        offline.current = false;
        if (e.revision) V((all) => [...all, subject.current]);
        E(e.message);
      },
    );
  }
  const edit = (body: any, early?: (b: Saved) => Saved) => send("/" + now.current.board!.id, "PATCH", body, early);
  async function one(tile: Tile) {
    const id = now.current.board?.id;
    if (!id || now.current.runs[tile.id]?.busy) return;
    keep(tile.id, { busy: true });
    try {
      keep(tile.id, { error: undefined, ...(await run(id, tile)), at: Date.now(), busy: false });
    } catch (e: any) {
      // Without a connection the last numbers and their time still stand. A refused query has no number to show.
      const offline = e instanceof TypeError || /^Could not load/.test(e.message);
      keep(tile.id, {
        at: Date.now(),
        busy: false,
        error: offline ? "The connection failed, so this did not run again." : e.message,
        ...(offline ? {} : { a: undefined, ran: undefined }),
      });
    }
  }
  /** Run what is due, four at a time. */
  async function refresh(all = false) {
    await reload();
    const due = (now.current.board?.tiles || []).filter((t) => all || Date.now() - (now.current.runs[t.id]?.at || 0) >= EVERY);
    const next = async (): Promise<void> => {
      const tile = due.shift();
      if (tile) return one(tile).then(next);
    };
    await Promise.all([next(), next(), next(), next()]);
  }
  useEffect(() => {
    if (!on) return;
    opening.current = (async () => {
      const linked = params().get("board") || undefined;
      try {
        const { boards } = await api();
        L(boards);
        const before = recall();
        const id = linked || (boards.some((b: any) => b.id === before) ? before : boards[0]?.id);
        if (id) await load(id);
      } catch (e: any) {
        E(e.message);
      }
    })();
  }, [on]);
  const ids = board?.tiles.map((t) => t.id).join();
  useEffect(() => {
    if (!showing || !ids) return;
    void refresh();
    const due = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = setInterval(due, 60000);
    document.addEventListener("visibilitychange", due);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", due);
    };
  }, [showing, board?.id, ids]);
  const create = async (title: string, item?: any) => {
    const d = await send("", "POST", { title, ...(item && { tile: item }) });
    if (!d) return;
    L((all) => [...(all || []), { id: d.board.id, title, tiles: d.board.tiles.length }]);
    wanted.current = d.board.id;
    set(d.board);
    last(d.board.id);
    return d;
  };
  const tiles = (f: (t: Tile[]) => Tile[]) => (b: Saved) => ({ ...b, tiles: f(b.tiles) });
  const remove = (tile: Tile, { id, title }: Saved = now.current.board!) => {
    void send("/" + id, "PATCH", { op: "remove", id: tile.id }, tiles((all) => all.filter((t) => t.id !== tile.id)));
    N({
      text: "Removed from " + title,
      // The notice can outlive the board it is about.
      undo: () => void send("/" + id, "PATCH", { op: "restore", id: tile.id }),
    });
  };
  /** Whether a first board may be made. Boards that did not load, or that nobody chose from, are no reason for another. */
  async function none() {
    try {
      const { boards } = await api();
      L(boards);
      if (boards.length) N({ text: "Choose a board, then add this answer." });
      return !boards.length;
    } catch (e: any) {
      E(e.message);
      N({ text: "This answer was not added." });
    }
  }
  const twins = (x: Item, key: (dataset: string, s: any) => string) => {
    const mine = key(x.a.dataset, sourceOf(x));
    return (board?.tiles || []).filter((t) => key(t.dataset, t.source) === mine);
  };
  const outdated = (x: Item) => twins(x, asking).filter((t) => t.stale);
  return {
    list,
    board,
    runs,
    error,
    notice,
    adding,
    settle: () => N(undefined),
    say: (text: string) => N({ text }),
    open,
    refresh,
    one,
    /** Whether a generated answer is from before the newest definitions. It has to be asked again before it is added. */
    old: ({ a }: Item) => !!a.results && !!a.plan.queries[0].sql && (a.changed?.length > 0 || refused.includes(a.id)),
    /** Whether the board has this answer. "stale" is an earlier answer to its question, which adding it brings up to date. */
    has: (x: Item, form: Form) => (outdated(x).length ? "stale" : twins(x, identity).some((t) => t.form === form)),
    async add(x: Item, form: Form) {
      A(true);
      subject.current = x.a.id;
      const tile = { dataset: x.a.dataset, title: x.title.trim().slice(0, 200), form, w: 3, source: sourceOf(x), definitions: x.definitions, revision: x.a.changed?.length ? undefined : x.a.revision };
      await opening.current;
      if (!now.current.board && !(await none())) return A(false);
      const old = outdated(x);
      if (old.length) {
        for (const { id } of old) {
          const d = await edit({ op: "replace", id, tile });
          if (!d) break;
          keep(id, { at: 0, ran: x.a.cached || Date.now(), a: x.a, c: x.c, match: x.match, changed: [], error: undefined });
          if (id === old.at(-1)!.id) N({ text: "Updated on " + d.board.title });
        }
        return A(false);
      }
      const d = now.current.board ? await edit({ op: "add", tile }) : await create("Board 1", tile);
      A(false);
      if (!d) return N({ text: "This answer was not added." });
      // The small picture can show it now. The board still runs it when it opens.
      keep(d.added, { at: 0, ran: x.a.cached || Date.now(), a: x.a, c: x.c, match: x.match, changed: [] });
      const added = d.board.tiles.find((t: Tile) => t.id === d.added);
      N({ text: "Added to " + d.board.title, undo: added && (() => remove(added, d.board)) });
    },
    remove,
    set: (tile: Tile, next: { form?: Form; w?: Tile["w"] }) =>
      void edit({ op: "set", id: tile.id, ...next }, tiles((all) => all.map((t) => (t.id === tile.id ? { ...t, ...next } : t)))),
    /** Put a tile where the one at `to` is now. */
    move(tile: Tile, to: number) {
      const rest = now.current.board!.tiles.filter((t) => t.id !== tile.id);
      const before = rest[to]?.id;
      void edit({ op: "move", id: tile.id, before }, tiles(() => [...rest.slice(0, to), tile, ...rest.slice(to)]));
    },
    async accept(tile: Tile) {
      if (!(await edit({ op: "accept", id: tile.id, definitions: runs[tile.id].definitions }))) return;
      const next = now.current.board?.tiles.find((t) => t.id === tile.id);
      if (next) await one(next);
    },
    create: (title: string) => create(title),
    rename: (title: string) => edit({ op: "rename", title }, (b) => ({ ...b, title })),
    async drop() {
      const { id } = now.current.board!;
      if (!(await send("/" + id, "DELETE"))) return;
      const rest = (list || []).filter((b) => b.id !== id);
      L(rest);
      set(undefined);
      if (rest[0]) return open(rest[0].id);
      // No board is left for the address to name.
      history.replaceState(null, "", "?dataset=" + (params().get("dataset") || "delivery") + "#board");
    },
  };
}
export type Boards = ReturnType<typeof useBoards>;
