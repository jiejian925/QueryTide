import { useEffect, useRef, useState } from "react";
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
} from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import {
  syntaxHighlighting,
  HighlightStyle,
  bracketMatching,
} from "@codemirror/language";
import { yaml } from "@codemirror/lang-yaml";
import { markdown } from "@codemirror/lang-markdown";
import { tags } from "@lezer/highlight";
import {
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  FileCode2,
  FileText,
  CheckCircle2,
  ArrowUpFromLine,
  ArrowDownToLine,
  Plus,
  Play,
  History,
  ShieldCheck,
  CodeXml,
  X,
  ArrowUpRight,
  RefreshCw,
  Settings2,
  FlaskConical,
  LockKeyhole,
  Split,
  ChevronRight,
  AlertCircle,
  Database,
} from "lucide-react";
import { Grid } from "./charts";

type Files = Record<string, string>;
const projects: Record<string, string> = {
  delivery: "Delivery orders",
  flights: "NYC flights",
  racing: "Formula 1",
};
const style = HighlightStyle.define([
  {
    tag: [
      tags.propertyName,
      tags.attributeName,
      tags.definition(tags.propertyName),
    ],
    color: "#81e7cd",
    fontWeight: "600",
  },
  { tag: [tags.string, tags.literal], color: "#f5d99b" },
  { tag: [tags.number, tags.bool, tags.keyword], color: "#c9afff" },
  { tag: tags.comment, color: "#94a9ab", fontStyle: "italic" },
  { tag: [tags.punctuation, tags.operator], color: "#8babae" },
  { tag: tags.heading, color: "#85e5c9", fontWeight: "bold" },
]);
export function Editor({
  file,
  value,
  locked,
  onChange,
}: {
  file: string;
  value: string;
  locked: boolean;
  onChange: (v: string) => void;
}) {
  const node = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const view = new EditorView({
      parent: node.current!,
      doc: value,
      extensions: [
        lineNumbers(),
        history(),
        drawSelection(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        bracketMatching(),
        EditorView.lineWrapping,
        file.endsWith(".md") ? markdown() : yaml(),
        syntaxHighlighting(style),
        keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap]),
        EditorView.contentAttributes.of({ "aria-label": "Model editor" }),
        EditorState.readOnly.of(locked),
        EditorView.editable.of(!locked),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) onChange(u.state.doc.toString());
        }),
        EditorView.theme(
          {
            "&": { height: "100%", background: "#10292e", color: "#e4f1f1" },
            ".cm-content": { padding: "18px 0", caretColor: "#91ffce" },
            ".cm-scroller": {
              fontFamily: "'SFMono-Regular', Consolas, monospace",
              fontSize: "13px",
              lineHeight: "1.85",
              overflow: "auto",
            },
            ".cm-line": { padding: "0 16px" },
            ".cm-gutters": {
              color: "#709092",
              background: "#10292e",
              border: "0",
            },
            ".cm-lineNumbers .cm-gutterElement": { padding: "0 10px 0 14px" },
            ".cm-activeLine,.cm-activeLineGutter": { background: "#1b393e" },
            "&.cm-focused .cm-selectionBackground,.cm-selectionBackground": {
              background: "#35565a",
            },
            ".cm-cursor": { borderLeftColor: "#8dffd9" },
          },
          { dark: true },
        ),
      ],
    });
    return () => view.destroy();
  }, [file, locked]);
  return <div className="codepad" ref={node} />;
}
export function Patch({ text }: { text: string }) {
  return (
    <pre className="patch">
      {text
        ? text.split("\n").map((line, i) => (
            <span
              key={i}
              className={
                line[0] === "+"
                  ? "add"
                  : line[0] === "-"
                    ? "sub"
                    : line.startsWith("@@")
                      ? "hunk"
                      : ""
              }
            >
              {line + "\n"}
            </span>
          ))
        : "No differences from production."}
    </pre>
  );
}
function Fox() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#ed522c" d="M1 17 6 2l4 10h12l4-10 5 15-15 13Z" />
      <path d="M1 17 10 12l6 18 6-18 9 5-15 13Z" fill="#fc9731" />
      <path fill="#de4026" d="M10 12h12l-6 18Z" />
    </svg>
  );
}
export default function Studio({ db }: { db: string }) {
  const [s, S] = useState<any>(),
    [files, F] = useState<Files>({}),
    [file, I] = useState(db + ".yml"),
    [modal, M] = useState(""),
    [busy, B] = useState(""),
    [err, E] = useState(""),
    [note, N] = useState(""),
    [preview, V] = useState<any>(),
    [mode, T] = useState("Editor"),
    [counter, C] = useState(0),
    [next, J] = useState(""),
    [message, G] = useState(""),
    [pid, D] = useState(""),
    [ci, Y] = useState(false),
    [release, R] = useState<any>(),
    [remotes, W] = useState<string[]>([]),
    [review, H] = useState<any>(),
    [sql, Q] = useState(false);
  const token = useRef<HTMLInputElement>(null);
  const changes = Object.keys(files).filter(
    (key) => files[key] !== s?.files[key],
  );
  const dirty = changes.length > 0,
    main = s?.branch === "main",
    linked = !(window as any).querytide && !!s?.remote;
  const key = (branch: string, sha: string) =>
    "qt:" + db + ":" + branch + ":" + sha;
  const dialog = (m: string) => {
    M(m);
    E("");
    J("");
    Y(false);
    R(null);
    D(String(s?.remote?.id || ""));
  };
  function draft(data: Files) {
    F(data);
    V(null);
    N("");
    E("");
    const save = key(s.branch, s.head);
    if (Object.keys(data).some((k) => data[k] !== s.files[k]))
      sessionStorage.setItem(save, JSON.stringify(data));
    else sessionStorage.removeItem(save);
  }
  async function call(action: string, body: any = {}, success = "") {
    if (busy) return;
    B(action);
    E("");
    N("");
    try {
      const options = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-QueryTide": "studio",
        },
        body: JSON.stringify({
          action,
          branch: s?.branch || "main",
          head: s?.head || "",
          main: s?.main || "",
          ...body,
        }),
      };
      const cloud = (window as any).querytide;
      let d: any;
      if (cloud) d = await cloud.studio(db, JSON.parse(options.body));
      else {
        const r = await fetch("/studio/" + db, options);
        d = await r.json();
        if (!r.ok) throw Error(d.detail || "Request failed");
      }
      if (action === "diff") {
        V(d);
        T("Diff");
      } else if (action === "preview") {
        V(d);
        Q(false);
        if (mode === "Diff") T("Diff");
        else T("Preview");
      } else if (action === "inspect_release") {
        R(d);
        M("Review release");
      } else if (action === "restore") {
        draft(d.files);
        C((x) => x + 1);
        M("");
        T("Editor");
      } else if (action === "list_remote") {
        W(d.remote_branches);
      } else {
        if (action === "commit")
          sessionStorage.removeItem(key(s.branch, s.head));
        if (action === "commit" || d.branch !== s?.branch) G("");
        S(d);
        const saved = sessionStorage.getItem(key(d.branch, d.head));
        F(saved ? JSON.parse(saved) : d.files);
        H(d.review);
        V(null);
        C((x) => x + 1);
        M("");
        T("Editor");
        if (action === "publish" || action === "release") {
          window.history.replaceState(
            null,
            "",
            "?dataset=" + db + "#dashboard",
          );
          location.reload();
          return;
        }
      }
      N(success);
    } catch (e: any) {
      E(e.message || "Request failed");
    } finally {
      B("");
    }
  }
  useEffect(() => {
    call("open");
  }, []);
  useEffect(() => {
    function esc(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy) M("");
    }
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [busy]);
  const feedback =
    busy || err || note ? (
      <div className={"feedback " + (err ? "bad" : "")} role="status">
        {err ? <AlertCircle /> : busy ? <RefreshCw /> : <CheckCircle2 />}
        {busy ? "Working…" : err || note}
      </div>
    ) : null;
  if (!s)
    return (
      <div className="studio">
        {feedback}
        <button onClick={() => call("open")}>Reload project</button>
      </div>
    );
  const diff = preview?.diff ?? s.diff,
    checked = !!preview?.result;
  const canPush = !main && !dirty && linked && !s.behind && s.credential;
  const synced = s.tracked?.local === s.head;
  const openGit = () => (window as any).querytide ? (location.hash="admin") : dialog("GitLab connection");
  const branchSelect = (
    <select
      aria-label="Branch"
      disabled={!!busy}
      value={s.branch}
      onChange={(e) => call("open", { branch: e.target.value })}
    >
      {s.branches.map((b: string) => (
        <option key={b}>{b}</option>
      ))}
    </select>
  );
  const create = () => dialog("Create branch");
  const live = linked
    ? () => call("inspect_release")
    : () => dialog("Publish to workspace");
  const validate = () =>
    call("preview", { files }, "Checks passed · preview ran on read-only data");
  return (
    <div className="studio">
      <div className="mast spread">
        <div>
          <div className="kicker">
            <CodeXml />
            QueryTide / Developer
          </div>
          <h1>Model Studio</h1>
        </div>
        <div className="row controls">
          <button className="outline" onClick={openGit}>
            <Fox />
            {linked ? s.remote.path : "Connect GitLab"}
          </button>
          <button className="primary" disabled={!!busy} onClick={validate}>
            <Play />
            Validate & preview
          </button>
        </div>
      </div>
      <div className="workbench">
        <div className="tree">
          <div className="kicker">Projects</div>
          {Object.entries(projects).map(([slug, label]) => (
            <button
              className={slug === db ? "chosen" : ""}
              key={slug}
              disabled={!!busy}
              onClick={() => {
                location.href = "?dataset=" + slug + "#studio";
              }}
            >
              <Database />
              <span>
                {label}
                <small>{slug === "flights" ? "SQLite" : "DuckDB"}</small>
              </span>
              {slug === db && <ChevronRight />}
            </button>
          ))}
          <div className="kicker">Model files</div>
          {Object.keys(files).map((k) => {
            const Icon = k.endsWith(".md")
              ? FileText
              : k === "preview.yml"
                ? FlaskConical
                : FileCode2;
            return (
              <button
                key={k}
                onClick={() => {
                  I(k);
                  T("Editor");
                }}
                className={file === k ? "chosen" : ""}
              >
                <Icon />
                {k}
                {changes.includes(k) && <b>●</b>}
              </button>
            );
          })}
          <div className="kicker">Versions</div>
          <button onClick={() => dialog("Commit history")}>
            <History />
            History
          </button>
          <button onClick={() => call("open")} disabled={!!busy}>
            <RefreshCw />
            Refresh
          </button>
        </div>
        <div className="workspace">
          <div className="spread branchbar">
            <div className="row">
              <GitBranch />
              {branchSelect}
            </div>
            <button onClick={create} disabled={!!busy}>
              <Plus />
              New branch
            </button>
          </div>
          <div className="row filetabs">
            {["Editor", "Diff", "Preview"].map((label) => (
              <button
                key={label}
                aria-pressed={mode === label}
                disabled={!!busy}
                onClick={() =>
                  label === "Diff" && dirty && !preview
                    ? call("diff", { files })
                    : T(label)
                }
              >
                {label}
              </button>
            ))}
            <small>
              {main
                ? "Read only"
                : dirty
                  ? "Draft · this tab"
                  : s.head.slice(0, 8)}
            </small>
          </div>
          {mode === "Editor" && (
            <>
              <div className="fileline spread">
                <span>{file}</span>
                <span>{file.endsWith("md") ? "Markdown" : "YAML"}</span>
              </div>
              <Editor
                key={counter + ":" + file}
                file={file}
                value={files[file]}
                locked={main || !!busy}
                onChange={(v) => draft({ ...files, [file]: v })}
              />
            </>
          )}
          {mode === "Diff" &&
            (dirty && !preview ? (
              <div className="empty">
                <Split />
                Compare the current draft with main.
                <button onClick={() => call("diff", { files })}>
                  Compare changes
                </button>
              </div>
            ) : (
              <Patch text={diff} />
            ))}
          {mode === "Preview" &&
            (checked ? (
              <div className="preview">
                <div className="spread">
                  <strong>{preview.result.rows.length} groups</strong>
                  <button onClick={() => Q(!sql)}>
                    <CodeXml />
                    {sql ? "Show rows" : "Show SQL"}
                  </button>
                </div>
                {sql ? (
                  <pre>
                    {preview.result.sql +
                      "\n\n" +
                      JSON.stringify(preview.result.parameters)}
                  </pre>
                ) : (
                  <Grid rows={preview.result.rows} />
                )}
                <p>
                  Preview uses this branch’s model and preview.yml. Production
                  is unchanged.
                </p>
              </div>
            ) : (
              <div className="empty">
                <FlaskConical />
                Run the preview plan against {projects[db]}.
                <button onClick={validate}>Run checks</button>
              </div>
            ))}
          <div className="statusline row">
            {main ? <LockKeyhole /> : <GitCommitHorizontal />}
            {main
              ? "Production · create a branch to edit"
              : changes.length +
                (changes.length === 1 ? " changed file" : " changed files")}
            <span>{files[file].split("\n").length - 1} lines</span>
          </div>
          {feedback}
        </div>
        <div className="rail">
          <div className="spread">
            <h2>Source control</h2>
            <button aria-label="GitLab settings" onClick={openGit}>
              <Settings2 />
            </button>
          </div>
          <div className="gitstate">
            <div className="row">
              <Fox />
              {linked ? s.remote.path : "Workspace history"}
            </div>
            <small>
              {linked
                ? "Target · " + s.remote.default
                : "Independent project history"}
            </small>
          </div>
          {s.behind && (
            <p className="warn">
              Main has advanced. Start a new branch from main before publishing.
            </p>
          )}
          <div className="kicker">01 · Develop</div>
          {main ? (
            <>
              <p>Keep dashboards stable while you change the model.</p>
              <button className="primary" onClick={create}>
                <GitBranch />
                Create branch
              </button>
            </>
          ) : (
            <>
              <div className="row">
                {checked ? <CheckCircle2 /> : <GitCommitHorizontal />}
                {checked
                  ? "Checks passed"
                  : dirty
                    ? "Uncommitted changes"
                    : "Working tree clean"}
              </div>
              <input
                aria-label="Commit message"
                maxLength={140}
                placeholder="Describe your change"
                value={message}
                onChange={(e) => G(e.target.value)}
              />
              <button
                className="primary"
                disabled={!dirty || !message.trim() || !!busy}
                onClick={() =>
                  call("commit", { files, message }, "Validated and committed")
                }
              >
                <GitCommitHorizontal />
                Commit changes
              </button>
              {dirty && (
                <button onClick={() => dialog("Discard draft")}>
                  Discard draft
                </button>
              )}
            </>
          )}
          <div className="kicker">02 · Review</div>
          {!linked ? (
            <button className="outline" onClick={openGit}>
              <Fox />
              Connect GitLab
            </button>
          ) : (
            <>
              {!s.credential && (
                <button onClick={openGit}>Reconnect token</button>
              )}
              <button
                className="outline"
                disabled={!s.credential || dirty || !!busy}
                onClick={() => {
                  dialog("Pull branch");
                  W([]);
                  call("list_remote");
                }}
              >
                <ArrowDownToLine />
                Pull from GitLab
              </button>
              <button
                className="outline"
                disabled={!canPush || !!busy}
                onClick={() => dialog("Push branch")}
              >
                <ArrowUpFromLine />
                Push branch
              </button>
              <button
                disabled={!canPush || !synced || !!busy}
                onClick={() => dialog("Merge request")}
              >
                <GitPullRequest />
                Open merge request
              </button>
              <button
                disabled={!canPush || !synced || !!busy}
                onClick={() => call("status")}
              >
                <RefreshCw />
                Check pipeline
              </button>
              {review && (
                <div className="gitstate">
                  {review.mr && (
                    <a target="_blank" rel="noreferrer" href={review.mr}>
                      View merge request <ArrowUpRight />
                    </a>
                  )}
                  <a
                    href={review.pipeline.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Pipeline · {review.pipeline.status}
                  </a>
                </div>
              )}
            </>
          )}
          <div className="kicker">03 · Release</div>
          <button
            className="outline"
            disabled={
              !!busy ||
              dirty ||
              (linked ? !s.credential : main || s.behind || s.head === s.main)
            }
            onClick={live}
          >
            <ShieldCheck />
            {linked ? "Check default branch" : "Publish to workspace"}
          </button>
          <small>
            {linked
              ? "Requires a passing querytide_model job on the default branch."
              : "Workspace releases require a validated fast-forward."}
          </small>
        </div>
      </div>
      {modal && (
        <div className="overlay">
          <div role="dialog" className="drawer">
            <div className="spread">
              <h2>{modal}</h2>
              <button
                disabled={!!busy}
                aria-label="Close"
                onClick={() => dialog("")}
              >
                <X />
              </button>
            </div>
            {modal === "Create branch" && (
              <>
                <p>
                  Branch from the committed version of <b>{s.branch}</b> (
                  {s.head.slice(0, 8)}). Uncommitted drafts remain on their
                  original branch in this tab.
                </p>
                <input
                  aria-label="New branch name"
                  autoFocus
                  value={next}
                  onChange={(e) => J(e.target.value)}
                  placeholder="feature/delivery-metrics"
                />
                <button
                  className="primary"
                  disabled={!next || !!busy}
                  onClick={() =>
                    call(
                      "create",
                      { new_branch: next },
                      "Development branch created",
                    )
                  }
                >
                  Create branch
                </button>
              </>
            )}
            {modal === "Commit history" &&
              s.history.map(([sha, date, subject]: string[]) => (
                <div className="rev" key={sha}>
                  <strong>{subject}</strong>
                  <small>
                    {date} · {sha.slice(0, 10)}
                  </small>
                  {!main && sha !== s.head && (
                    <button
                      disabled={dirty || !!busy}
                      onClick={() =>
                        call(
                          "restore",
                          { revision: sha },
                          "Revision loaded as a draft",
                        )
                      }
                    >
                      Restore as draft
                    </button>
                  )}
                </div>
              ))}
            {modal === "Discard draft" && (
              <>
                <p>
                  Replace this tab’s draft with the latest commit on {s.branch}?
                </p>
                <button
                  className="primary"
                  onClick={() => {
                    draft(s.files);
                    C((x) => x + 1);
                    dialog("");
                  }}
                >
                  Discard changes
                </button>
              </>
            )}
            {modal === "GitLab connection" && (
              <>
                <p>
                  Link {projects[db]} to an initialized project on{" "}
                  <b>{s.host}</b>. The app writes model files under{" "}
                  <code>querytide/{db}/</code> on feature branches.
                </p>
                <label>
                  Numeric GitLab project ID
                  <input
                    type="number"
                    min="1"
                    disabled={linked}
                    value={pid}
                    onChange={(e) => D(e.target.value)}
                  />
                </label>
                <label>
                  Project access token
                  <input
                    type="password"
                    ref={token}
                    autoComplete="off"
                    placeholder={
                      (window as any).querytide
                        ? "Paste a GitLab token"
                        : "Or set QUERYTIDE_" + db.toUpperCase() + "_TOKEN"
                    }
                  />
                </label>
                <small>
                  Use a project token with Developer access and api scope.
                  {(window as any).querytide
                    ? "The token stays in this tab’s memory and goes directly to GitLab. Reconnect after reload."
                    : "Tokens stay in server memory until disconnected or restarted."}
                </small>
                <button
                  className="primary"
                  disabled={!pid || !!busy}
                  onClick={() => {
                    const secret = token.current!.value.trim();
                    token.current!.value = "";
                    call(
                      "connect",
                      { project_id: Number(pid), token: secret || null },
                      "GitLab project connected",
                    );
                  }}
                >
                  Verify & connect
                </button>
                <a href="/studio/pipeline.yml" download>
                  Download CI job <ArrowDownToLine />
                </a>
                {linked && (
                  <button onClick={() => dialog("Disconnect project")}>
                    Disconnect project
                  </button>
                )}
              </>
            )}
            {modal === "Disconnect project" && (
              <>
                <p>
                  Remove the local project link and tracking information. Remote
                  branches remain unchanged. Workspace publishing will be
                  enabled again.
                </p>
                <button className="primary" onClick={() => call("disconnect")}>
                  Disconnect
                </button>
              </>
            )}
            {modal === "Pull branch" && (
              <>
                <p>
                  Import a remote branch or update your current synced branch.
                  Unsynced commits are protected.
                </p>
                <input
                  placeholder="feature/branch"
                  list="remote"
                  value={next}
                  onChange={(e) => J(e.target.value)}
                />
                <datalist id="remote">
                  {remotes.map((b) => (
                    <option key={b}>{b}</option>
                  ))}
                </datalist>
                {next === s.branch && !synced && (
                  <label className="row">
                    <input
                      type="checkbox"
                      checked={ci}
                      onChange={(e) => Y(e.target.checked)}
                    />{" "}
                    Back up my commits to recovery/{s.head.slice(0, 12)} and
                    import the remote model
                  </label>
                )}
                <button
                  className="primary"
                  disabled={!next || !!busy}
                  onClick={() =>
                    call(
                      "pull",
                      { new_branch: next === s.branch ? "" : next, backup: ci },
                      "GitLab model imported",
                    )
                  }
                >
                  Pull branch
                </button>
              </>
            )}
            {modal === "Push branch" && (
              <>
                <p>
                  Commit the {s.paths?.length || Object.keys(files).length}{" "}
                  model files from <b>{s.branch}</b> to the same branch in{" "}
                  {s.remote.path}. GitLab may run pipelines.
                </p>
                <Patch text={s.diff} />
                <label className="row">
                  <input
                    type="checkbox"
                    checked={ci}
                    onChange={(e) => Y(e.target.checked)}
                  />{" "}
                  Add .gitlab-ci.yml if absent
                </label>
                <a href="/studio/pipeline.yml">Review pipeline file</a>
                <button
                  className="primary"
                  disabled={!!busy}
                  onClick={() =>
                    call("push", { install_ci: ci }, "Committed to GitLab")
                  }
                >
                  Push to GitLab
                </button>
              </>
            )}
            {modal === "Merge request" && (
              <>
                <p>
                  Create or find the merge request from {s.branch} into{" "}
                  {s.remote.default} in {s.remote.path}. Approval and merge
                  happen in GitLab.
                </p>
                <button
                  className="primary"
                  disabled={!!busy}
                  onClick={() =>
                    call("review", {}, "Merge request ready for review")
                  }
                >
                  Continue
                </button>
              </>
            )}
            {(modal === "Publish to workspace" ||
              modal === "Review release") && (
              <>
                <p>
                  {release
                    ? "Successful pipeline · " + release.revision.slice(0, 10)
                    : s.branch + " → main"}{" "}
                  · {projects[db]}
                </p>
                <Patch text={release?.diff ?? s.diff} />
                <p>
                  Apply these definitions to the live dashboard in this
                  workspace?
                </p>
                <button
                  className="primary"
                  disabled={!!busy || !(release?.diff ?? s.diff)}
                  onClick={() =>
                    call(release ? "release" : "publish", {
                      revision: release?.revision,
                    })
                  }
                >
                  Publish to dashboard
                </button>
              </>
            )}
            {feedback}
          </div>
        </div>
      )}
    </div>
  );
}
