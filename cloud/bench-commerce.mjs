// Exercise the legacy manual compiler off-line only. The live model never receives these questions.
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import {compile,finish} from "../web/compiler.mjs";
const db = new DatabaseSync(".querytide/commerce/commerce.sqlite", {readOnly:true});
const schema = JSON.parse(readFileSync("hosted/commerce.schema.json"));
async function ask(plan) {
  const compiled=compile(schema,plan);
  const start=performance.now();
  const rows=db.prepare(compiled.sql).all(...compiled.args);
  return finish(compiled,plan,rows,start);
}
const sales = "l_extendedprice*(1-l_discount)";
const buyer = "lineitem join orders on l_orderkey=o_orderkey join customer on c_custkey=o_custkey";
const geo = buyer+" join nation n on n.n_nationkey=c_nationkey join region r on r.r_regionkey=n.n_regionkey";
const costs = " join partsupp on l_partkey=ps_partkey and l_suppkey=ps_suppkey";
const vendor = " join supplier on s_suppkey=l_suppkey join nation v on v.n_nationkey=s_nationkey";
const tests = [
  ["Orders by segment","segment","orders","c_mktsegment,count(distinct o_orderkey) from "+buyer],
  ["Units by brand","brand","units","p_brand,sum(l_quantity) from lineitem join part on p_partkey=l_partkey"],
  ["Lines by shipping mode","ship_mode","items","l_shipmode,count(*) from lineitem"],
  ["Late rate by buyer country","country","late_rate","n.n_name,avg(l_receiptdate>l_commitdate) from "+geo],
  ["Revenue by year","year","revenue","strftime('%Y',o_orderdate),round(sum("+sales+"),2) from "+buyer],
  ["Profit by segment","segment","gross_profit","c_mktsegment,round(sum("+sales+"-l_quantity*ps_supplycost),2) from "+buyer+costs],
  ["Buyer and supplier countries","country supplier_country","items","n.n_name AS buyer_country,v.n_name AS vendor_country,count(*) from "+geo+vendor],
  ["Order value by region","region","average_order_value","r.r_name,round(sum("+sales+")/count(distinct o_orderkey),2) from "+geo],
  ["Cross-border customers by region","region","customers","r.r_name,count(distinct c_custkey) from "+geo+vendor+" where c_nationkey<>s_nationkey"],
  ["Profit by customer and supplier region","region supplier_region","gross_profit","r.r_name AS buyer_region,g.r_name AS vendor_region,round(sum("+sales+"-l_quantity*ps_supplycost),2) from "+geo+vendor+costs+" join region g on g.r_regionkey=v.n_regionkey"],
];
for (const [i,[title,keys,m,reference]] of tests.entries()) {
  const fields=keys.split(" "), ord=fields.length===1?"1":"1,2";
  const r=await ask({title,fields,measures:[m],limit:1000,
    where:i===8?[{field:"international",value:1}]:[]});
  const expected=db.prepare("select "+reference+" group by "+ord+" order by "+ord).all();
  assert.ok(expected.length && !r.truncated);
  assert.equal(r.rows.length,expected.length);
  for(const [j,row] of expected.entries()){
    const values=Object.values(row);
    assert.equal(values.length,fields.length+1,"Reference fields need distinct column labels");
    assert.deepEqual(fields.map(f=>r.rows[j][f]),values.slice(0,-1));
    assert.ok(Math.abs(r.rows[j][m]-values.at(-1)) < 0.011,title);
  }
  assert.equal(r.chart,fields.length>1?"table":keys==="year"?"line":"horizontal");
  console.log(i<5?"Medium":"Hard",title,r.lineage,r.chart);
}
assert.equal(new Set(Object.values(schema.relations.tables)).size,8);
assert.equal((await ask({measures:["items"]})).lineage.length,1);
await assert.rejects(ask({fields:["country; DROP TABLE orders"]}));
db.close();
