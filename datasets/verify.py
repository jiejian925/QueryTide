"""Run the same joined SQL on both engines and compare to unjoined facts."""
from contextlib import closing
import json
import sqlite3

import duckdb

from .analytics import FILES, MODELS, SOURCES, compile_query, connect, replay

TABLES = {
    "flights": ["airlines","airports","weather","planes","flights"],
    "racing": ["races","drivers","constructors","circuits","races_pit_stops","races_race_results"]
}


def mirror(name, source, target):
    for table in TABLES[name]:
        columns = source.execute(f"PRAGMA table_info({table})").fetchall()
        ddl = ", ".join(f'"{col[1]}" '+("DOUBLE" if col[2]=="REAL" else col[2]) for col in columns)
        target.execute(f"CREATE TABLE {table}({ddl})")
        reader = source.execute(f"SELECT * FROM {table}")
        while batch := reader.fetchmany(25000):
            if name == "flights":
                fields = ",".join("unnest(?)" for _ in columns)
                target.execute(f"INSERT INTO {table} SELECT {fields}", [list(c) for c in zip(*batch)])
            else:
                target.executemany(f"INSERT INTO {table} VALUES ({','.join('?' for _ in columns)})",batch)


def verify(name):
    other = duckdb.connect() if name=="flights" else sqlite3.connect(":memory:")
    with closing(connect(name)) as source, closing(other) as target:
        if name=="flights":
            source.set_progress_handler(None, 0)
        mirror(name,source,target)
        key = "f.rownames" if name=="flights" else "f.raceId,f.positionDisplayOrder"
        facts = "flights" if name=="flights" else "races_race_results"
        count = source.execute(f"SELECT COUNT(*) FROM {facts}").fetchone()[0]
        joined = source.execute(f"SELECT COUNT(*) FROM {SOURCES[name]}").fetchone()[0]
        unique = source.execute(f"SELECT COUNT(*) FROM (SELECT {key} FROM {SOURCES[name]} GROUP BY {key}) g").fetchone()[0]
        assert count == joined == unique
        if name == "flights":
            check = "SELECT count(arr_delay),sum(CASE WHEN arr_delay>=15 THEN 1 ELSE 0 END) FROM flights"
            expected = (327346,80100)
        else:
            check = "SELECT count(*),sum(CASE WHEN CAST(positionNumber AS INT) BETWEEN 1 AND 3 THEN 1 ELSE 0 END) FROM races_race_results"
            expected = (27797,3537)
        assert source.execute(check).fetchone()==expected
        results = []
        for label,question,*_ in MODELS[name]["examples"]:
            plan = replay(name,question)
            sql,params = compile_query(name,plan)
            rows = source.execute(sql,params).fetchall()
            copy = target.execute(sql,params).fetchall()
            assert rows and rows == copy, (name,question,rows,copy)
            if label=="Monthly trend":
                assert (sum(r[2] for r in rows),sum(r[1] for r in rows))==expected
            if label=="Circuits":
                assert sum(r[1] for r in rows)==expected[1]
            results.append(dict(example=label,groups=len(rows),exact_match=True))
        return dict(dataset=name,bytes=FILES[name].stat().st_size,base_rows=count,joined_rows=joined,
                    unique_keys=unique,eligible=expected[0],events=expected[1],comparisons=results)


if __name__=="__main__":
    print(json.dumps(dict(duckdb=duckdb.__version__,sqlite=sqlite3.sqlite_version,
                          results=[verify(n) for n in FILES]),indent=2))
