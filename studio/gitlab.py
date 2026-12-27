"""GitLab v4 adapter. Sync allowlisted files, never upload the application repository."""

import os
from base64 import b64decode
from pathlib import Path
from textwrap import indent
from urllib.parse import quote, urlparse

import httpx
from fastapi import HTTPException

from .projects import branch_name, validate, write_json

HOST = os.getenv("QUERYTIDE_GITLAB_URL", "https://gitlab.com").rstrip("/")
TOKENS = {}
TRANSPORT = None


def ci_yaml():
    code = Path(__file__).with_name("checks.py").read_text()
    return (
        """# QueryTide project checks. No database or API keys needed.
querytide_model:
  image: python:3.12-slim
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
    - if: '$CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH'
    - if: '$CI_COMMIT_BRANCH && $CI_OPEN_MERGE_REQUESTS'
      when: never
    - if: '$CI_COMMIT_BRANCH'
  script:
    - python -m pip install --quiet PyYAML==6.0.3
    - |
      python - <<'PY'
"""
        + indent(code, "      ")
        + "      PY\n"
    )


def token_for(name):
    return TOKENS.get(name) or os.getenv("QUERYTIDE_" + name.upper() + "_TOKEN", "")


def conflict(msg):
    raise HTTPException(409, msg)


class GitLab:
    def __init__(self, project, config, token=None):
        self.project = project
        self.conf = config
        self.token = token or token_for(project.name)
        if not self.token:
            raise HTTPException(401, "Connect with a project token to continue.")
        url = urlparse(HOST)
        if (
            url.scheme != "https"
            or not url.hostname
            or url.username
            or url.query
            or url.fragment
        ):
            raise ValueError("Configure a trusted HTTPS GitLab host")
        if config["host"] != HOST:
            conflict("Configured GitLab host changed. Reconnect.")
        self.base = HOST + "/api/v4/projects/" + str(config["id"])
        self.prefix = "querytide/" + project.name + "/"

    def api(self, path="", *, params=None, body=None, optional=False):
        try:
            with httpx.Client(
                timeout=15, transport=TRANSPORT, follow_redirects=False
            ) as client:
                res = client.request(
                    "POST" if body is not None else "GET",
                    self.base + path,
                    params=params,
                    json=body,
                    headers={"PRIVATE-TOKEN": self.token},
                )
            if optional and res.status_code == 404:
                return None
            if res.status_code in (400, 409):
                conflict(
                    "GitLab rejected the change. Check branch permissions and refresh before retrying."
                )
            if not res.is_success:
                raise HTTPException(
                    502,
                    f"GitLab HTTP {res.status_code}. Check project ID, token and access.",
                )
            return res.json()
        except (httpx.HTTPError, ValueError, UnicodeError):
            raise HTTPException(
                502, "GitLab unavailable or invalid response. Refresh before retrying."
            ) from None

    def branch(self, name, optional=False):
        ref = self.api(
            "/repository/branches/" + quote(name, safe=""), optional=optional
        )
        if ref is not None and ref["name"] != name:
            conflict("Unexpected branch name")
        return ref

    def file(self, path, sha):
        return self.api(
            "/repository/files/" + quote(path, safe=""),
            params={"ref": sha},
            optional=True,
        )

    def snapshot(self, sha):
        items = {}
        versions = {}
        for key in self.project.paths:
            record = self.file(self.prefix + key, sha)
            if record is not None:
                if record["size"] > 65536:
                    conflict("Remote model file too large")
                items[key] = b64decode(record["content"]).decode("utf-8")
                versions[key] = record["last_commit_id"]
        if items and set(items) != set(self.project.paths):
            conflict("Incomplete remote model. Restore missing files before syncing.")
        return items, versions

    def save(self):
        write_json(self.project.config, self.conf)

    def check_default(self):
        if self.api()["default_branch"] != self.conf["default"]:
            conflict("Default branch changed. Disconnect and reconnect.")

    def writable(self, branch):
        self.check_default()
        branch_name(branch)
        if branch == self.conf["default"]:
            conflict("The default branch is read-only.")

    def push(self, branch, head, install_ci):
        self.writable(branch)
        ref = self.branch(branch, optional=True)
        tracked = self.conf["branches"].get(branch)
        if ref and ref.get("protected"):
            conflict("Select an unprotected feature branch.")
        if (ref and ref["commit"]["id"]) != (tracked and tracked["sha"]):
            conflict("Remote branch differs. Import or pull changes before pushing.")
        base = ref or self.branch(self.conf["default"])
        sha = base["commit"]["id"]
        remote, versions = self.snapshot(sha)
        if (
            not ref
            and remote
            and remote != self.project.files(self.project.rev("main"))
        ):
            conflict(
                "GitLab's default model has changed. Import the reviewed version first."
            )
        files = self.project.files(head)
        validate(self.project.name, files)
        actions = []
        for key, content in files.items():
            if remote.get(key) == content:
                continue
            item = {
                "action": "create",
                "file_path": self.prefix + key,
                "content": content,
            }
            if key in versions:
                item.update(action="update", last_commit_id=versions[key])
            actions.append(item)
        if install_ci:
            if self.file(".gitlab-ci.yml", sha):
                conflict(
                    "Existing pipeline preserved. Download the job and integrate it manually."
                )
            actions.append(
                {
                    "action": "create",
                    "file_path": ".gitlab-ci.yml",
                    "content": ci_yaml(),
                }
            )
        if not actions:
            conflict("No new changes to push.")
        payload = {
            "branch": branch,
            "actions": actions,
            "commit_message": self.project.git(
                "log", "-1", "--format=%s", head
            ).strip(),
        }
        if not ref:
            payload["start_sha"] = sha
        result = self.api("/repository/commits", body=payload)
        self.conf["branches"][branch] = {"sha": result["id"], "local": head}
        self.save()

    def pull(self, branch, head, backup=False):
        self.writable(branch)
        tracked = self.conf["branches"].get(branch)
        ref = self.branch(branch)
        diverged = head and (not tracked or tracked["local"] != head)
        if diverged and not backup:
            conflict(
                "Unpushed local commits. Select backup before pulling this branch."
            )
        sha = ref["commit"]["id"]
        files, _ = self.snapshot(sha)
        if not files:
            conflict("No QueryTide model on this branch.")
        validate(self.project.name, files)
        if diverged:
            recovery = "recovery/" + head[:12]
            if self.project.rev(recovery) != head:
                self.project.move(recovery, head, None)
        if not head:
            parent = self.project.rev("main")
            self.project.move(branch, parent, None)
            head = parent
        if files != self.project.files(head):
            head = self.project.commit(branch, files, "Pull GitLab " + sha[:10], head)
        self.conf["branches"][branch] = {"sha": sha, "local": head}
        self.save()

    def pipeline(self, sha, ref):
        items = self.api(
            "/pipelines",
            params={
                "sha": sha,
                "ref": ref,
                "per_page": 1,
                "order_by": "id",
                "sort": "desc",
            },
        )
        if not items or items[0]["sha"] != sha or items[0]["ref"] != ref:
            return {"status": "none"}
        p = items[0]
        return {
            "status": p["status"],
            "id": int(p["id"]),
            "url": self.conf["url"] + "/-/pipelines/" + str(int(p["id"])),
        }

    def review(self, branch, head, create=False):
        self.writable(branch)
        ref = self.branch(branch)
        sha = ref["commit"]["id"]
        if self.conf["branches"].get(branch) != {"local": head, "sha": sha}:
            conflict("Refresh the remote branch or push local changes before review.")
        args = {"source_branch": branch, "target_branch": self.conf["default"]}
        items = self.api("/merge_requests", params=dict(args, state="opened"))
        existing = next(
            (x for x in items if x["source_project_id"] == self.conf["id"]), None
        )
        if create and not existing:
            title = self.project.git("log", "-1", "--format=%s", head).strip()
            existing = self.api(
                "/merge_requests",
                body=dict(args, title=title, remove_source_branch=False),
            )
        url = (
            self.conf["url"] + "/-/merge_requests/" + str(int(existing["iid"]))
            if existing
            else None
        )
        status = self.pipeline(sha, branch)
        if existing:
            detail = self.api("/merge_requests/" + str(int(existing["iid"])))
            pipe = detail.get("head_pipeline")
            if pipe and pipe.get("sha") == sha:
                status = {
                    "status": pipe["status"],
                    "url": self.conf["url"] + "/-/pipelines/" + str(int(pipe["id"])),
                }
        return {"mr": url, "pipeline": status, "sha": sha}

    def approved(self):
        self.check_default()
        ref = self.branch(self.conf["default"])
        sha = ref["commit"]["id"]
        pipe = self.pipeline(sha, self.conf["default"])
        if pipe["status"] != "success":
            conflict("Default-branch pipeline must succeed for this exact commit.")
        page = 1
        while True:
            jobs = self.api(
                f"/pipelines/{pipe['id']}/jobs", params={"per_page": 100, "page": page}
            )
            if any(
                j["name"] == "querytide_model" and j["status"] == "success"
                for j in jobs
            ):
                break
            if len(jobs) < 100:
                conflict(
                    "The pipeline needs a successful querytide_model job. Download the CI job in GitLab settings."
                )
            page += 1
        files, _ = self.snapshot(sha)
        if not files:
            conflict("Merge the model into the default branch first.")
        validate(self.project.name, files)
        if self.branch(self.conf["default"])["commit"]["id"] != sha:
            conflict(
                "Default branch advanced during validation. Review the latest release."
            )
        return sha, files, pipe


def connect(project, project_id, token):
    current = project.remote()
    if current and (current["id"] != project_id or current["host"] != HOST):
        conflict("Disconnect the existing project before changing its repository.")
    conf = current or {"id": project_id, "host": HOST, "branches": {}}
    client = GitLab(project, conf, token)
    info = client.api()
    if (
        info["id"] != project_id
        or not info.get("default_branch")
        or info.get("empty_repo")
    ):
        conflict("Initialize the GitLab project with a README first.")
    if current and current["default"] != info["default_branch"]:
        conflict("Default branch changed. Disconnect and reconnect.")
    conf.update(
        path=info["path_with_namespace"],
        url=HOST + "/" + info["path_with_namespace"],
        default=info["default_branch"],
    )
    client.branch(conf["default"])
    client.save()
    if token:
        TOKENS[project.name] = token
