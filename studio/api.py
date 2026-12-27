import sqlite3
import subprocess
from typing import Literal
from urllib.parse import urlparse

import duckdb
import yaml
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import Field, SecretStr, ValidationError

from engine.model import Strict

from . import gitlab
from .projects import LOCKS, Project, branch_name, diff, validate

router = APIRouter(prefix="/studio")


class Action(Strict):
    action: Literal[
        "open",
        "create",
        "diff",
        "preview",
        "commit",
        "publish",
        "connect",
        "disconnect",
        "push",
        "pull",
        "review",
        "status",
        "inspect_release",
        "release",
        "list_remote",
        "restore",
    ]
    branch: str = "main"
    head: str = ""
    main: str = ""
    new_branch: str = ""
    files: dict[str, str] | None = None
    message: str = Field(default="", max_length=140)
    token: SecretStr | None = None
    project_id: int = Field(default=0, ge=0)
    install_ci: bool = False
    backup: bool = False
    revision: str = ""


def guard(request):
    host = request.url.hostname
    origin = request.headers.get("origin")
    if (
        not request.client
        or request.client.host not in ("127.0.0.1", "::1", "testclient")
        or host not in ("localhost", "127.0.0.1", "::1", "testserver")
        or request.headers.get("x-querytide") != "studio"
        or (origin and urlparse(origin).netloc != request.headers["host"])
    ):
        raise HTTPException(403, "Developer Studio requires the local server.")


@router.get("/pipeline.yml")
def pipeline():
    return Response(
        gitlab.ci_yaml(),
        media_type="text/yaml",
        headers={"Content-Disposition": 'attachment; filename="querytide-ci.yml"'},
    )


@router.post("/{name}")
async def operation(name: Literal["delivery", "flights", "racing"], request: Request):
    from starlette.concurrency import run_in_threadpool

    guard(request)
    if len(await request.body()) > 512000:
        raise HTTPException(413, "Project too large.")
    try:
        action = Action.model_validate_json(await request.body())
    except ValidationError:
        raise HTTPException(422, "Invalid Studio request.") from None
    return await run_in_threadpool(dispatch, name, action)


def dispatch(name, action):
    try:
        with LOCKS[name]:
            return execute(Project(name), action)
    except (
        ValueError,
        KeyError,
        TypeError,
        AttributeError,
        IndexError,
        RecursionError,
        yaml.YAMLError,
    ) as exc:
        if isinstance(exc, ValidationError):
            message = exc.errors(include_input=False)[0]["msg"]
        elif isinstance(exc, yaml.YAMLError):
            message = f"YAML error near line {getattr(getattr(exc, 'problem_mark', None), 'line', 0) + 1}"
        elif isinstance(exc, KeyError):
            message = f"Missing field {exc}"
        elif isinstance(exc, ValueError):
            message = str(exc)[:200]
        else:
            message = "Invalid project structure. Check YAML keys and values."
        raise HTTPException(422, message) from None
    except (OSError, subprocess.SubprocessError, duckdb.Error, sqlite3.Error):
        raise HTTPException(
            503, "Check Git installation, workspace access and database availability."
        ) from None


def execute(project, a):
    op = a.action
    name = project.name
    branch = a.branch
    main = project.rev("main")
    head = project.rev(branch)
    extra = {}
    if op != "open" and (head != a.head or main != a.main):
        raise HTTPException(409, "Revision changed. Refresh before editing.")
    if op == "diff":
        if (
            not a.files
            or set(a.files) != set(project.paths)
            or any(len(t.encode()) > 65536 for t in a.files.values())
        ):
            raise ValueError("Only project files up to 64 KiB can be compared")
        return {"diff": diff(project.files(main), a.files)}
    if op == "create":
        branch = branch_name(a.new_branch)
        if not head or project.rev(branch):
            raise ValueError("Check branch name and base revision")
        project.move(branch, head, None)
    elif op in ("commit", "preview", "publish", "restore"):
        if branch == "main" and op != "preview":
            raise ValueError("Create a development branch first")
        if op == "restore":
            if a.revision not in [r[0] for r in project.summary(branch)["history"]]:
                raise ValueError("Select a revision from this branch")
            return {"files": project.files(a.revision)}
        files = project.files(head) if op == "publish" else a.files
        result = validate(name, files)
        if op == "preview":
            return {"result": result, "diff": diff(project.files(main), files)}
        if op == "commit":
            if (
                not a.message.strip()
                or "\n" in a.message
                or "\r" in a.message
                or files == project.files(head)
            ):
                raise ValueError(
                    "Enter a one-line message and edit a file before committing."
                )
            project.commit(branch, files, a.message.strip(), head)
        else:
            if project.remote():
                raise HTTPException(
                    409, "Publish from the reviewed GitLab default branch."
                )
            if project.summary(branch)["behind"] or main == head:
                raise HTTPException(
                    409, "Branch is stale or unchanged. Start from the latest main."
                )
            project.move("main", head, main)
            branch = "main"
    elif op == "connect":
        if not a.project_id:
            raise ValueError("Enter a GitLab numeric project ID.")
        gitlab.connect(
            project, a.project_id, a.token.get_secret_value() if a.token else None
        )
    elif op == "disconnect":
        gitlab.TOKENS.pop(name, None)
        project.config.unlink(missing_ok=True)
    elif op != "open":
        if not project.remote():
            raise HTTPException(409, "Connect a GitLab project first.")
        remote = gitlab.GitLab(project, project.remote())
        if op == "push":
            if project.summary(branch)["behind"]:
                raise HTTPException(
                    409, "Project main changed. Start from the latest main."
                )
            remote.push(branch, head, a.install_ci)
        elif op == "pull":
            if a.new_branch:
                branch = branch_name(a.new_branch)
                if project.rev(branch):
                    raise ValueError("Switch to the existing branch and pull it.")
                head = ""
            remote.pull(branch, head, a.backup)
        elif op == "list_remote":
            branches = remote.api("/repository/branches", params={"per_page": 100})
            extra["remote_branches"] = [
                i["name"]
                for i in branches
                if not i["protected"] and i["name"] != remote.conf["default"]
            ]
        elif op in ("review", "status"):
            extra["review"] = remote.review(branch, head, op == "review")
        elif op in ("inspect_release", "release"):
            sha, files, pipe = remote.approved()
            if op == "inspect_release":
                return {
                    "revision": sha,
                    "diff": diff(project.files(main), files),
                    "pipeline": pipe,
                }
            if a.revision != sha:
                raise HTTPException(
                    409, "Remote revision changed. Review the diff again."
                )
            if files != project.files(main):
                project.commit("main", files, "Release GitLab " + sha[:12], main)
            branch = "main"
    return dict(
        project.summary(branch),
        **extra,
        host=gitlab.HOST,
        credential=bool(gitlab.token_for(name)),
    )
