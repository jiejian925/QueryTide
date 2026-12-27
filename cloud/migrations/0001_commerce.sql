CREATE TABLE qt_commerce(id INTEGER PRIMARY KEY, ready INTEGER NOT NULL);
CREATE TABLE lineitem (
  l_commitdate TEXT NOT NULL,
  l_discount REAL NOT NULL,
  l_extendedprice REAL NOT NULL,
  l_linenumber INTEGER NOT NULL,
  l_orderkey INTEGER NOT NULL,
  l_partkey INTEGER NOT NULL,
  l_quantity REAL NOT NULL,
  l_receiptdate TEXT NOT NULL,
  l_shipmode TEXT NOT NULL,
  l_suppkey INTEGER NOT NULL,
  PRIMARY KEY (l_orderkey,l_linenumber)
);
CREATE TABLE orders (
  o_custkey INTEGER NOT NULL,
  o_orderdate TEXT NOT NULL,
  o_orderkey INTEGER NOT NULL,
  o_orderpriority TEXT NOT NULL,
  PRIMARY KEY (o_orderkey)
);
CREATE TABLE customer (
  c_custkey INTEGER NOT NULL,
  c_mktsegment TEXT NOT NULL,
  c_name TEXT NOT NULL,
  c_nationkey INTEGER NOT NULL,
  PRIMARY KEY (c_custkey)
);
CREATE TABLE nation (
  n_name TEXT NOT NULL,
  n_nationkey INTEGER NOT NULL,
  n_regionkey INTEGER NOT NULL,
  PRIMARY KEY (n_nationkey)
);
CREATE TABLE region (
  r_name TEXT NOT NULL,
  r_regionkey INTEGER NOT NULL,
  PRIMARY KEY (r_regionkey)
);
CREATE TABLE part (
  p_brand TEXT NOT NULL,
  p_name TEXT NOT NULL,
  p_partkey INTEGER NOT NULL,
  p_type TEXT NOT NULL,
  PRIMARY KEY (p_partkey)
);
CREATE TABLE supplier (
  s_name TEXT NOT NULL,
  s_nationkey INTEGER NOT NULL,
  s_suppkey INTEGER NOT NULL,
  PRIMARY KEY (s_suppkey)
);
CREATE TABLE partsupp (
  ps_partkey INTEGER NOT NULL,
  ps_suppkey INTEGER NOT NULL,
  ps_supplycost REAL NOT NULL,
  PRIMARY KEY (ps_partkey,ps_suppkey)
);
