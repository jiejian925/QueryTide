"""Portable checks, also embedded verbatim in the GitLab CI template."""

import math
import re
from pathlib import Path

import yaml


class Loader(yaml.SafeLoader):
    def compose_node(self, parent, index):
        if self.check_event(yaml.AliasEvent):
            raise ValueError("YAML aliases are disabled")
        return super().compose_node(parent, index)

    def construct_mapping(self, node, deep=False):
        out = super().construct_mapping(node, deep)
        if len(out) != len(node.value):
            raise ValueError(f"Duplicate YAML key near line {node.start_mark.line + 1}")
        return out


def read(text):
    return yaml.load(text, Loader=Loader)


def check_credentials(text):
    if re.search(
        r"(?i)(glpat-|sk-(or-v1-)?[a-z0-9]{16}|github_pat_|BEGIN .*PRIVATE KEY|https?://[^/\s]+:[^/\s]+@)",
        text,
    ):
        raise ValueError("Remove credentials from project text")


def check(name, files):
    for path, text in files.items():
        if not text.strip() or len(text.encode()) > 65536:
            raise ValueError(f"{path} must contain 1–65536 bytes")
        check_credentials(text)
    model = read(files[name + ".yml"])
    if model["dataset"] != name or not model["dimensions"]:
        raise ValueError("Check dataset and dimensions")
    metrics = model["metrics"]
    event = "count_late" if name == "delivery" else "event"
    for key, metric in metrics.items():
        if not re.fullmatch("[a-z][a-z0-9_]{0,47}", key) or key in (
            "bucket",
            "change_pp",
        ):
            raise ValueError(f"Invalid metric name {key}")
        if metric["op"] not in ("count", event, "ratio"):
            raise ValueError(f"Unsupported operation for {key}")
        if key.endswith("_rate") != (metric["op"] == "ratio"):
            raise ValueError("Only ratios must end in _rate for percentage charts")
        if metric["op"] == "ratio" and (
            metrics[metric["numerator"]]["op"] != event
            or metrics[metric["denominator"]]["op"] != "count"
        ):
            raise ValueError(f"{key} requires event / count")
    if name == "delivery":
        lines = files["compare-delivery.md"].splitlines()
        end = lines.index("---", 1)
        if (
            lines[0] != "---"
            or not read("\n".join(lines[1:end]))["description"]
            or not any(lines[end + 1 :])
        ):
            raise ValueError("Check skill metadata and instructions")
    elif not isinstance(model["skill"], str) or not model["skill"].strip():
        raise ValueError("Missing workflow guidance")
    test = read(files["preview.yml"])
    if (
        set(test) - {"expected_values"} != {"plan", "expected_groups"}
        or type(test["expected_groups"]) is not int
        or not 1 <= test["expected_groups"] <= 100
    ):
        raise ValueError("Set plan and expected_groups (1–100) in preview.yml")
    if (
        test["plan"]["metric"] not in metrics
        or test["plan"]["group_by"] not in model["dimensions"]
    ):
        raise ValueError("Unknown preview metric or grouping")
    values = test.get("expected_values", {})
    if not isinstance(values, dict) or len(values) > test["expected_groups"]:
        raise ValueError("Use a mapping of bucket labels to expected numbers")
    for bucket, value in values.items():
        if (
            not isinstance(bucket, str)
            or type(value) not in (int, float)
            or not 0 <= value <= 1e15
            or not math.isfinite(value)
        ):
            raise ValueError(
                "Quote each expected bucket label and use a finite, nonnegative number"
            )
    return model, test


if __name__ == "__main__":
    paths = [p / "preview.yml" for p in Path("querytide").glob("*") if p.is_dir()]
    if not paths:
        raise ValueError("No project found")
    for path in paths:
        folder = path.parent
        if folder.name not in ("delivery", "flights", "racing"):
            raise ValueError("Unexpected project")
        names = [folder.name + ".yml", "preview.yml"]
        if folder.name == "delivery":
            names.append("compare-delivery.md")
        files = {}
        for name in names:
            item = folder / name
            if folder.is_symlink() or item.is_symlink() or item.stat().st_size > 65536:
                raise ValueError("Expected a small regular model file")
            files[name] = item.read_text()
        check(folder.name, files)
        print("Validated", folder.name)
