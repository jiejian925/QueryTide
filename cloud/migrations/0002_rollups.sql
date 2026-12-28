-- Daily totals for common Commerce questions. See web/rollup.mjs for the queries that use them.
-- Each year is a separate statement to stay inside the D1 time limit.
-- The last statement marks the totals ready only when they add up to the order lines.
-- If the Commerce tables are ever reloaded, drop these four tables first and run this file again after.
CREATE TABLE qt_rollup(id INTEGER PRIMARY KEY, ready INTEGER NOT NULL);
CREATE TABLE rollup_order_day (
  o_orderdate TEXT NOT NULL,
  n_name TEXT NOT NULL,
  r_name TEXT NOT NULL,
  rollup_revenue REAL NOT NULL,
  rollup_cost REAL NOT NULL,
  rollup_quantity REAL NOT NULL,
  rollup_lines INTEGER NOT NULL,
  rollup_late INTEGER NOT NULL,
  rollup_orders INTEGER NOT NULL,
  PRIMARY KEY (o_orderdate,n_name)
) WITHOUT ROWID;
INSERT INTO rollup_order_day SELECT o_orderdate,n_name,r_name,
  round(sum(l_extendedprice*(1-l_discount)),4),round(sum(l_quantity*ps_supplycost),4),
  sum(l_quantity),count(*),sum(l_receiptdate>l_commitdate),count(DISTINCT l_orderkey)
FROM lineitem JOIN orders ON o_orderkey=l_orderkey JOIN customer ON c_custkey=o_custkey JOIN nation ON n_nationkey=c_nationkey JOIN region ON r_regionkey=n_regionkey
  JOIN partsupp ON ps_partkey=l_partkey AND ps_suppkey=l_suppkey
WHERE o_orderdate>='1992-01-01' AND o_orderdate<'1993-01-01' GROUP BY o_orderdate,n_name;
INSERT INTO rollup_order_day SELECT o_orderdate,n_name,r_name,
  round(sum(l_extendedprice*(1-l_discount)),4),round(sum(l_quantity*ps_supplycost),4),
  sum(l_quantity),count(*),sum(l_receiptdate>l_commitdate),count(DISTINCT l_orderkey)
FROM lineitem JOIN orders ON o_orderkey=l_orderkey JOIN customer ON c_custkey=o_custkey JOIN nation ON n_nationkey=c_nationkey JOIN region ON r_regionkey=n_regionkey
  JOIN partsupp ON ps_partkey=l_partkey AND ps_suppkey=l_suppkey
WHERE o_orderdate>='1993-01-01' AND o_orderdate<'1994-01-01' GROUP BY o_orderdate,n_name;
INSERT INTO rollup_order_day SELECT o_orderdate,n_name,r_name,
  round(sum(l_extendedprice*(1-l_discount)),4),round(sum(l_quantity*ps_supplycost),4),
  sum(l_quantity),count(*),sum(l_receiptdate>l_commitdate),count(DISTINCT l_orderkey)
FROM lineitem JOIN orders ON o_orderkey=l_orderkey JOIN customer ON c_custkey=o_custkey JOIN nation ON n_nationkey=c_nationkey JOIN region ON r_regionkey=n_regionkey
  JOIN partsupp ON ps_partkey=l_partkey AND ps_suppkey=l_suppkey
WHERE o_orderdate>='1994-01-01' AND o_orderdate<'1995-01-01' GROUP BY o_orderdate,n_name;
INSERT INTO rollup_order_day SELECT o_orderdate,n_name,r_name,
  round(sum(l_extendedprice*(1-l_discount)),4),round(sum(l_quantity*ps_supplycost),4),
  sum(l_quantity),count(*),sum(l_receiptdate>l_commitdate),count(DISTINCT l_orderkey)
FROM lineitem JOIN orders ON o_orderkey=l_orderkey JOIN customer ON c_custkey=o_custkey JOIN nation ON n_nationkey=c_nationkey JOIN region ON r_regionkey=n_regionkey
  JOIN partsupp ON ps_partkey=l_partkey AND ps_suppkey=l_suppkey
WHERE o_orderdate>='1995-01-01' AND o_orderdate<'1996-01-01' GROUP BY o_orderdate,n_name;
INSERT INTO rollup_order_day SELECT o_orderdate,n_name,r_name,
  round(sum(l_extendedprice*(1-l_discount)),4),round(sum(l_quantity*ps_supplycost),4),
  sum(l_quantity),count(*),sum(l_receiptdate>l_commitdate),count(DISTINCT l_orderkey)
