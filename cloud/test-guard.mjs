// Queries that must run, and traps that must not. Also prove that every listed key is unique in the real data.
import assert from "node:assert/strict";
import {existsSync,readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {inspect} from "../web/guard.mjs";
const models=JSON.parse(readFileSync("hosted/_models.json")).models;
const g="lineitem join orders on l_orderkey=o_orderkey join customer on c_custkey=o_custkey join nation n on n.n_nationkey=c_nationkey join region r on r.r_regionkey=n.n_regionkey";
const rev="sum(l_extendedprice*(1-l_discount))";
// [should run, dataset, SQL, measures, reviewed measures]
const cases=[
[1,"commerce",`select r_name,round(${rev},2) as revenue,count(distinct o_orderkey) as orders,count(*) as deliveries from ${g} group by r_name`,["revenue","orders","deliveries"]],
[1,"commerce",`select sum(l_extendedprice*(1-l_discount)-l_quantity*ps_supplycost) as gross_profit from lineitem join partsupp on ps_partkey=l_partkey and l_suppkey=ps_suppkey`,["gross_profit"]],
[0,"commerce",`select sum(l_extendedprice*(1-l_discount)-l_quantity*ps_supplycost) as gross_profit from lineitem join partsupp on ps_partkey=l_partkey`,["gross_profit"]],
[0,"commerce",`select ${rev} as revenue from lineitem join partsupp on ps_partkey=l_partkey`,["revenue"]],
[0,"commerce",`select count(o_orderkey) as orders from orders join lineitem on l_orderkey=o_orderkey`,["orders"]],
[0,"commerce",`select count(*) as orders from orders join lineitem on l_orderkey=o_orderkey`,["orders"]],
[0,"commerce",`with x as (select o_orderkey as k,l_extendedprice as p from orders join lineitem on l_orderkey=o_orderkey join partsupp on ps_partkey=l_partkey) select sum(p) as revenue from x`,["revenue"]],
[1,"commerce",`with x as (select l_orderkey as k,sum(l_extendedprice*(1-l_discount)) as rev from lineitem group by 1), y as (select o_custkey, sum(rev) as rev, count(*) as n from orders join x on k=o_orderkey group by o_custkey) select c_mktsegment, sum(rev) as revenue, sum(n) as n from customer join y on o_custkey=c_custkey group by 1`,["revenue"]],
[1,"commerce",`with x as (select n_name as c, ${rev} as revenue from ${g} group by n_name) select c, revenue, revenue*1.0/sum(revenue) over () as share_rate, rank() over (order by revenue desc) as rk from x order by revenue desc`,["revenue","share_rate","rk"]],
[0,"commerce",`with a as (select ps_partkey, sum(ps_supplycost) as c from partsupp group by 1) select sum(a.c) as cost from a join lineitem on l_partkey=a.ps_partkey`,["cost"]],
[1,"commerce",`select c_name,count(o_orderkey) as n from customer left join orders on o_custkey=c_custkey group by c_name`,["n"]],
[0,"commerce",`select c_name,count(*) as n from customer left join orders on o_custkey=c_custkey group by c_name`,["n"]],
[1,"commerce",`select c_name,sum(l_quantity) as n from customer left join orders on o_custkey=c_custkey left join lineitem on l_orderkey=o_orderkey group by c_name`,["n"]],
[0,"commerce",`select sum(case when l_shipmode='SHIP' then ps_supplycost else 0 end) as x from lineitem join partsupp on ps_partkey=l_partkey and ps_suppkey=l_suppkey`,["x"]],
[1,"commerce",`select strftime('%Y-%m',o_orderdate) as month, ${rev} as revenue, lag(${rev}) over (order by strftime('%Y-%m',o_orderdate)) as prior from orders o join lineitem l on o.o_orderkey=l.l_orderkey where o_orderdate>=? and o_orderdate<? group by strftime('%Y-%m',o_orderdate) order by month`,["revenue","prior"]],
[1,"commerce",`select avg(l_receiptdate>l_commitdate) as late_rate from lineitem where l_shipmode in (?,?)`,["late_rate"]],
[1,"commerce",`select n_name from nation where exists (select 1 from customer where c_nationkey=n_nationkey) and n_regionkey=(select r_regionkey from region where r_name='ASIA')`,[]],
[1,"commerce",`select count(*) as customers from customer c where (select count(*) from orders o where o.o_custkey=c.c_custkey)>10`,["customers"]],
[1,"commerce",`select b.n_name as buyer,s.n_name as seller,${rev} as revenue from lineitem join orders on o_orderkey=l_orderkey join customer on c_custkey=o_custkey join nation b on b.n_nationkey=c_nationkey join supplier on s_suppkey=l_suppkey join nation s on s.n_nationkey=s_nationkey group by b.n_name,s.n_name`,["revenue"]],
[1,"commerce",`select avg(v) as average_order_value from (select l_orderkey,${rev} as v from lineitem group by l_orderkey) t`,["average_order_value"]],
[0,"commerce",`select sum(distinct ps_supplycost) as x from partsupp`,["x"]],
[0,"commerce",`select sum(x) as t from (select ps_supplycost as x from partsupp join lineitem on l_partkey=ps_partkey and l_suppkey=ps_suppkey union all select 1 from region) z`,["t"]],
[1,"commerce",`select sum(x) as t from (select o_orderkey, 1 as x from orders union all select l_orderkey, 2 from lineitem) z`,["t"]],
[1,"commerce",`select a.y as year,a.rev,b.rev as prior from (select strftime('%Y',l_receiptdate) as y,${rev} as rev from lineitem group by 1) a left join (select strftime('%Y',l_receiptdate) as y,${rev} as rev from lineitem group by 1) b on b.y=a.y-1`,["rev","prior"]],
[0,"commerce",`select nope from orders`,[]],
[1,"delivery",`select state,avg(actual>promised) as late_rate,sum(actual>promised) as late,count(*) as orders from orders join shipments using(order_id) group by state`,["late_rate","late","orders"]],
[1,"flights",`select a.name,count(*) as flights,avg(f.arr_delay>=15) as delay_rate from flights f left join airlines a using(carrier) left join weather w on w.origin=f.origin and w.time_hour=f.time_hour where w.precip>0 group by a.name`,["flights","delay_rate"]],
[0,"flights",`select count(*) as n from flights f join weather w on w.origin=f.origin and w.year=f.year and w.month=f.month and w.day=f.day`,["n"]],
[1,"racing",`select r.year as season,count(*) as results,count(distinct f.driverId) as drivers from races_race_results f join drivers d on d.id=f.driverId join races r on r.id=f.raceId where d.nationalityCountryId='china' group by r.year order by r.year`,["results","drivers"]],
[0,"racing",`select d.name,sum(cast(f.points as real)) as points from races_race_results f join drivers d on d.id=f.driverId join races_pit_stops p on p.raceId=f.raceId and p.driverId=f.driverId group by d.name`,["points"]],
[1,"racing",`with s as (select raceId,driverId,count(*) as stops from races_pit_stops group by raceId,driverId) select coalesce(s.stops,0) as stops,avg(coalesce(cast(f.positionNumber as integer) between 1 and 3,0)) as podium_rate,count(*) as n from races_race_results f left join s on s.raceId=f.raceId and s.driverId=f.driverId group by 1`,["podium_rate","n"]],
[1,"racing",`select c.name,sum(cast(positionNumber as integer)=1) as wins from races_race_results f join constructors c on c.id=f.constructorId group by c.id,c.name order by wins desc limit 5`,["wins"]],
];
for(const [runs,db,sql,measures] of cases){
  if(!runs)assert.throws(()=>inspect(models[db],sql,measures),/^Error: (Check|Use) /,sql);
  else inspect(models[db],sql,measures);
}
const badge=(db,sql,...m)=>inspect(models[db],sql,m).reviewed;
assert.deepEqual(badge("commerce",`select r_name,round(${rev},2) as revenue,count(distinct o_orderkey) as orders,count(*) as deliveries from ${g} group by r_name`,"revenue","orders","deliveries"),{revenue:"revenue",orders:"orders",deliveries:"deliveries"});
assert.deepEqual(badge("commerce","select sum(l_extendedprice) as revenue from lineitem","revenue"),{},"A name alone is not a reviewed formula");
assert.deepEqual(badge("commerce","select sum(case when l_shipmode='SHIP' then l_extendedprice*(1-l_discount) end) as revenue from lineitem","revenue"),{});
assert.deepEqual(badge("commerce","select count(*) as deliveries from customer","deliveries"),{});
assert.deepEqual(badge("commerce",`with x as (select ${rev} as v from lineitem) select v as total from x`,"total"),{total:"revenue"});
assert.throws(()=>inspect(models.commerce,"with a as (select 1 as x from orders),"+Array.from({length:12},(_,i)=>`${"bcdefghijklm"[i]} as (select p.x from ${"abcdefghijklm"[i]} p join ${"abcdefghijklm"[i]} q on p.x=q.x)`).join(",")+" select x from m"),/fewer nested/);
let keys=0;
for(const [name,model] of Object.entries(models)){
  const file=name==="commerce"?".querytide/commerce/commerce.sqlite":".querytide/replicas/"+name+".sqlite";
  if(!existsSync(file)){console.log("Skipped",name,"keys. Its database is not built.");continue}
  const db=new DatabaseSync(file,{readOnly:true});
  for(const [table,sets] of Object.entries(model.keys))for(const key of sets){
    const cols=key.map(c=>`"${c}"`).join(",");
    const repeat=db.prepare(`select 1 from "${table}" group by ${cols} having count(*)>1 limit 1`).get();
    const blank=db.prepare(`select 1 from "${table}" where ${key.map(c=>`"${c}" is null`).join(" or ")} limit 1`).get();
    assert(!repeat&&!blank,`${name}.${table} (${key}) is not a unique key`);
    keys++;
  }
  db.close();
}
console.log(cases.length,"join checks passed.",keys,"unique keys confirmed in the data");
