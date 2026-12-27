import argparse
import json
from pathlib import Path

import duckdb
import yaml

from . import Engine
from .build import build


def main():
    parser = argparse.ArgumentParser(description="Delivery Lens")
    parser.add_argument("--db", type=Path, default=Path("delivery.duckdb"))
    commands = parser.add_subparsers(required=True, dest="command")
    commands.add_parser("build").add_argument("--seed", type=int)
    commands.add_parser("catalog")
    commands.add_parser("query").add_argument("plan", type=Path)
    args = parser.parse_args()
    try:
        if args.command == "build":
            build(args.db, args.seed)
            print(f"Created {args.db}")
            return
        with Engine(args.db) as engine:
            data = engine.context() if args.command == "catalog" else engine.query(
                json.loads(args.plan.read_text()))
            print(json.dumps(data, indent=2))
    except (OSError, ValueError, duckdb.Error, yaml.YAMLError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
