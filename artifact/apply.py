"""Turn a checkout of QueryTide into the artifact edition. Every replacement must match, so a changed source is noticed."""
import pathlib, re, sys
root = pathlib.Path(sys.argv[1])

def edit(name, *pairs):
    p = root / name
    t = p.read_text()
    for old, new, *n in pairs:
        want = n[0] if n else 1
        assert t.count(old) == want, f"{name}: {t.count(old)} matches for {old[:70]!r}"
        t = t.replace(old, new)
    p.write_text(t)

edit("web/records.ts",
     ('"/sql-wasm.wasm"', '"sql-wasm.wasm"', 2),
     ('"/warehouse/"+db', 'db+".warehouse.txt"'),
     ('"/"+db+".records.bin"', 'db+".records.txt"'),
     # Visitors on a public link get no binary downloads, so the packed tables travel as base64 text.
     ('  const bytes = await new Response(\n    new Response(packed).body!', '  const bytes = await new Response(\n    new Response(unpack(packed)).body!'),
     ("async function openRecords(", '''/** The gzip file inside its base64 text. */
export function unpack(text: ArrayBuffer) {
  const raw = atob(new TextDecoder().decode(text));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
async function openRecords('''),
     ('load("/" + db + ".schema.json")', 'load(db + ".schema.json")'),
     ("export async function execute(", """/** Start loading the full tables while the AI writes the query. */
export const warm = (db: string) =>
  void (cache[db + "-warehouse"] ??= openRecords(db, true).catch((e) => {
    delete cache[db + "-warehouse"];
    throw e;
  })).catch(() => {});
export async function execute("""))
edit("web/records-worker.ts",
     ('import { compare, execute }', 'import { compare, execute, warm }'),
     ("  try {\n", "  if (data.warm) return warm(data.warm);\n  try {\n"))
edit("web/browser.ts",
     ('import { definitionsOf, matching } from "./view";', 'import { definitionsOf, matching } from "./view";\nimport { unpack } from "./records";'),
     ('file("/" + db + ".bin")', 'file("/" + db + ".txt")'),
     ('      r.body!.pipeThrough(', '      new Response(unpack(await r.arrayBuffer())).body!.pipeThrough('),
     ('"/sql-wasm.wasm"', '"sql-wasm.wasm"'),
     ('new Worker("/records.js")', 'new Worker("records.js")'),
     ('  if (live && !custom) {\n', '  if (live && !custom) {\n    (runner ??= new Worker("records.js")).postMessage({ warm: db });\n'),
     ('model = "deepseek",', 'model = "claude",'))
edit("web/model.ts",
     ('{ id: "deepseek", name: "DeepSeek", tag: "Default", text: "Uses paid credit. OpenRouter steps in when it cannot answer." }',
      '{ id: "claude", name: "Claude", tag: "Default", text: "The balanced model. Uses your own Claude usage." }'),
     ('{ id: "free", name: "OpenRouter", tag: "Backup", text: "The strongest free model that is not busy. Its host may keep the question and train on it." }',
      '{ id: "deep", name: "Claude, deeper", tag: "Slower", text: "The most capable model your plan offers here. Uses more of your Claude usage." }'),
     ('let model: Model = "deepseek"', 'let model: Model = "claude"'),
     ('?.id || "deepseek"', '?.id || "claude"'),
     ('used_up: [model.name + " has no free requests left today", "It starts again at " + clock(body.reset) + "."]',
      'used_up: ["You reached your Claude usage limit", "Ask again once it resets. Examples and changes to an answer still work."],\n    signin: ["Your Claude session ended", "Sign in to Claude again, then reload this page."],\n    refused: ["Claude declined this question", "Ask about the data in other words."]'),
     ('busy: [model.name + " is busy", "Try again in a minute."]', 'busy: ["Too many questions at once", "Try again in a minute."]'),
     ('key: [model.name + " is unavailable", "Its key or spending limit needs attention."]',
      'key: ["Claude is not allowed to answer here", "Reload the page and allow it when Claude asks. Examples and changes to an answer still work."]'))
t = (root / "web/model.ts").read_text()
t, n = re.subn(r"  const cost = body\.quota\?\.admin.*?;\n", '  const cost = "";\n', t, flags=re.S)
assert n == 1
t, n = re.subn(r"/\*\* Whether the page may offer DeepSeek.*?(?=\n(?:/\*\*|export|const|function)(?! const offersDeepSeek)|\Z)", "", t, flags=re.S)
assert n == 1
if "offersDeepSeek" in t:
    t, n = re.subn(r"export const offersDeepSeek = .*?;\n", "", t, flags=re.S)
t += "\nexport const offersDeepSeek = (_from: unknown, _account: any) => false;\n"
(root / "web/model.ts").write_text(t)
edit("web/frame.tsx",
     (' + ", thinking High"', ""),
     ("        <i>High</i>\n", ""),
     ("          <p>\n            Thinking <b>High</b>\n          </p>\n", ""))