FROM lineitem JOIN orders ON o_orderkey=l_orderkey JOIN customer ON c_custkey=o_custkey JOIN nation ON n_nationkey=c_nationkey JOIN region ON r_regionkey=n_regionkey
  JOIN partsupp ON ps_partkey=l_partkey AND ps_suppkey=l_suppkey
WHERE o_orderdate>='1996-01-01' AND o_orderdate<'1997-01-01' GROUP BY o_orderdate,n_name;
INSERT INTO rollup_order_day SELECT o_orderdate,n_name,r_name,
  round(sum(l_extendedprice*(1-l_discount)),4),round(sum(l_quantity*ps_supplycost),4),
  sum(l_quantity),count(*),sum(l_receiptdate>l_commitdate),count(DISTINCT l_orderkey)
FROM lineitem JOIN orders ON o_orderkey=l_orderkey JOIN customer ON c_custkey=o_custkey JOIN nation ON n_nationkey=c_nationkey JOIN region ON r_regionkey=n_regionkey
  JOIN partsupp ON ps_partkey=l_partkey AND ps_suppkey=l_suppkey
WHERE o_orderdate>='1997-01-01' AND o_orderdate<'1998-01-01' GROUP BY o_orderdate,n_name;
INSERT INTO rollup_order_day SELECT o_orderdate,n_name,r_name,
  round(sum(l_extendedprice*(1-l_discount)),4),round(sum(l_quantity*ps_supplycost),4),
  sum(l_quantity),count(*),sum(l_receiptdate>l_commitdate),count(DISTINCT l_orderkey)
FROM lineitem JOIN orders ON o_orderkey=l_orderkey JOIN customer ON c_custkey=o_custkey JOIN nation ON n_nationkey=c_nationkey JOIN region ON r_regionkey=n_regionkey
  JOIN partsupp ON ps_partkey=l_partkey AND ps_suppkey=l_suppkey
WHERE o_orderdate>='1998-01-01' AND o_orderdate<'1999-01-01' GROUP BY o_orderdate,n_name;
CREATE TABLE rollup_receipt_day (
  l_receiptdate TEXT NOT NULL,
  n_name TEXT NOT NULL,
  r_name TEXT NOT NULL,
  rollup_revenue REAL NOT NULL,
  rollup_cost REAL NOT NULL,
  rollup_quantity REAL NOT NULL,
  rollup_lines INTEGER NOT NULL,
  rollup_late INTEGER NOT NULL,
  PRIMARY KEY (l_receiptdate,n_name)
) WITHOUT ROWID;
INSERT INTO rollup_receipt_day SELECT l_receiptdate,n_name,r_name,
  round(sum(l_extendedprice*(1-l_discount)),4),round(sum(l_quantity*ps_supplycost),4),
  sum(l_quantity),count(*),sum(l_receiptdate>l_commitdate)
FROM lineitem JOIN orders ON o_orderkey=l_orderkey JOIN customer ON c_custkey=o_custkey JOIN nation ON n_nationkey=c_nationkey JOIN region ON r_regionkey=n_regionkey
  JOIN partsupp ON ps_partkey=l_partkey AND ps_suppkey=l_suppkey
WHERE l_receiptdate>='1992-01-01' AND l_receiptdate<'1993-01-01' GROUP BY l_receiptdate,n_name;
INSERT INTO rollup_receipt_day SELECT l_receiptdate,n_name,r_name,
  round(sum(l_extendedprice*(1-l_discount)),4),round(sum(l_quantity*ps_supplycost),4),
  sum(l_quantity),count(*),sum(l_receiptdate>l_commitdate)
FROM lineitem JOIN orders ON o_orderkey=l_orderkey JOIN customer ON c_custkey=o_custkey JOIN nation ON n_nationkey=c_nationkey JOIN region ON r_regionkey=n_regionkey
  JOIN partsupp ON ps_partkey=l_partkey AND ps_suppkey=l_suppkey
WHERE l_receiptdate>='1993-01-01' AND l_receiptdate<'1994-01-01' GROUP BY l_receiptdate,n_name;
INSERT INTO rollup_receipt_day SELECT l_receiptdate,n_name,r_name,
  round(sum(l_extendedprice*(1-l_discount)),4),round(sum(l_quantity*ps_supplycost),4),
  sum(l_quantity),count(*),sum(l_receiptdate>l_commitdate)
