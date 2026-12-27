"""Closed vocabulary for the delivery dataset and untrusted planner output."""
from datetime import date
from pathlib import Path
from typing import Annotated, Literal

import yaml
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

EXAMPLE = Path(__file__).resolve().parents[1] / "example"
Id = Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]{0,47}$")]
Dimension = Literal["state", "purchase_month"]


class UniqueLoader(yaml.SafeLoader):
    def construct_mapping(self, node, deep=False):
        result = super().construct_mapping(node, deep)
        if len(result) != len(node.value):
            raise ValueError(f"Duplicate YAML key near line {node.start_mark.line + 1}")
        return result


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)


class Metric(Strict):
    op: Literal["count", "count_late", "ratio"]
    description: str = ""
    synonyms: list[str] = Field(default_factory=list)
    numerator: Id | None = None
    denominator: Id | None = None
    format: Literal["percent", "integer"] | None = None


class Catalog(Strict):
    version: Literal[1]
    dataset: Literal["delivery"]
    grain: Literal["order_id"]
    time_column: Literal["purchase_date"]
    dimensions: list[Dimension] = Field(min_length=1)
    metrics: dict[Id, Metric] = Field(min_length=1)

    @field_validator("version", mode="before")
    @classmethod
    def integer_version(cls, value):
        if type(value) is not int:
            raise ValueError("Expected an integer version")
        return value

    @model_validator(mode="after")
    def check_definitions(self):
        if len(set(self.dimensions)) != len(self.dimensions):
            raise ValueError("Duplicate dimension")
        names = set()
        for key, metric in self.metrics.items():
            for name in [key, *metric.synonyms]:
                alias = name.strip().casefold()
                if not alias or alias in names or alias in ("state", "purchase_month", "bucket"):
                    raise ValueError(f"Invalid or ambiguous name {name}")
                names.add(alias)
            if metric.op == "ratio":
                # A single count/count layer rules out cycles and averaging rates.
                for ref, op in [(metric.numerator, "count_late"), (metric.denominator, "count")]:
                    if ref not in self.metrics or self.metrics[ref].op != op:
                        raise ValueError(f"{key} requires a {op} reference")
                if metric.format == "integer":
                    raise ValueError("Ratio requires percent formatting")
            elif metric.numerator or metric.denominator or metric.format == "percent":
                raise ValueError("Invalid count definition")
        return self


class Skill(Strict):
    name: str = Field(pattern="^[a-z][a-z0-9-]*$")
    description: str = Field(min_length=1)
    enabled: bool = True


def load_context(folder: Path = EXAMPLE):
    raw = yaml.load((folder / "delivery.yml").read_text(), Loader=UniqueLoader)
    catalog = Catalog.model_validate(raw)
    lines = (folder / "compare-delivery.md").read_text().splitlines()
    if not lines or lines[0] != "---" or "---" not in lines[1:]:
        raise ValueError("Missing skill front matter")
    end = lines.index("---", 1)
    skill = Skill.model_validate(yaml.load("\n".join(lines[1:end]), Loader=UniqueLoader))
    body = "\n".join(lines[end+1:]).strip()
    if not body:
        raise ValueError("Empty skill")
    return catalog, ({**skill.model_dump(), "instructions": body} if skill.enabled else None)


class Plan(Strict):
    metric: Id
    group_by: Dimension
    start: date
    end_exclusive: date
    state: str | None

    @field_validator("start", "end_exclusive", mode="before")
    @classmethod
    def calendar_day(cls, value):
        if type(value) is not str or date.fromisoformat(value).isoformat() != value:
            raise ValueError("Expected YYYY-MM-DD")
        return date.fromisoformat(value)

    @model_validator(mode="after")
    def check_window(self):
        if not 1 <= (self.end_exclusive - self.start).days <= 366:
            raise ValueError("Window must contain 1 to 366 days")
        return self
