import { useSyncExternalStore } from "react";
/** The two models of the question box. Every new visit starts on the first, and a choice lasts for this browser tab. */
export const models = [
  { id: "deepseek", name: "DeepSeek", tag: "Default", text: "Uses paid credit. OpenRouter steps in when it cannot answer." },
  { id: "free", name: "OpenRouter", tag: "Backup", text: "The strongest free model that is not busy. Its host may keep the question and train on it." },
] as const;
export type Model = (typeof models)[number]["id"];
export const nameOf = (id: Model) => models.find((m) => m.id === id)!.name;
let model: Model = "deepseek";
const listeners = new Set<() => void>();
try {
  const saved = sessionStorage.getItem("querytide.model");
  model = models.find((m) => m.id === saved)?.id || "deepseek";
} catch {
  // A browser that blocks storage still gets the default.
}
export function setModel(next: Model) {
  model = next;
  try {
    sessionStorage.setItem("querytide.model", next);
  } catch {
    // The choice then lasts until the page closes.
  }
  for (const f of listeners) f();
}
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
export const useModel = () =>
  useSyncExternalStore(
    subscribe,
    () => model,
    () => model,
  );
const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
/** Why the server says a model cannot be used now, for its place in the menu. */
export function why(state: any) {
  if (!state || state.available) return undefined;
  return state.reason === "used_up"
    ? "No free requests left today. It starts again at " + clock(state.reset) + "."
    : state.reason === "key"
      ? "Unavailable. Its key or spending limit needs attention."
      : "Unavailable right now.";
}
/** What the page says when a question got no answer. `body` is the server's reply. */
export function failure(body: any): { title?: string; text: string } {
  const text = String(body?.detail || "The query could not run.");
  const model = models.find((m) => m.id === body?.model);
  if (!model) return { text };
  const cost = body.quota?.admin
    ? ""
    : body.sent
      ? " Your question was sent, so it counts toward your 10."
      : " Your question was not sent and did not use your allowance.";
  const words: Record<string, [string, string]> = {
    used_up: [model.name + " has no free requests left today", "It starts again at " + clock(body.reset) + "."],
    busy: [model.name + " is busy", "Try again in a minute."],
    slow: [model.name + " took too long", "Try again, or ask a simpler question."],
    key: [model.name + " is unavailable", "Its key or spending limit needs attention."],
    unavailable: [model.name + " is unavailable", "Try again later."],
  };
  const [title, more] = words[body.reason] || [undefined, text];
  return { title, text: more + cost };
}
/** Whether the page may offer DeepSeek for something OpenRouter answered or failed at. Only a press then sends it there. */
export const offersDeepSeek = (from: unknown, account: any) =>
  from === "free" &&
  !!account?.models?.deepseek?.available &&
  !account.models.deepseek.backup &&
  !account.quota?.unavailable &&
  !account.quota?.blocked &&
  account.quota?.remaining !== 0;
/** The owner's menu entry, with how many answers wait. */
export const flaggedText = (waiting?: number) => "Flagged answers" + (waiting ? " (" + waiting + ")" : "");
