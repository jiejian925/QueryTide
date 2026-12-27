"""Build a fresh snapshot offline. Only project-owned SQL is executed here."""
from datetime import date, timedelta
from pathlib import Path
from random import Random
from tempfile import TemporaryDirectory

import duckdb

from .model import EXAMPLE


def generate(db, seed):
    rng = Random(seed)
    rows = []
    for i in range(12000):
        day = date(2018, 1, 1) + timedelta(days=i % 365)
        state = rng.choice(["SP", "SP", "RJ", "MG", "BA"])
        due = day + timedelta(days=8)
        late = rng.random() < (0.08 + 0.15 * (day.month == 6 and state == "SP"))
        actual = due + timedelta(days=1 if late else -rng.randrange(4))
        rows.append((i, state, day, "delivered", actual, due))
    db.execute("INSERT INTO orders SELECT unnest(?), unnest(?), unnest(?), "
               "unnest(?), unnest(?), unnest(?)", [list(col) for col in zip(*rows)])


def materialize(db, version, start, stop):
    count, distinct = db.execute("SELECT count(*), count(DISTINCT order_id) FROM orders").fetchone()
    if count != distinct:
        raise ValueError("Missing or duplicate order ID")
    db.execute("""
        CREATE TABLE delivery AS
        SELECT order_id, coalesce(state, 'UNKNOWN') AS state, purchase_date,
               actual::DATE > promised AS late
        FROM orders WHERE status = 'delivered' AND actual IS NOT NULL
            AND promised IS NOT NULL AND purchase_date IS NOT NULL
    """)
    db.execute("ALTER TABLE delivery ADD PRIMARY KEY (order_id)")
    db.execute("""CREATE TABLE snapshot AS
        SELECT ? AS version, ? AS first_day, ? AS stop_day, count(*) AS total,
          count(*) FILTER (WHERE status='delivered' AND
            (actual IS NULL OR promised IS NULL OR purchase_date IS NULL)) AS missing_dates,
          (SELECT count(*) FROM delivery) AS eligible FROM orders""", [version, start, stop])
    db.execute("DROP TABLE orders")


def build(path: Path, seed=None):
    path.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=path.parent) as folder:
        temp = Path(folder) / "data.duckdb"
        with duckdb.connect(str(temp)) as db:
            fixture = (EXAMPLE / "fixture.sql").read_text()
            db.execute(fixture)
            db.execute("DROP VIEW delivery; DROP TABLE items; DROP TABLE payments")
            if seed is None:
                materialize(db, "fixture-v1", date(2018, 5, 1), date(2018, 7, 2))
            else:
                db.execute("DELETE FROM orders")
                generate(db, seed)
                materialize(db, f"synthetic-v1-{seed}", date(2018, 1, 1), date(2019, 1, 1))
        # Publish only complete snapshots and never overwrite an existing file.
        path.hardlink_to(temp)
