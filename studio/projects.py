"""Isolated bare Git repositories. Only known text blobs ever leave a project."""

import difflib
import json
import math
import os
import re
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import RLock

import yaml
from fastapi import HTTPException

from datasets import analytics as multi
from engine import Engine
from engine.model import EXAMPLE, load_context

from .checks import check, check_credentials

ROOT = Path(__file__).resolve().parents[1]
HOME = Path(os.environ.get("QUERYTIDE_HOME", ROOT / ".querytide"))
LOCKS = {name: RLock() for name in ("delivery", "flights", "racing")}
DB = ROOT / "seeded.duckdb"


def seed(name):
    if name == "delivery":
        files = {
            p: (EXAMPLE / p).read_text()
            for p in ("delivery.yml", "compare-delivery.md")
        }
        plan = json.loads((EXAMPLE / "plan.json").read_text())
        groups = 2
    else:
        files = {name + ".yml": (multi.ROOT / f"{name}.yml").read_text()}
        plan = multi.replay(name, multi.context(name)["examples"][0]).model_dump()
        groups = 12 if name == "flights" else 10
    # Fixed regression fixtures for the bundled snapshots, never sampled on publish.
    reference = {
        "delivery": {"2018-05-01": 77 / 1023},
        "flights": {"2013-01-01": 6201 / 26398},
        "racing": {"2017": 60 / 400},
    }
    files["preview.yml"] = yaml.safe_dump(
        {"plan": plan, "expected_groups": groups, "expected_values": reference[name]},
        sort_keys=False,
    )
    return files


def parse(name, files):
    if set(files) != set(seed(name)):
        raise ValueError("Unexpected project files")
    model, test = check(name, files)
    if name == "delivery":
        with TemporaryDirectory() as folder:
            for key, text in files.items():
                (Path(folder) / key).write_text(text)
            spec = load_context(Path(folder))
    else:
        base = multi.MODELS[name]
        for k in (
            "backend",
            "grain",
            "title",
            "version",
            "coverage",
            "filter",
            "values",
            "dimensions",
            "examples",
        ):
            if model[k] != base[k]:
                raise ValueError(
                    f"{k} is bound to this database. Edit metric definitions or skill instead."
                )
        if set(model) != set(base):
            raise ValueError("Unexpected model fields")
        for metric in model["metrics"].values():
            if not isinstance(metric.get("description"), str) or set(metric) - {
                "op",
                "description",
                "numerator",
                "denominator",
            }:
                raise ValueError("Check metric description and fields")
        spec = model
    original = yaml.safe_load(seed(name)[name + ".yml"])
    for key, m in original["metrics"].items():
        if model["metrics"].get(key, {}).get("op") != m["op"]:
            raise ValueError(f"Preserve built-in metric {key} for existing dashboards")
    if model["dimensions"] != original["dimensions"]:
        raise ValueError("Preserve built-in dimensions")
    json.dumps(model)
    return spec, test


def validate(name, files):
    spec, test = parse(name, files)
    if name == "delivery":
        with Engine(DB) as engine:
            engine.catalog, engine.skill = spec
            result = engine.query(test["plan"])
    else:
        plan = multi.JoinedPlan.model_validate(test["plan"])
        result = multi.query(name, plan, spec)
    size = len(result["rows"])
    if size != test["expected_groups"]:
        raise ValueError(
            f"Expected {test['expected_groups']} groups but query returned {size}"
        )
    rows = {str(r["bucket"]): r[test["plan"]["metric"]] for r in result["rows"]}
    for bucket, expected in test.get("expected_values", {}).items():
        actual = rows.get(bucket)
        if actual is None or not math.isclose(
            actual, expected, rel_tol=1e-8, abs_tol=1e-10
        ):
            raise ValueError(f"Expected {expected} for {bucket}, got {actual}")
    return result


def branch_name(name):
    check_credentials(name)
    if not re.fullmatch(
        r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}(/[a-zA-Z0-9][a-zA-Z0-9_-]{0,47})?", name
    ) or name.lower() in ("head", "main", "production"):
        raise ValueError("Use a feature name such as feature/monthly-orders")
    return name


def write_json(path, data):
    tmp = path.with_suffix(".new")
    tmp.write_text(json.dumps(data))
    tmp.replace(path)


