import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { nameOf } from "./model";
import type { Step } from "./plan";
/** A step with the time at which it started. */
export type Started = Step & { at: number };
const stopped: Record<string, string> = { busy: "is busy", slow: "took too long" };
const plain = { now: "Preparing your answer", why: undefined, then: "Prepared your answer" };
/** What a step says while it runs, with a word of explanation, and what it says once the next one has started. */
export function wordsOf(s: Step): { now: string; why?: string; then: string } {
  const name = nameOf(s.model === "free" ? "free" : "deepseek");
  switch (s.step) {
    case "asking":
      return {
        now: name + " is writing the query",
        why: s.twice ? "It works on your question twice at once. The first answer that passes the checks is used." : undefined,
        then: "Asked " + name + " to write the query",
      };
    case "correcting":
      return {
        now: name + " is correcting the query",
        why: "The first query did not fully match your question.",
        then: "Asked " + name + " to correct the query",
      };
    case "repairing":
      return {
        now: name + " is trying again",
        why: "The last query could not be used.",
        then: "Asked " + name + " to try again",
      };
    case "other":
      return { now: "Waiting for the second answer", why: "The first query did not run.", then: "Waited for the second answer" };
    case "backup":
      return {
        now: "OpenRouter is writing the query",
        why: "DeepSeek " + (stopped[s.reason || ""] || "is unavailable") + ", so the free backup took over.",
        then: "Asked OpenRouter, the free backup",
      };
    // Another step follows these two only when the query failed.
    case "running":
      return { now: "Running the query on the data", then: "The query did not run" };
    case "first":
      return { now: "Running the first query instead", why: "The corrected one did not run.", then: "The first query did not run" };
    case "renew":
      return { now: "Asking for a new query", then: "Dropped the saved query" };
    // A page that was open before an update can hear of a step it does not know.
    default:
      return plain;
  }
}
/** The steps of the question at work. */
export function useSteps() {
  const [steps, S] = useState<Started[]>([]);
  return {
    steps,
    clear: () => S([]),
    add: (step: Step) => S((all) => (all.at(-1)?.step === step.step ? all : [...all, { ...step, at: Date.now() }])),
  };
}
const failed = new Set(["running", "first"]);
/** The work so far, from the server's own reports. It counts seconds, because nobody can know how many are left. */
export function Steps({ steps }: { steps: Started[] }) {
  const [opened] = useState(() => Date.now());
  const [now, N] = useState(opened);
  useEffect(() => {
    const timer = setInterval(() => N(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  return (
    <ol className="steps">
      {(steps.length ? steps : [undefined]).map((s, i) => {
        const next = steps[i + 1];
        const from = s?.at ?? opened;
        const { now: doing, why, then } = s ? wordsOf(s) : plain;
        return (
          <li key={i} aria-current={next ? undefined : "step"}>
            {!next ? <i /> : failed.has(s!.step) ? <X /> : <Check />}
            <b>{next ? then : doing}</b>
            {/* Inside a status region every second would be read aloud. */}
            <span aria-hidden="true">{Math.max(0, Math.floor(((next?.at ?? now) - from) / 1000))} s</span>
            {!next && why && <p>{why}</p>}
          </li>
        );
      })}
    </ol>
  );
}