edit("web/answer.tsx",
     ("High thinking takes longer. <Waited />", "Writing the SQL and checking it against your question. <Waited />"),
     (' + ", " + a.answered_by.level + " thinking"', ""),
     ('{(a.answered_by || a.review) && <FlagAnswer key={a.id} a={a} />}', ""),
     ("""  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  link.download = file;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
""", """  // The frame of an artifact refuses a download by link. The viewer may ask the reader first, who can decline.
  void (window as any).claude
    ?.use("downloads")
    .then((d: any) => d?.save({ filename: file, data: new Blob([csv], { type: "text/csv" }) }))
    .catch(() => {});
"""),
     ('import { FlagAnswer } from "./flag";\n', ""))
# The viewer sets the theme on the root. A choice made in the menu still wins.
edit("web/look.ts",
     ('  if (saved.theme === "light") look.theme = "light";', '  look.theme = saved.theme || document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");'),
     ("export function setLook(", """new MutationObserver(() => {
  const theme = document.documentElement.dataset.theme;
  if ((theme !== "dark" && theme !== "light") || theme === look.theme) return;
  look = { ...look, theme };
  for (const f of listeners) f();
}).observe(document.documentElement, { attributeFilter: ["data-theme"] });
export function setLook("""))
# One page: no Studio, boards, flags or Commerce, which need the site's server and database.
edit("web/main.tsx",
     ('import { Commerce } from "./commerce";\n', ""),
     ('import { Queue } from "./queue";\n', ""),
     ('import Studio from "./studio";\n', ""),
     ('import { Workbench } from "./workbench";\n', ""),
     ('const picked = new URLSearchParams(location.search).get("dataset") || "delivery";\n', ""),
     ('const db = names.includes(picked) ? picked : "delivery";', 'const chosen = () => names.find((x) => "#" + x === location.hash) || "delivery";\nlet db = chosen();'),
     ('const datasets = cloud ? [...names, "commerce"] : names;', "const datasets = names;"),
     ("""  location.href = location.href.split(/[?#]/)[0] + "?dataset=" + x + (location.hash === "#board" ? "" : location.hash);\n""", "  location.hash = x;\n"),
     ("on: !!cloud, showing", "on: false, showing"),
     ('  const boards = !!cloud && (owner || tab === "board" || !!board.list?.length);', "  const boards = false;"),
     ("""    if (cloud && (tab === "board" || (tab === "dashboard" && startsOnBoard()))) remember(db, tab === "board", shared);\n""", ""),
     ("import { fromBoard, remember, startsOnBoard,", "import { startsOnBoard,"),
     ("""        if (cloud)
          try {
            const opened = await fromBoard(cloud.run);
            if (opened) show(opened);
          } catch (e: any) {
            M(e.message);
          }
""", ""),
     ('if (!cloud || (x !== "board" && !(x === "dashboard" && tab === "board"))) location.hash = x;', ""),
     ('    if (cloud && x === "studio") return void (location.hash = x);\n', ""),
     ("""        <main className="page">
          <Studio db={db} />
        </main>
""", "        <main className=\"page\" />\n"),
     ("""  const note = !cloud
    ? undefined
    : c?.admin
      ? "You can ask the AI without a limit."
      : (!live
          ? "The AI is off."
          : quota?.remaining === undefined
            ? "AI questions are limited."
            : quota.remaining + " of 10 AI questions left.") + " Examples are free.";""",
      """  const note = live
    ? "Typed questions use your own Claude usage. Examples use none."
    : "The AI is off. Examples still work.";"""),
     ('model: "deepseek" })', 'model: "deep" })'),
     ('        if (!pack) R(await (await fetch("/benchmark.json")).json());\n', ""),
     ('    { text: "Benchmarks", icon: FlaskConical, run: () => go("tests") },\n', ""),
     ('    ...(!pack && (!cloud || c?.admin) ? [{ text: "Developer", icon: CodeXml, run: () => go("studio") }] : []),\n', ""))
t = (root / "web/main.tsx").read_text()
a, b = t.index("  return (\n    <>\n      <p>\n        Typed questions go to the model"), t.index("function Root() {")
t = t[:a] + '''  return (
    <>
      <p>
        Claude reads your question, the table definitions and the answer before it, and writes the SQL. It never receives
        table rows. The query is checked and then runs in your browser. The first question asks for your permission, and
        each one counts toward your own Claude usage.
      </p>
      {choice(true, "Ask Claude", !c.live)}
      {choice(false, "Only explore")}
      <p>
        This edition holds Delivery, NYC flights and Formula 1. Flights: nycflights13, CC0 1.0. Formula 1: F1DB
        contributors, release v2026.23.0, CC BY 4.0, converted to SQLite. Delivery is synthetic.
      </p>
    </>
  );
}
function Root() {
  const [shown, R] = useState(db);
  useEffect(() => {
    const change = () => R((db = chosen()));
    addEventListener("hashchange", change);
    return () => removeEventListener("hashchange", change);
  }, []);
  return <App key={shown} />;
}
createRoot(document.getElementById("root")!).render(<Root />);
'''
(root / "web/main.tsx").write_text(t)
