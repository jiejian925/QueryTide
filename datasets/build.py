"""Recreate the two shipped snapshots from verified public source files."""
import csv
import hashlib
import json
import sqlite3
import sys
import urllib.request
import zipfile
from pathlib import Path
from tempfile import TemporaryDirectory

import duckdb

ROOT = Path(__file__).resolve().parent
NY = ["airlines", "airports", "planes", "weather", "flights"]


def fetch(folder):
    for name, record in json.loads((ROOT / "sources.json").read_text()).items():
        path = folder / name
        if not path.exists():
            urllib.request.urlretrieve(record["url"], path)
        if hashlib.sha256(path.read_bytes()).hexdigest() != record["sha256"]:
            raise ValueError(f"Source changed: {name}. Review before updating.")


def nyc(db, folder):
    for table in NY:
        with (folder / (table + ".csv")).open(encoding="utf-8", newline="") as f:
            rows = csv.reader(f)
            names = next(rows)
            nums = "rownames year month day dep_time sched_dep_time dep_delay arr_time sched_arr_time arr_delay flight air_time distance hour minute seats engines speed".split()
            reals = "lat lon alt tz temp dewp humid wind_dir wind_speed wind_gust precip pressure visib".split()
            cols = [f'"{n}" ' + ("INTEGER" if n in nums else "REAL" if n in reals else "TEXT") for n in names]
            db.execute(f'CREATE TABLE {table} ({",".join(cols)}, PRIMARY KEY(rownames))')
            db.executemany(f'INSERT INTO {table} VALUES ({",".join("?" for _ in names)})',
                           ([v or None for v in row] for row in rows))
    for table, keys in [("airlines","carrier"),("airports","faa"),("planes","tailnum"),("weather","origin,time_hour")]:
        db.execute(f"CREATE UNIQUE INDEX idx_{table} ON {table}({keys})")
    db.execute("CREATE INDEX idx_route ON flights(origin,month,day)")
    db.execute("CREATE INDEX idx_airline ON flights(carrier,month)")
    db.commit()


def formula(db, folder):
    with zipfile.ZipFile(folder / "f1.zip") as z:
        for name in z.namelist():
            if not name.endswith(".csv"):
                continue
            table = Path(name).stem.removeprefix("f1db-").replace("-", "_")
            assert table.isidentifier()
            path = folder / Path(name).name
            path.write_bytes(z.read(name))
            db.execute(f'CREATE TABLE "{table}" AS SELECT * FROM read_csv(?,header=true,sample_size=-1,all_varchar=true)', [str(path)])


def main():
    with TemporaryDirectory(dir=ROOT) as temp:
        work = Path(temp)
        source = Path(sys.argv[1]) if len(sys.argv) > 1 else work
        fetch(source)
        db = sqlite3.connect(work / "flights.sqlite")
        try:
            nyc(db, source)
        finally:
            db.close()
        with duckdb.connect(str(work / "racing.duckdb")) as db:
            formula(db, source)
        for name in ("flights.sqlite", "racing.duckdb"):
            (ROOT / name).hardlink_to(work / name)


if __name__ == "__main__":
    main()