FROM lineitem JOIN orders ON o_orderkey=l_orderkey JOIN customer ON c_custkey=o_custkey JOIN nation ON n_nationkey=c_nationkey JOIN region ON r_regionkey=n_regionkey
  JOIN partsupp ON ps_partkey=l_partkey AND ps_suppkey=l_suppkey
WHERE l_receiptdate>='1994-01-01' AND l_receiptdate<'1995-01-01' GROUP BY l_receiptdate,n_name;
INSERT INTO rollup_receipt_day SELECT l_receiptdate,n_name,r_name,
  round(sum(l_extendedprice*(1-l_discount)),4),round(sum(l_quantity*ps_supplycost),4),
  sum(l_quantity),count(*),sum(l_receiptdate>l_commitdate)
FROM lineitem JOIN orders ON o_orderkey=l_orderkey JOIN customer ON c_custkey=o_custkey JOIN nation ON n_nationkey=c_nationkey JOIN region ON r_regionkey=n_regionkey
  JOIN partsupp ON ps_partkey=l_partkey AND ps_suppkey=l_suppkey
WHERE l_receiptdate>='1995-01-01' AND l_receiptdate<'1996-01-01' GROUP BY l_receiptdate,n_name;
INSERT INTO rollup_receipt_day SELECT l_receiptdate,n_name,r_name,
  round(sum(l_extendedprice*(1-l_discount)),4),round(sum(l_quantity*ps_supplycost),4),
  sum(l_quantity),count(*),sum(l_receiptdate>l_commitdate)
FROM lineitem JOIN orders ON o_orderkey=l_orderkey JOIN customer ON c_custkey=o_custkey JOIN nation ON n_nationkey=c_nationkey JOIN region ON r_regionkey=n_regionkey
  JOIN partsupp ON ps_partkey=l_partkey AND ps_suppkey=l_suppkey
WHERE l_receiptdate>='1996-01-01' AND l_receiptdate<'1997-01-01' GROUP BY l_receiptdate,n_name;
INSERT INTO rollup_receipt_day SELECT l_receiptdate,n_name,r_name,
  round(sum(l_extendedprice*(1-l_discount)),4),round(sum(l_quantity*ps_supplycost),4),
  sum(l_quantity),count(*),sum(l_receiptdate>l_commitdate)
FROM lineitem JOIN orders ON o_orderkey=l_orderkey JOIN customer ON c_custkey=o_custkey JOIN nation ON n_nationkey=c_nationkey JOIN region ON r_regionkey=n_regionkey
  JOIN partsupp ON ps_partkey=l_partkey AND ps_suppkey=l_suppkey
WHERE l_receiptdate>='1997-01-01' AND l_receiptdate<'1998-01-01' GROUP BY l_receiptdate,n_name;
INSERT INTO rollup_receipt_day SELECT l_receiptdate,n_name,r_name,
  round(sum(l_extendedprice*(1-l_discount)),4),round(sum(l_quantity*ps_supplycost),4),
  sum(l_quantity),count(*),sum(l_receiptdate>l_commitdate)
FROM lineitem JOIN orders ON o_orderkey=l_orderkey JOIN customer ON c_custkey=o_custkey JOIN nation ON n_nationkey=c_nationkey JOIN region ON r_regionkey=n_regionkey
  JOIN partsupp ON ps_partkey=l_partkey AND ps_suppkey=l_suppkey
WHERE l_receiptdate>='1998-01-01' AND l_receiptdate<'1999-01-01' GROUP BY l_receiptdate,n_name;
CREATE TABLE rollup_receipt_mode (
  l_receiptdate TEXT NOT NULL,
  l_shipmode TEXT NOT NULL,
  rollup_revenue REAL NOT NULL,
  rollup_cost REAL NOT NULL,
  rollup_quantity REAL NOT NULL,
  rollup_lines INTEGER NOT NULL,
  rollup_late INTEGER NOT NULL,
  PRIMARY KEY (l_receiptdate,l_shipmode)
) WITHOUT ROWID;
INSERT INTO rollup_receipt_mode SELECT l_receiptdate,l_shipmode,
  round(sum(l_extendedprice*(1-l_discount)),4),round(sum(l_quantity*ps_supplycost),4),
  sum(l_quantity),count(*),sum(l_receiptdate>l_commitdate)
