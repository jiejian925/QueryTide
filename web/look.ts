import { useSyncExternalStore } from "react";
/** The reader's theme and spacing. New visitors get the dark theme with comfortable spacing. */
export type Look = { theme: "dark" | "light"; density: "comfortable" | "compact" };
let look: Look = { theme: "dark", density: "comfortable" };
const listeners = new Set<() => void>();
const apply = () => {
  if (typeof document !== "undefined") Object.assign(document.documentElement.dataset, look);
};
try {
  const saved = JSON.parse(localStorage.getItem("querytide.look") || "{}");
  if (saved.theme === "light") look.theme = "light";
  if (saved.density === "compact") look.density = "compact";
} catch {
  // A browser that blocks storage still gets the defaults.
}
apply();
export function setLook(next: Partial<Look>) {
  look = { ...look, ...next };
  apply();
  try {
    localStorage.setItem("querytide.look", JSON.stringify(look));
  } catch {
    // The choice then lasts until the page closes.
  }
  for (const f of listeners) f();
}
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
export const useLook = () =>
  useSyncExternalStore(
    subscribe,
    () => look,
    () => look,
  );
