"""Build the Global Commerce profile and a reproducible SQLite import outside the site."""
import gzip
import argparse
import json
import sqlite3
import tempfile
from pathlib import Path
from relations import graph

KEYS = {
    "region": "r_regionkey", "nation": "n_nationkey", "customer": "c_custkey",
    "orders": "o_orderkey", "part": "p_partkey", "supplier": "s_suppkey",
    "partsupp": "ps_partkey,ps_suppkey", "lineitem": "l_orderkey,l_linenumber",
}
FIELDS = {
    "order_id": "f.l_orderkey", "line_number": "f.l_linenumber",
    "day": "o.o_orderdate", "month": "substr(o.o_orderdate,1,7)||'-01'",
    "year": "substr(o.o_orderdate,1,4)", "priority": "o.o_orderpriority",
    "customer": "c.c_name", "segment": "c.c_mktsegment", "country": "n.n_name",
    "region": "r.r_name", "product": "p.p_name", "brand": "p.p_brand",
    "product_type": "p.p_type", "supplier": "s.s_name", "supplier_country": "v.n_name",
    "supplier_region": "g.r_name", "ship_mode": "f.l_shipmode",
    "quantity": "f.l_quantity", "unit_cost": "b.ps_supplycost",
    "net_amount": "round(f.l_extendedprice*(1-f.l_discount),4)",
    "late": "CASE WHEN f.l_receiptdate>f.l_commitdate THEN 1 ELSE 0 END",
    "international": "CASE WHEN s.s_nationkey<>c.c_nationkey THEN 1 ELSE 0 END",
}
METRICS = {
    "revenue": "round(sum(net_amount),2)",
    "orders": "count(distinct order_id)", "items": "count(*)",
    "customers": "count(distinct customer)", "units": "sum(quantity)",
    "average_order_value": "round(1.0*sum(net_amount)/nullif(count(distinct order_id),0),2)",
    "gross_profit": "round(sum(net_amount-unit_cost*quantity),2)",
    "margin_rate": "sum(net_amount-unit_cost*quantity)/nullif(1.0*sum(net_amount),0)",
    "late_rate": "avg(late)",
}


def profile(out):
    numeric = "order_id line_number quantity unit_cost net_amount late international".split()
    schema = dict(primary=KEYS, columns=list(FIELDS), numeric=numeric, measures=METRICS,
                  relations=graph("commerce", FIELDS, numeric),
                  values={"segment": ["AUTOMOBILE", "BUILDING", "FURNITURE", "HOUSEHOLD", "MACHINERY"]},
                  note="One line item. Dates use order date. Country and region are customer geography. "
                       "Net sales exclude tax after discount. Profit uses synthetic unit supply cost. "
                       "Orders count distinct orders in the selection. Late means receipt after commitment. "
                       "Use international = 1 for cross-border orders. Minimum counts lines.")
    (out / "commerce.schema.json").write_text(json.dumps(schema))
    (out / "commerce.json").write_text(json.dumps(dict(
        catalog=dict(dataset="commerce", metrics=METRICS, dimensions=list(FIELDS)),
        snapshot=dict(version="TPC-H derived · SF 0.45"))))


def generate(out, scale):
    import duckdb
    out.mkdir(exist_ok=True, parents=True)
    dest = out / "commerce.sqlite"
    if dest.exists():
        raise FileExistsError("Use an empty output directory")
    db = duckdb.connect()
    # Bootstrap the signed binary without a second extension for HTTPS.
    from urllib.request import urlopen
    platform = db.execute("PRAGMA platform").fetchone()[0]
    version = db.execute("SELECT version()").fetchone()[0]
    url = f"https://extensions.duckdb.org/{version}/{platform}/tpch.duckdb_extension.gz"
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "tpch.duckdb_extension"
        with urlopen(url, timeout=90) as response:
            path.write_bytes(gzip.decompress(response.read()))
        db.execute("LOAD '" + str(path).replace("'", "''") + "'")
    db.execute(f"CALL dbgen(sf={scale})")
    con = sqlite3.connect(dest)
    counts, size = {}, 0
    for table, keys in KEYS.items():
        with tempfile.TemporaryDirectory() as tmp:
            file = Path(tmp) / "raw.csv"
            db.execute(f"COPY {table} TO '{file}' (FORMAT CSV, HEADER false, DELIMITER '|')")
            size += file.stat().st_size
        info = db.execute(f"DESCRIBE {table}").fetchall()
        cols = [f'{k} ' + ('INTEGER' if 'INT' in typ else 'REAL' if 'DECIMAL' in typ else 'TEXT')
                for k, typ, *_ in info]
        con.execute(f"CREATE TABLE {table} ({','.join(cols)}, PRIMARY KEY ({keys}))")
        cursor = db.execute(f"SELECT * FROM {table}")
        while rows := cursor.fetchmany(10000):
            con.executemany(f"INSERT INTO {table} VALUES ({','.join('?'*len(cols))})",
                            (tuple(v if isinstance(v, (int, str)) or v is None else str(v)
                                   for v in row) for row in rows))
        counts[table] = con.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
        con.commit()
    if scale == 0.45:
        # Send only modeled columns. The website never needs comments or addresses.
        columns = graph("commerce", FIELDS, [])["columns"]
        with gzip.open(out / "commerce.ndjson.gz", "wt", encoding="utf-8") as stream:
            for table in KEYS:
                cursor = con.execute(f"SELECT {','.join(columns[table])} FROM {table}")
                while rows := cursor.fetchmany(250):
                    print(json.dumps(dict(table=table, rows=rows), separators=(",", ":")), file=stream)
            print(json.dumps(dict(complete=counts)), file=stream)
    con.close()
    db.close()
    report = dict(scale=scale, raw_bytes=size, sqlite_bytes=dest.stat().st_size, rows=counts)
    (out / "manifest.json").write_text(json.dumps(report, indent=2))
    print(report)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--scale", type=float, default=0.45)
    parser.add_argument("--output", type=Path, default=Path(".querytide/commerce"))
    args = parser.parse_args()
    generate(args.output, args.scale)
