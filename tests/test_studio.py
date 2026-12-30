"""Exercise real Git and read-only previews. GitLab HTTP stays inside MockTransport."""

import json
import subprocess
import sys
from base64 import b64encode
from pathlib import Path
from shutil import copytree

import httpx
import pytest
import yaml
from fastapi.testclient import TestClient

from app import app
from studio import gitlab, projects

client = TestClient(app)
headers = {"X-QueryTide": "studio"}
feature = "feature/late-orders"
root = Path(__file__).parents[1]
# Made up, in the shape of an OpenRouter key.
pasted = "sk-or-" + "v1-" + "0a1b2c3d" * 8


@pytest.fixture(autouse=True)
def isolated(monkeypatch, tmp_path):
    monkeypatch.setattr(projects, "HOME", tmp_path / "projects")
    monkeypatch.setattr(gitlab, "TOKENS", {})
    monkeypatch.setattr(gitlab, "HOST", "https://git.example.org")
    for dataset in projects.LOCKS:
        monkeypatch.delenv(f"QUERYTIDE_{dataset.upper()}_TOKEN", raising=False)


def call(action="open", state=None, dataset="delivery", status=200, **args):
    data = {"action": action}
    if state:
        dataset = state["dataset"]
        data.update({k: state[k] for k in ("branch", "head", "main")})
    r = client.post("/studio/" + dataset, json=dict(data, **args), headers=headers)
    assert r.status_code == status, r.text
    return r.json()


def edited(s, text="updated"):
    files = s["files"].copy()
    files[s["dataset"] + ".yml"] += "\n# " + text + "\n"
    return files


def commit(state, text="Improve descriptions"):
    return call("commit", state, files=edited(state, text), message=text)


@pytest.mark.parametrize(
    ("dataset", "count"), [("delivery", 2), ("flights", 12), ("racing", 10)]
)
def test_real_git_and_data(dataset, count):
    s = call(dataset=dataset)
    call("commit", s, files=edited(s), message="bad", status=422)
    b = call("create", s, new_branch=feature)
    result = call("preview", b, files=edited(b))
    assert len(result["result"]["rows"]) == count and "updated" in result["diff"]
    assert "SELECT" in result["result"]["sql"]
    changed = commit(b)
    assert changed["main"] == s["head"] != changed["head"]
    assert projects.Project(dataset).rev(feature) == changed["head"]
    call("commit", b, files=edited(b), message="stale", status=409)
    assert call("restore", changed, revision=s["head"])["files"] == s["files"]
    assert call(dataset=dataset)["files"] == s["files"]
    assert call("publish", changed)["head"] == changed["head"]


def test_git_on_windows(monkeypatch):
    """Windows ends piped text lines with CRLF and names the null device in a way git may not open."""
    run = subprocess.run

    def windows(cmd, **options):
        assert "nul" not in [options["env"]["GIT_CONFIG_GLOBAL"], *cmd]
        assert not any(str(x).endswith("=nul") for x in cmd)
        if options.get("text") and options.get("input"):
            options["input"] = options["input"].replace("\n", "\r\n")
        return run(cmd, **options)

    monkeypatch.setattr(projects.os, "devnull", "nul")
    monkeypatch.setattr(projects.subprocess, "run", windows)
    s = call()
    b = call("create", s, new_branch=feature)
    files = edited(b, "late → on time")
    assert call("commit", b, files=files, message="Größe")["files"] == files
    assert call(branch=feature)["history"][0][2] == "Größe"


def test_project_boundaries_and_catalog():
    s = call()
    b = call("create", s, new_branch=feature)
    other = call("create", call(dataset="flights"), new_branch=feature)
    assert other["head"] != b["head"]
    files = b["files"].copy()
    files["delivery.yml"] += (
        "\n  missed_promise:\n    op: count_late\n    description: Missed the promise date.\n"
    )
    files["preview.yml"] = files["preview.yml"].replace("late_rate", "missed_promise")
    # The previous ratio is wrong for the new count even though there are still two groups.
    assert "got 77" in call("preview", b, files=files, status=422)["detail"]
    example = yaml.safe_load(files["preview.yml"])
    example["expected_values"] = {"2018-05-01": 77}
    files["preview.yml"] = yaml.safe_dump(example)
    assert call("preview", b, files=files)["result"]["rows"][0]["missed_promise"] == 77
    changed = call("commit", b, message="Add missed promise", files=files)
    assert "missed_promise" not in client.get("/catalog").json()["catalog"]["metrics"]
    old = commit(call("create", s, new_branch="other"))
    call("publish", changed)
    assert "missed_promise" in client.get("/catalog").json()["catalog"]["metrics"]
    assert (
        "missed_promise"
        not in client.get("/catalog?dataset=flights").json()["catalog"]["metrics"]
    )
    call("publish", old, status=409)
    old = call(branch="other")
    assert old["behind"]
    call("publish", old, status=409)


