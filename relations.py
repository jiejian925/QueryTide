"""Project only the public columns and enforce many-to-one edges at build time."""
import re

# alias, source, parent, parent keys, unique target keys
EDGES = {
    "flights": [
        ("a", "airlines", "f", "carrier", "carrier"),
        ("o", "airports", "f", "origin", "faa"),
        ("t", "airports", "f", "dest", "faa"),
        ("p", "planes", "f", "tailnum", "tailnum"),
        ("w", "weather", "f", "origin time_hour", "origin time_hour"),
    ],
    "racing": [
        ("r", "races", "f", "raceId", "id"),
        ("d", "drivers", "f", "driverId", "id"),
        ("c", "constructors", "f", "constructorId", "id"),
        ("t", "circuits", "r", "circuitId", "id"),
        ("s", "pit_counts", "f", "raceId driverId", "raceId driverId"),
    ],
    "commerce": [
        ("o", "orders", "f", "l_orderkey", "o_orderkey"),
        ("c", "customer", "o", "o_custkey", "c_custkey"),
        ("n", "nation", "c", "c_nationkey", "n_nationkey"),
        ("r", "region", "n", "n_regionkey", "r_regionkey"),
        ("p", "part", "f", "l_partkey", "p_partkey"),
        ("s", "supplier", "f", "l_suppkey", "s_suppkey"),
        ("v", "nation", "s", "s_nationkey", "n_nationkey"),
        ("g", "region", "v", "n_regionkey", "r_regionkey"),
        ("b", "partsupp", "f", "l_partkey l_suppkey", "ps_partkey ps_suppkey"),
    ],
}
ROOT = {"flights": "flights", "racing": "races_race_results", "commerce": "lineitem"}


def graph(name, expressions, numeric):
    tables = {"f": ROOT[name]}
    edges = []
    for alias, table, parent, left, right in EDGES[name]:
        tables[alias] = table
        pairs = list(zip(left.split(), right.split(), strict=True))
        edges.append(dict(alias=alias, parent=parent, pairs=pairs))
    columns = {table: set() for table in tables.values()}
    for edge in edges:
        for left, right in edge["pairs"]:
            columns[tables[edge["parent"]]].add(left)
            columns[tables[edge["alias"]]].add(right)
    fields = {}
    for key, expr in expressions.items():
        refs = re.findall(r"\b([a-z])\.(\w+)", expr)
        for alias, col in refs:
            columns[tables[alias]].add(col)
        assert refs, key
        cast = "NUMERIC" if key in numeric else "TEXT"
        fields[key] = dict(sql=f"CAST({expr} AS {cast})", sources=sorted({a for a, _ in refs}))
    return dict(tables=tables, edges=edges, fields=fields,
                columns={k: sorted(v) for k, v in columns.items()})


def snapshot(name, db, target, fields, numeric):
    rel = graph(name, fields, numeric)
    for table, columns in rel["columns"].items():
        source = table
        if table == "pit_counts":
            source = """(SELECT raceId,driverId,count(*) stops FROM races_pit_stops
                         GROUP BY raceId,driverId) AS pit_counts"""
        names = ",".join(f'"{c}"' for c in columns)
        target.execute(f"CREATE TABLE {table} ({names})")
        rows = db.execute(f"SELECT {names} FROM {source}")
        while batch := rows.fetchmany(5000):
            target.executemany(f"INSERT INTO {table} VALUES ({','.join('?'*len(columns))})",
                               [tuple(x if isinstance(x, (str, int, float, bytes, type(None)))
                                      else str(x) for x in row) for row in batch])
    joins = [ROOT[name] + " f"]
    for edge in rel["edges"]:
        a, p = edge["alias"], edge["parent"]
        table = rel["tables"][a]
        keys = ",".join(right for _, right in edge["pairs"])
        target.execute(f"CREATE UNIQUE INDEX IF NOT EXISTS uq_{table} ON {table} ({keys})")
        on = " AND ".join(f"{p}.{l}={a}.{r}" for l, r in edge["pairs"])
        joins.append(f"LEFT JOIN {table} {a} ON {on}")
    select = ", ".join(f'''{v["sql"]} AS "{k}"''' for k, v in rel["fields"].items())
    target.execute("CREATE TEMP VIEW records AS SELECT " + select + " FROM " + " ".join(joins))
    return rel
