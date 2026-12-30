/** One step of the work on an answer, as the server or this page starts it. */
export type Step = {
  step: "asking" | "correcting" | "repairing" | "other" | "backup" | "running" | "first" | "renew";
  model?: string;
  /** The question went to the model twice at the same time. */
  twice?: boolean;
  /** Why the backup took over. */
  reason?: string;
};
const steps = "application/x-ndjson";
/** Ask the server for an answer. `tell` hears of every step as it starts. */
export async function requestPlan(asked: object, tell?: (step: Step) => void): Promise<{ ok: boolean; body: any }> {
  const r = await fetch("/plan", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-QueryTide": "studio", ...(tell && { Accept: steps }) },
    body: JSON.stringify(asked),
  });
  // A server that sends no steps, or an error from before it, is a plain reply.
  if (!r.body || !r.headers.get("content-type")?.startsWith(steps)) return { ok: r.ok, body: await r.json() };
  const reader = r.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      text += decoder.decode(value, { stream: !done });
      const lines = text.split("\n");
      text = lines.pop()!;
      for (const line of lines) {
        const x = JSON.parse(line);
        if (x.body) return { ok: x.status < 400, body: x.body };
        tell?.(x);
      }
      if (done) break;
    }
  } catch {
    // The connection broke, which reads the same as a reply that stops early.
  }
  throw Error("The connection was lost before the answer arrived. Try again.");
}
