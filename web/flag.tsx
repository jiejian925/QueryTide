import { useState } from "react";
import { Flag } from "lucide-react";
import { Dialog } from "./frame";
import { reasons } from "./reviewed.mjs";

/** Lets anyone say that a generated or reviewed answer is wrong. The site keeps its own copy of the answer. */
export function FlagAnswer({ a }: { a: any }) {
  const [open, O] = useState(false);
  const [sent, S] = useState(false);
  const [busy, B] = useState(false);
  const [error, E] = useState("");
  async function send(form: FormData) {
    B(true);
    E("");
    try {
      const r = await fetch("/flag", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-QueryTide": "studio" },
        body: JSON.stringify({
          dataset: a.dataset,
          question: a.question,
          previous: a.previous,
          model: a.answered_by?.model,
          review: !!a.review,
          sql: a.plan.queries.map((q: any) => q.sql),
          reason: form.get("reason"),
          note: form.get("note"),
        }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok)
        throw Error(
          (body.detail || "Your answer could not be flagged. Try again.") +
            (body.reset ? " That is after " + new Date(body.reset).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) + "." : ""),
        );
      S(true);
    } catch (e: any) {
      E(e.message);
    } finally {
      B(false);
    }
  }
  return (
    <>
      <button type="button" className="link flag" disabled={sent && !open} onClick={() => O(true)}>
        <Flag />
        {sent ? "Flagged" : "Flag this answer"}
      </button>
      {open && (
        <Dialog title={sent ? "Thank you" : "Flag this answer"} locked={busy} onClose={() => O(false)}>
          {sent ? (
            <p role="status">The site owner will check this answer.</p>
          ) : (
            <form
              className="fields"
              onSubmit={(e) => {
                e.preventDefault();
                void send(new FormData(e.currentTarget));
              }}
            >
              <fieldset>
                <legend>What is wrong?</legend>
                {Object.entries(reasons).map(([k, text]) => (
                  <label key={k}>
                    <input type="radio" name="reason" value={k} required />
                    {text}
                  </label>
                ))}
              </fieldset>
              <label>
                Note, if it helps
                <textarea name="note" maxLength={300} rows={3} />
              </label>
              <p>Your question, this answer and your note go to the site owner. Leave out personal details.</p>
              {error && <p role="alert">{error}</p>}
              <button type="submit" className="primary" disabled={busy}>
                {busy ? "Sending…" : "Send"}
              </button>
            </form>
          )}
        </Dialog>
      )}
    </>
  );
}