FROM lineitem JOIN partsupp ON ps_partkey=l_partkey AND ps_suppkey=l_suppkey
WHERE l_receiptdate>='1992-01-01' AND l_receiptdate<'1993-01-01' GROUP BY l_receiptdate,l_shipmode;
INSERT INTO rollup_receipt_mode SELECT l_receiptdate,l_shipmode,
  round(sum(l_extendedprice*(1-l_discount)),4),round(sum(l_quantity*ps_supplycost),4),
  sum(l_quantity),count(*),sum(l_receiptdate>l_commitdate)
FROM lineitem JOIN partsupp ON ps_partkey=l_partkey AND ps_suppkey=l_suppkey
WHERE l_receiptdate>='1993-01-01' AND l_receiptdate<'1994-01-01' GROUP BY l_receiptdate,l_shipmode;
INSERT INTO rollup_receipt_mode SELECT l_receiptdate,l_shipmode,
  round(sum(l_extendedprice*(1-l_discount)),4),round(sum(l_quantity*ps_supplycost),4),
  sum(l_quantity),count(*),sum(l_receiptdate>l_commitdate)
FROM lineitem JOIN partsupp ON ps_partkey=l_partkey AND ps_suppkey=l_suppkey
WHERE l_receiptdate>='1994-01-01' AND l_receiptdate<'1995-01-01' GROUP BY l_receiptdate,l_shipmode;
INSERT INTO rollup_receipt_mode SELECT l_receiptdate,l_shipmode,
  round(sum(l_extendedprice*(1-l_discount)),4),round(sum(l_quantity*ps_supplycost),4),
  sum(l_quantity),count(*),sum(l_receiptdate>l_commitdate)
FROM lineitem JOIN partsupp ON ps_partkey=l_partkey AND ps_suppkey=l_suppkey
WHERE l_receiptdate>='1995-01-01' AND l_receiptdate<'1996-01-01' GROUP BY l_receiptdate,l_shipmode;
INSERT INTO rollup_receipt_mode SELECT l_receiptdate,l_shipmode,
  round(sum(l_extendedprice*(1-l_discount)),4),round(sum(l_quantity*ps_supplycost),4),
  sum(l_quantity),count(*),sum(l_receiptdate>l_commitdate)
FROM lineitem JOIN partsupp ON ps_partkey=l_partkey AND ps_suppkey=l_suppkey
WHERE l_receiptdate>='1996-01-01' AND l_receiptdate<'1997-01-01' GROUP BY l_receiptdate,l_shipmode;
INSERT INTO rollup_receipt_mode SELECT l_receiptdate,l_shipmode,
  round(sum(l_extendedprice*(1-l_discount)),4),round(sum(l_quantity*ps_supplycost),4),
  sum(l_quantity),count(*),sum(l_receiptdate>l_commitdate)
FROM lineitem JOIN partsupp ON ps_partkey=l_partkey AND ps_suppkey=l_suppkey
WHERE l_receiptdate>='1997-01-01' AND l_receiptdate<'1998-01-01' GROUP BY l_receiptdate,l_shipmode;
INSERT INTO rollup_receipt_mode SELECT l_receiptdate,l_shipmode,
  round(sum(l_extendedprice*(1-l_discount)),4),round(sum(l_quantity*ps_supplycost),4),
  sum(l_quantity),count(*),sum(l_receiptdate>l_commitdate)
FROM lineitem JOIN partsupp ON ps_partkey=l_partkey AND ps_suppkey=l_suppkey
WHERE l_receiptdate>='1998-01-01' AND l_receiptdate<'1999-01-01' GROUP BY l_receiptdate,l_shipmode;
INSERT INTO qt_rollup SELECT 1,1 FROM (
  SELECT count(*) AS n,sum(l_extendedprice*(1-l_discount)) AS revenue,count(DISTINCT l_orderkey) AS orders FROM lineitem) AS raw
WHERE n=(SELECT sum(rollup_lines) FROM rollup_order_day)
  AND n=(SELECT sum(rollup_lines) FROM rollup_receipt_day)
  AND n=(SELECT sum(rollup_lines) FROM rollup_receipt_mode)
  AND orders=(SELECT sum(rollup_orders) FROM rollup_order_day)
  AND abs(revenue-(SELECT sum(rollup_revenue) FROM rollup_order_day))<0.01
  AND abs(revenue-(SELECT sum(rollup_revenue) FROM rollup_receipt_day))<0.01
  AND abs(revenue-(SELECT sum(rollup_revenue) FROM rollup_receipt_mode))<0.01;