class Project:
    def __init__(self, name):
        if name not in LOCKS:
            raise ValueError("Unknown database")
        self.name = name
        self.path = HOME / name
        self.repo = self.path / "model.git"
        self.config = self.path / "remote.json"
        self.paths = list(seed(name))
        self.path.mkdir(mode=0o700, parents=True, exist_ok=True)
        if not (self.repo / "HEAD").exists():
            self.git("init", "--bare", "--initial-branch=main", str(self.repo))
        if not self.rev("main"):
            self.commit("main", seed(name), "Initialize " + name + " model", None)

    def git(self, *args, text=None, optional=False):
        # Git itself understands /dev/null on Windows, where os.devnull is the name "nul".
        env = {
            **os.environ,
            "GIT_CONFIG_NOSYSTEM": "1",
            "GIT_CONFIG_GLOBAL": "/dev/null",
            "GIT_AUTHOR_NAME": "QueryTide Studio",
            "GIT_AUTHOR_EMAIL": "studio@localhost",
            "GIT_COMMITTER_NAME": "QueryTide Studio",
            "GIT_COMMITTER_EMAIL": "studio@localhost",
        }
        cmd = [
            "git",
            "-c",
            "core.hooksPath=/dev/null",
            "--git-dir=" + str(self.repo),
            *args,
        ]
        p = subprocess.run(
            cmd,
            # Bytes, because text mode ends lines with CRLF on Windows and mktree then names files wrongly.
            input=None if text is None else text.encode(),
            check=False,
            capture_output=True,
            env=env,
            timeout=15,
        )
        if p.returncode:
            if optional and p.returncode == 1:
                return None
            raise HTTPException(
                409, "Local Git operation failed. Check the ref name and refresh."
            )
        return p.stdout.decode().replace("\r\n", "\n").replace("\r", "\n")

    def rev(self, branch):
        if branch != "main":
            branch_name(branch)
        return (
            self.git(
                "rev-parse",
                "--verify",
                "--quiet",
                "refs/heads/" + branch,
                optional=True,
            )
            or ""
        ).strip()

    def files(self, sha):
        if not sha:
            raise HTTPException(404, "Branch not found")
        return {key: self.git("show", sha + ":" + key) for key in self.paths}

    def move(self, branch, head, old):
        if branch != "main":
            branch_name(branch)
        self.git("update-ref", "refs/heads/" + branch, head, old or "0" * 40)

    def commit(self, branch, files, message, parent):
        check_credentials(message)
        entries = []
        for key in self.paths:
            blob = self.git("hash-object", "-w", "--stdin", text=files[key]).strip()
            entries.append(f"100644 blob {blob}\t{key}\n")
        tree = self.git("mktree", text="".join(entries)).strip()
        parents = ["-p", parent] if parent else []
        sha = self.git(
            "commit-tree", tree, *parents, "-F", "-", text=message + "\n"
        ).strip()
        self.move(branch, sha, parent)
        return sha

    def remote(self):
        return json.loads(self.config.read_text()) if self.config.exists() else None

    def summary(self, branch):
        head = self.rev(branch)
        main = self.rev("main")
        files = self.files(head)
        production = self.files(main)
        history = self.git("log", "-10", "--format=%H%x09%as%x09%s", head).splitlines()
        remote = self.remote()
        tracked = (remote or {}).get("branches", {}).get(branch, {})
        return {
            "dataset": self.name,
            "head": head,
            "main": main,
            "branch": branch,
            "files": files,
            "production": production,
            "behind": self.git("merge-base", "--is-ancestor", main, head, optional=True)
            is None,
            "branches": self.git(
                "for-each-ref", "--format=%(refname:strip=2)", "refs/heads"
            ).splitlines(),
            "history": [line.split("\t", 2) for line in history],
            "diff": diff(production, files),
            "remote": {k: remote[k] for k in ("id", "path", "default", "url")}
            if remote
            else None,
            "tracked": tracked,
        }


def diff(old, new):
    return "\n".join(
        line
        for k in old
        for line in difflib.unified_diff(
            old[k].splitlines(),
            new[k].splitlines(),
            fromfile="main/" + k,
            tofile="branch/" + k,
            lineterm="",
        )
    )


def published(name):
    if not (HOME / name / "model.git" / "HEAD").exists():
        return None
    with LOCKS[name]:
        project = Project(name)
        return parse(name, project.files(project.rev("main")))[0]