def test_guards_and_invalid_models():
    assert client.post("/studio/delivery", json={"action": "open"}).status_code == 403
    assert (
        client.post(
            "/studio/delivery",
            headers={**headers, "Origin": "https://unrelated.test"},
            json={"action": "open"},
        ).status_code
        == 403
    )
    s = call()
    for branch in ("main", "../danger", "-f", "branch#", "refs/heads/a"):
        call("create", s, new_branch=branch, status=422)
    b = call("create", s, new_branch=feature)
    f = b["files"]
    broken = {**f, "delivery.yml": "invalid: ["}
    assert "+invalid: [" in call("diff", b, files=broken)["diff"]
    for changes in [
        {"../file": "no"},
        {"delivery.yml": f["delivery.yml"] + "\ndataset: duplicate\n"},
        {
            "preview.yml": f["preview.yml"].replace(
                "expected_groups: 2", "expected_groups: 3"
            )
        },
        {"delivery.yml": "a: &anchor [one]\nb: *anchor"},
        {"delivery.yml": f["delivery.yml"] + "\n# glpat-" + "a" * 15},
        {"delivery.yml": f["delivery.yml"] + "\n# " + pasted},
        {"delivery.yml": f["delivery.yml"].replace("op: count_late", "op: raw_sql")},
    ]:
        call("commit", b, files={**f, **changes}, message="test", status=422)
    call("commit", b, files=edited(b), message="Use " + pasted, status=422)
    assert call(branch=feature)["head"] == b["head"]
    call("connect", b, project_id=17, status=401)


@pytest.mark.parametrize("source", ["download", ".gitlab-ci.yml", "ci/gitlab.yml"])
def test_portable_ci(tmp_path, source):
    text = (
        client.get("/studio/pipeline.yml").text
        if source == "download"
        else (root / source).read_text()
    )
    job = yaml.safe_load(text)["querytide_model"]
    assert "merge_request_event" in job["rules"][0]["if"]
    code = job["script"][1].split("\n", 1)[1].rsplit("\nPY", 1)[0]
    for dataset in projects.LOCKS:
        path = tmp_path / "querytide" / dataset
        path.mkdir(parents=True)
        for k, v in projects.seed(dataset).items():
            (path / k).write_text(v)

    def run():
        return subprocess.run(
            [sys.executable, "-"],
            input=code,
            text=True,
            check=False,
            capture_output=True,
            cwd=tmp_path,
        )

    result = run()
    assert result.returncode == 0 and result.stdout.count("Validated") == 3, (
        result.stderr
    )
    model = path / (dataset + ".yml")
    safe = model.read_text()
    model.write_text(safe + "\n# " + pasted + "\n")
    assert "Remove credentials" in run().stderr
    model.write_text(safe)
    (path / "preview.yml").unlink()
    assert run().returncode != 0


@pytest.mark.parametrize(
    "pasted", [pasted, "sk-" + "aB3xY9Qw" * 6, "github_" + "pat_" + "0a1B" * 8]
)
def test_contracts_refuse_a_pasted_key(tmp_path, pasted):
    models = copytree(root / "querytide", tmp_path / "querytide")

    def run():
        return subprocess.run(
            [sys.executable, str(root / "ci/contracts.py"), str(models)],
            text=True,
            check=False,
            capture_output=True,
            cwd=tmp_path,
        )

    result = run()
    assert result.returncode == 0, result.stderr
    for name in [
        "flights/schema.yml",
        "flights/skills.md",
        "flights/checks.json",
        "commerce/model.yml",
        "commerce/tables/orders.yml",
    ]:
        file = models / name
        safe = file.read_text()
        # In a question for checks.json, so that the file stays valid JSON.
        file.write_text(
            safe.replace("Which", pasted + " Which", 1)
            if name.endswith("checks.json")
            else safe + "\n" + pasted + "\n"
        )
        assert pasted in file.read_text()
        result = run()
        assert result.returncode != 0 and "assert not re.search" in result.stderr, name
        assert pasted[:16] not in result.stdout + result.stderr, "Kept out of the job log"
        file.write_text(safe)


