import { useEffect, useRef, useState } from "react";

/*
 * A chat is a first question with its follow-ups and their answers. The hosted edition keeps the chats in this browser and
 * never sends them to the server. The AI still gets only the answer that a question follows.
 */
export type Turn = {
  a: any;
  at: number;
  /** The turn it follows, by its place in the chat. The first question follows none. */
  after?: number;
  /** Made by changing an answer on the page. Such a turn offers a way back. */
  step?: boolean;
};
export type Chat = { id: string; dataset: string; at: number; turns: Turn[] };
/** A chat and the turn that is open in it. */
export type Open = { chat: Chat; at: number };

const equal = (x: any, y: any) => JSON.stringify(x || null) === JSON.stringify(y || null);
/** How an answer came about: by a change on the page, or by asking the open question once more. */
export type How = { step?: boolean; again?: boolean };
/** Put an answer into the chat, after the turn that was open. Without one it starts a chat. */
export function join(open: Open | undefined, dataset: string, a: any, { step, again }: How = {}): Open {
  const now = Date.now();
  if (!open) return { chat: { id: crypto.randomUUID(), dataset, at: now, turns: [{ a, at: now, step }] }, at: 0 };
  const { chat, at } = open;
  const { turns } = chat;
  const from = turns[at];
  const renewed = again && a.question === from.a.question && equal(a.previous, from.a.previous);
  // Words changed back on the page return to their turn, which keeps the reader's own question. An answer asked again replaces its turn, unless others came after it.
  const found = step && !a.results
    ? turns.findIndex((t) => !t.a.results && equal([t.a.plan, t.a.analysis], [a.plan, a.analysis]))
    : renewed && at === turns.length - 1 ? at : -1;
  if (found >= 0)
    return { chat: { ...chat, at: now, turns: turns.map((t, i) => (i === found ? { ...t, a: { ...a, question: t.a.question }, at: now } : t)) }, at: found };
  return { chat: { ...chat, at: now, turns: [...turns, { a, at: now, after: renewed ? from.after : at, step }] }, at: turns.length };
}
/** The first question. A reply to the AI's own question means little by itself, so the question before it is named. */
export const titleOf = ({ turns: [{ a }] }: Chat): string => (a.previous?.clarification && a.previous.question) || a.question;

export const KEPT = 30;
const wait = <T>(r: IDBRequest<T>) =>
  new Promise<T>((ok, no) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
let opened: Promise<IDBDatabase> | undefined;
function store(): Promise<IDBDatabase> {
  return (opened ??= (async () => {
    const r = indexedDB.open("querytide", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("chats", { keyPath: "id" }).createIndex("dataset", "dataset");
    return wait(r);
  })().catch((e) => {
    opened = undefined;
    throw e;
  }));
}
const chatsIn = async (mode: IDBTransactionMode) => (await store()).transaction("chats", mode).objectStore("chats");
/** Only a finished transaction is on the disk. */
const done = (s: IDBObjectStore) =>
  new Promise<void>((ok, no) => {
    s.transaction.oncomplete = () => ok();
    s.transaction.onabort = () => no(s.transaction.error);
  });
/** Tells the other tabs that the chats of a dataset are gone. */
const news = "querytide.chats";
const byTime = (x: Chat, y: Chat) => y.at - x.at;
const read = async (dataset: string) =>
  (await wait<Chat[]>((await chatsIn("readonly")).index("dataset").getAll(dataset))).sort(byTime);

export type Chats = ReturnType<typeof useChats>;
/** The chats of one dataset, newest first, and the one on the page. `keep` saves them in this browser. */
export function useChats(dataset: string, keep: boolean) {
  const [all, S] = useState<Chat[]>([]);
  const [open, O] = useState<Open>();
  /** False when this browser refuses to store. New chats then last until the page closes. */
  const [kept, K] = useState(keep);
  const load = async () => {
    if (!keep) return;
    try {
      const saved = await read(dataset);
      S((mine) => [...mine.filter((x) => !saved.some((y) => y.id === x.id && y.at >= x.at)), ...saved.filter((y) => !mine.some((x) => x.id === y.id && x.at > y.at))].sort(byTime).slice(0, KEPT));
    } catch {
      K(false);
    }
  };
  /** When the chats were last cleared, here or in another tab. An answer still on its way starts a chat of its own then. */
  const cleared = useRef(0);
  const empty = () => {
    cleared.current = Date.now();
    S([]);
    O(undefined);
  };
  useEffect(() => {
    void load();
    if (!keep) return;
    const channel = new BroadcastChannel(news);
    channel.onmessage = (e) => e.data === dataset && empty();
    return () => channel.close();
  }, []);
  /** `base` is when the chat was last saved, as this page knows it. */
  async function save(chat: Chat, base?: number) {
    if (!keep) return;
    try {
      const s = await chatsIn("readwrite");
      const finished = done(s);
      finished.catch(() => {});
      const stored = await wait<Chat | undefined>(s.get(chat.id));
      // Another tab has gone on with this chat. Both ways stay, each as a chat of its own.
      if (stored && stored.at > (base ?? 0)) {
        const own = { ...chat, id: crypto.randomUUID() };
        s.put(own);
        O((x) => (x?.chat === chat ? { ...x, chat: own } : x));
        S((x) => [own, stored, ...x.filter((y) => y.id !== chat.id)].sort(byTime).slice(0, KEPT));
      } else s.put(chat);
      const all = await wait<Chat[]>(s.index("dataset").getAll(dataset));
      for (const x of all.sort(byTime).slice(KEPT)) s.delete(x.id);
      await finished;
      K(true);
    } catch {
      K(false);
    }
  }
  return {
    all,
    open,
    kept,
    /** The open answer, or none before the first question. */
    a: open?.chat.turns[open.at].a,
    /** Reads what other tabs saved. */
    load,
    show: (chat: Chat, at = chat.turns.length - 1) => O({ chat, at }),
    /** An answer from a board. It is in the history once a question follows it. */
    bring: (a: any) => O(join(undefined, dataset, a)),
    leave: () => O(undefined),
    /** `into` is what was open when the question was asked. */
    add(into: Open | undefined, a: any, how?: How) {
      if (into && into.chat.at <= cleared.current) into = undefined;
      const next = join(into, dataset, a, how);
      O(next);
      S((x) => [next.chat, ...x.filter((y) => y.id !== next.chat.id)].slice(0, KEPT));
      void save(next.chat, into?.chat.at);
    },
    async clear() {
      // Where the browser stores nothing, only the chats of this page are left to clear.
      if (keep && (await store().catch(() => undefined))) {
        const s = await chatsIn("readwrite");
        const finished = done(s);
        finished.catch(() => {});
        for (const id of await wait(s.index("dataset").getAllKeys(dataset))) s.delete(id);
        await finished;
        const channel = new BroadcastChannel(news);
        channel.postMessage(dataset);
        channel.close();
      }
      empty();
    },
  };
}
