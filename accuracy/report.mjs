/**
 * The report of one AI run. Each entry of runs is one asked question, as ask() in run.mjs returns it.
 * calls holds the token usage of every provider call, empty when the provider sent none.
 */
export function summary(runs, calls, title) {
  const count = (f) => runs.filter(f).length, share = (n, of) => (of ? ((100 * n) / of).toFixed(1) + "%" : "none");
  const seconds = runs.map((r) => r.seconds).filter(Boolean).sort((a, b) => a - b);
  const tokens = (k) => calls.reduce((n, u) => n + (u[k] || 0), 0);
  const reviewed = runs.filter((r) => r.reviewed), answered = runs.filter((r) => r.outcome === "correct" && r.sql);
  return [
    "# " + title, "",
    "| Measure | Result |", "|---|---:|",
    "| Runs | " + runs.length + " |",
    "| Correct | " + share(count((r) => r.outcome === "correct"), runs.length) + " |",
    "| Wrong answer | " + share(count((r) => r.outcome === "wrong"), runs.length) + " |",
    "| Wrong and shown without a warning | " + count((r) => r.outcome === "wrong" && r.silent) + " of " + runs.length + " |",
    "| Right answers that ask to be checked | " + answered.filter((r) => r.warnings?.length).length + " of " + answered.length + " |",
    "| Declined an answerable question | " + share(count((r) => r.outcome === "declined"), runs.length) + " |",
    "| Error | " + share(count((r) => r.outcome === "error"), runs.length) + " |",
    "| Wrong with only reviewed formulas | " + reviewed.filter((r) => r.outcome === "wrong").length + " of " + reviewed.length + " |",
    "| Median time | " + (seconds[Math.floor(seconds.length / 2)] ?? 0).toFixed(1) + " s |",
    "| 95th percentile time | " + (seconds[Math.floor(seconds.length * 0.95)] ?? 0).toFixed(1) + " s |",
    "| AI calls | " + calls.length + " |",
    "| AI calls with no token count, so not in the next line | " + calls.filter((u) => u.prompt_tokens === undefined).length + " |",
    "| Tokens in and out | " + tokens("prompt_tokens") + " / " + tokens("completion_tokens") + " |", "",
    "| Questions | Correct | Wrong | Wrong without a warning | Declined | Error |", "|---|---:|---:|---:|---:|---:|",
    ...[
      ...["commerce", "delivery", "flights", "racing"].map((name) => [name, (r) => r.dataset === name]),
      ["With an answer in the data", (r) => r.answerable],
      ["Without one", (r) => !r.answerable],
    ].map(([name, part]) => {
      const n = (outcome) => count((r) => part(r) && r.outcome === outcome);
      return "| " + [name, n("correct"), n("wrong"), count((r) => part(r) && r.outcome === "wrong" && r.silent), n("declined"), n("error")].join(" | ") + " |";
    }), "",
    "Local database time is included, so these times differ from the hosted site.", "",
    ...runs.filter((r) => r.outcome !== "correct").map((r) => "- " + r.id + " " + r.outcome + (r.detail ? ": " + r.detail : "") + (r.warnings?.length ? " Warned: " + r.warnings.join(" ") : "")),
    ...answered.filter((r) => r.warnings?.length).map((r) => "- " + r.id + " right, but warned: " + r.warnings.join(" ")),
  ].join("\n");
}