class Remote:
    def __init__(self):
        self.branches = {"main": "a" * 40}
        self.default = "main"
        self.snapshots = {"a" * 40: {}}
        self.protected = set()
        self.posts = []
        self.mrs = []
        self.status = "success"
        self.job = "success"
        self.pipe_sha = None

    def __call__(self, req):
        assert req.headers["PRIVATE-TOKEN"] == "test-token"
        assert str(req.url).startswith("https://git.example.org/api/v4/projects/17")
        path = req.url.path.removeprefix("/api/v4/projects/17")
        q = req.url.params

        def ok(data):
            return httpx.Response(200, json=data)

        def missing():
            return httpx.Response(404)

        def branch(b):
            return {
                "name": b,
                "commit": {"id": self.branches[b]},
                "protected": b in self.protected,
            }

        if not path:
            return ok(
                {
                    "id": 17,
                    "path_with_namespace": "team/models",
                    "default_branch": self.default,
                }
            )
        if path == "/repository/branches":
            return ok([branch(b) for b in self.branches])
        if path.startswith("/repository/branches/"):
            b = path.removeprefix("/repository/branches/")
            return ok(branch(b)) if b in self.branches else missing()
        if path.startswith("/repository/files/"):
            file = path.removeprefix("/repository/files/")
            value = self.snapshots[q["ref"]].get(file)
            if value is None:
                return missing()
            return ok(
                {
                    "content": b64encode(value.encode()).decode(),
                    "size": len(value),
                    "last_commit_id": q["ref"],
                }
            )
        if path == "/repository/commits":
            data = json.loads(req.content)
            assert req.method == "POST" and "force" not in data
            self.posts.append(data)
            b = data["branch"]
            base = self.branches.get(b, data.get("start_sha"))
            snapshot = self.snapshots[base].copy()
            for a in data["actions"]:
                if a["file_path"] in snapshot:
                    assert a["action"] == "update" and a["last_commit_id"] == base
                else:
                    assert a["action"] == "create"
                snapshot[a["file_path"]] = a["content"]
            sha = str(len(self.posts)) * 40
            self.branches[b] = sha
            self.snapshots[sha] = snapshot
            return ok({"id": sha})
        if path == "/merge_requests":
            if req.method == "GET":
                return ok(self.mrs)
            assert json.loads(req.content)["target_branch"] == "main"
            self.mrs.append({"iid": 4, "source_project_id": 17})
            return ok(self.mrs[-1])
        if path == "/merge_requests/4":
            return ok({"head_pipeline": None})
        if path == "/pipelines":
            return ok(
                [
                    {
                        "id": 12,
                        "sha": self.pipe_sha or q["sha"],
                        "ref": q["ref"],
                        "status": self.status,
                    }
                ]
            )
        if path == "/pipelines/12/jobs":
            if q.get("page") == "1":
                return ok([{"name": "other_job", "status": "success"}] * 100)
            return ok([{"name": "querytide_model", "status": self.job}])
        raise AssertionError(path)


@pytest.fixture
def connected(monkeypatch):
    remote = Remote()
    monkeypatch.setattr(gitlab, "TRANSPORT", httpx.MockTransport(remote))
    b = commit(call("create", call(), new_branch=feature))
    linked = call("connect", b, project_id=17, token="test-token")
    assert (
        "test-token"
        not in json.dumps(linked) + projects.Project("delivery").config.read_text()
    )
    return remote, linked


def test_gitlab_review_and_release(connected):
    remote, b = connected
    call("publish", b, status=409)
    b = call("push", b, install_ci=True)
    assert remote.posts[0]["start_sha"] == "a" * 40
    assert set(remote.snapshots["1" * 40]) == {
        ".gitlab-ci.yml",
        *("querytide/delivery/" + k for k in b["files"]),
    }
    call("push", b, install_ci=True, status=409)
    b = call("push", commit(b))
    assert "start_sha" not in remote.posts[-1] and len(remote.posts[-1]["actions"]) == 1
    assert call("review", b)["review"]["mr"].endswith("/merge_requests/4")
    assert call("review", b)["review"]["pipeline"]["status"] == "success"
    assert len(remote.mrs) == 1
    remote.branches["main"] = remote.branches[feature]
    remote.status = "failed"
    call("inspect_release", b, status=409)
    remote.status = "success"
    remote.job = "skipped"
    call("inspect_release", b, status=409)
    remote.job = "success"
    remote.pipe_sha = "a" * 40
    call("inspect_release", b, status=409)
    remote.pipe_sha = None
    diff = call("inspect_release", b)
    assert diff["revision"] == "2" * 40 and "Improve" in diff["diff"]
    call("release", b, revision="1" * 40, status=409)
    released = call("release", b, revision=diff["revision"])
    assert released["branch"] == "main" and released["files"] == b["files"]
    assert not call("disconnect", released)["credential"]


def test_gitlab_drift_and_backup(connected):
    remote, b = connected
    b = call("push", b)
    assert ".gitlab-ci.yml" not in remote.snapshots["1" * 40]
    remote.default = feature
    call("push", b, status=409)
    remote.default = "main"
    remote.protected.add(feature)
    call("push", b, status=409)
    remote.protected.clear()
    remote.branches[feature] = "b" * 40
    remote.snapshots["b" * 40] = remote.snapshots["1" * 40].copy()
    remote.snapshots["b" * 40]["querytide/delivery/delivery.yml"] += (
        "\n# remote change\n"
    )
    local = commit(b)
    call("push", local, status=409)
    call("pull", local, status=409)
    pulled = call("pull", local, backup=True)
    assert "remote change" in pulled["files"]["delivery.yml"]
    assert call(branch="recovery/" + local["head"][:12])["files"] == local["files"]
    remote.branches["another"] = "b" * 40
    assert "another" in call("list_remote", pulled)["remote_branches"]
    assert call("pull", pulled, new_branch="another")["files"] == pulled["files"]
    assert len(remote.posts) == 1
