// Queries that must run, and traps that must not. Also prove that every listed key is unique in the real data.
import assert from "node:assert/strict";
import {existsSync,readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {inspect} from "../web/guard.mjs";
const models=JSON.parse(readFileSync("hosted/_models.json")).models;
const g="lineitem join orders on l_orderkey=o_orderkey join customer on c_custkey=o_custkey join nation n on n.n_nationkey=c_nationkey join region r on r.r_regionkey=n.n_regionkey";
const rev="sum(l_extendedprice*(1-l_discount))";
// [should run, dataset, SQL, measures]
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
[0,"commerce",`select count(*) as order_count from orders join lineitem on l_orderkey=o_orderkey`,["order_count"]],
[0,"commerce",`select sum(case when o_orderpriority='1-URGENT' then 1 else 0 end) as urgent_orders from orders join lineitem on l_orderkey=o_orderkey`,["urgent_orders"]],
[1,"commerce",`select count(distinct case when o_orderpriority='1-URGENT' then o_orderkey end) as urgent_orders,count(*) as order_lines,sum(case when n_name='CHINA' then 1 else 0 end) as china_deliveries,avg(o_orderpriority='1-URGENT') as urgent_order_share from ${g}`,["urgent_orders","order_lines","china_deliveries","urgent_order_share"]],
[0,"racing",`select sum(circuitType='STREET') as street_races from races r join races_race_results f on f.raceId=r.id`,["street_races"]],
[0,"commerce",`with t as (select l_orderkey as k,${rev} as rev from lineitem group by 1) select sum(rev) as revenue from (select distinct k,l_shipmode,rev from t join lineitem on l_orderkey=k) x`,["revenue"]],
[0,"commerce",`with t as (select l_orderkey as k,${rev} as rev from lineitem group by 1), x(a,b,c) as (select k,l_shipmode,rev from t join lineitem on l_orderkey=k group by 1,2,3) select sum(c) as revenue from x`,["revenue"]],
[1,"commerce",`with x as (select o_custkey as c,strftime('%Y',o_orderdate) as y from orders group by 1,2) select y,count(c) as active_customers from x group by y`,["active_customers"]],
[0,"commerce",`select sum(v) as v from (select sum(l_extendedprice) as v from lineitem) a, (select o_orderkey as k from orders limit 1, 100) b`,["v"]],
[1,"commerce",`select sum(v) as v from (select sum(l_extendedprice) as v from lineitem) a, (select o_orderkey as k from orders limit 100, 1) b`,["v"]],
[1,"commerce",`select l_shipmode,avg(julianday(l_receiptdate)-julianday(o_orderdate)) as avg_days,sum(julianday(l_receiptdate)-julianday(o_orderdate)) as total_days from lineitem join orders on o_orderkey=l_orderkey group by l_shipmode`,["avg_days","total_days"]],
[1,"commerce",`select avg(l_extendedprice/l_quantity-ps_supplycost) as unit_margin from lineitem join partsupp on ps_partkey=l_partkey and ps_suppkey=l_suppkey`,["unit_margin"]],
[0,"commerce",`select avg(l_extendedprice/l_quantity-ps_supplycost) as unit_margin from lineitem join partsupp on ps_partkey=l_partkey`,["unit_margin"]],
[0,"flights",`select avg(p.seats) as seats from flights f join planes p on p.tailnum=f.tailnum`,["seats"]],
[0,"commerce",`select sum(l_quantity-o_custkey) as x from lineitem join orders on o_orderkey=l_orderkey`,["x"]],
[1,"racing",`select avg((julianday(r.date)-julianday(d.dateOfBirth))/365.25) as avg_age from races_race_results f join races r on r.id=f.raceId join drivers d on d.id=f.driverId where cast(f.positionNumber as integer)=1`,["avg_age"]],
[1,"commerce",`select count(*) as customers from customer left join orders on o_custkey=c_custkey where o_orderkey is null and o_custkey is null`,["customers"]],
[0,"commerce",`select count(*) as customers from customer left join orders on o_custkey=c_custkey where o_orderpriority is null`,["customers"]],
[1,"commerce",`select strftime('%Y',o_orderdate) as year,count(*) as orders from orders where year='1997' group by year`,["orders"]],
[1,"commerce",`select n_name,group_concat(distinct c_mktsegment) as segments from nation join customer on c_nationkey=n_nationkey group by n_name`,["segments"]],
[1,"commerce",`select count(*) as customers from customer left join orders on o_custkey=c_custkey where o_orderkey is null`,["customers"]],
[1,"commerce",`select n_name,count(c.c_custkey) as customers from customer c join nation on n_nationkey=c_nationkey left join orders on o_custkey=c_custkey where o_orderkey is null group by 1`,["customers"]],
[1,"commerce",`with x as (select distinct c_custkey,c_mktsegment,strftime('%Y',o_orderdate) as y from customer join orders on o_custkey=c_custkey) select y,c_mktsegment,count(c_custkey) as active_customers from x group by 1,2`,["active_customers"]],
[0,"commerce",`with x as (select distinct c_custkey,c_mktsegment,strftime('%Y',o_orderdate) as y from customer join orders on o_custkey=c_custkey) select c_mktsegment,count(c_custkey) as active_customers from x group by 1`,["active_customers"]],
[1,"flights",`with x as (select distinct f.carrier,p.tailnum,p.seats from flights f join planes p on p.tailnum=f.tailnum) select carrier,avg(seats) as seats from x group by carrier`,["seats"]],
[1,"flights",`with x as (select f.carrier,max(p.seats) as largest from flights f join planes p on p.tailnum=f.tailnum group by 1) select avg(largest) as average_largest from x`,["average_largest"]],
[1,"racing",`with x as (select distinct r.year,d.id,d.dateOfBirth as b from races_race_results f join races r on r.id=f.raceId join drivers d on d.id=f.driverId) select year,count(id) as drivers,avg(year-cast(strftime('%Y',b) as integer)) as age from x group by year`,["drivers"]],
[0,"commerce",`with t as (select l_orderkey as k,${rev} as rev from lineitem group by 1), x as (select distinct k,l_shipmode,rev from t join lineitem on l_orderkey=k), y as (select k,l_shipmode,rev from x group by 1,2,3) select sum(rev) as revenue from y`,["revenue"]],
[0,"commerce",`with t as (select l_orderkey as k,${rev} as rev from lineitem group by 1), x as (select k,l_shipmode,max(rev) as rev from t join lineitem on l_orderkey=k group by 1,2) select sum(rev) as revenue from x`,["revenue"]],
[0,"commerce",`with x as (select distinct l_orderkey as k,l_shipmode,sum(l_extendedprice) over (partition by l_orderkey) as rev from lineitem) select sum(rev) as revenue from x`,["revenue"]],
[0,"commerce",`with x as (select l_orderkey as k,sum(l_extendedprice) over (partition by l_orderkey) as rev from lineitem) select sum(rev) as revenue from x`,["revenue"]],
[1,"commerce",`with x as (select distinct l_orderkey as k,sum(l_extendedprice) over (partition by l_orderkey) as rev from lineitem) select sum(rev) as revenue from x`,["revenue"]],
[1,"commerce",`with x as (select n_name as c,${rev} as v,sum(${rev}) over () as t from ${g} group by 1) select c,v/t as share_rate from x`,["share_rate"]],
[0,"commerce",`with t as (select l_orderkey as k,${rev} as rev from lineitem group by 1) select avg(coalesce(t.rev,l_extendedprice)) as avg_order_value from lineitem l left join t on t.k=l.l_orderkey`,["avg_order_value"]],
[0,"commerce",`select count(*) as orders_placed from orders join lineitem on l_orderkey=o_orderkey`,["orders_placed"]],
[0,"commerce",`select count(*) as orders_shipped from orders join lineitem on l_orderkey=o_orderkey`,["orders_shipped"]],
[0,"commerce",`select count(*) as order_volume from orders join lineitem on l_orderkey=o_orderkey`,["order_volume"]],
[0,"commerce",`select count(*) as orderCount from orders join lineitem on l_orderkey=o_orderkey`,["orderCount"]],
[0,"commerce",`select count(*) as total_orders from orders join lineitem on l_orderkey=o_orderkey`,["total_orders"]],
[1,"commerce",`select count(*) as lines_per_order,count(*) as urgent_order_items from orders join lineitem on l_orderkey=o_orderkey`,["lines_per_order"]],
[1,"racing",`select d.name,count(*) as driver_wins from races_race_results f join drivers d on d.id=f.driverId join races r on r.id=f.raceId join constructors c on c.id=f.constructorId where cast(f.positionNumber as integer)=1 group by d.id,d.name`,["driver_wins"]],
[1,"racing",`select d.name,count(*) as race_wins from races_race_results f join drivers d on d.id=f.driverId join races r on r.id=f.raceId join constructors c on c.id=f.constructorId where cast(f.positionNumber as integer)=1 group by d.id,d.name`,["race_wins"]],
[1,"racing",`select d.name,count(*) as race_starts from races_race_results f join drivers d on d.id=f.driverId join races r on r.id=f.raceId join constructors c on c.id=f.constructorId where cast(f.positionNumber as integer)=1 group by d.id,d.name`,["race_starts"]],
[1,"racing",`select d.name,count(*) as constructor_podiums from races_race_results f join drivers d on d.id=f.driverId join races r on r.id=f.raceId join constructors c on c.id=f.constructorId where cast(f.positionNumber as integer)=1 group by d.id,d.name`,["constructor_podiums"]],
[1,"commerce",`select s_name,count(*) as supplier_shipments from lineitem join supplier on s_suppkey=l_suppkey join nation on n_nationkey=s_nationkey group by s_name`,["supplier_shipments"]],
[1,"commerce",`select s_name,count(*) as nation_shipments from lineitem join supplier on s_suppkey=l_suppkey join nation on n_nationkey=s_nationkey group by s_name`,["nation_shipments"]],
[1,"flights",`select a.name,sum(f.arr_delay>=15) as airline_delays,1.0*sum(f.arr_delay>=15)/count(*) as airline_delay_rate from flights f join airlines a on a.carrier=f.carrier group by a.name`,["airline_delays","airline_delay_rate"]],
// The reported refusal of accuracy question flights-14: each flight has one aircraft, so its seats count once per flight.
[1,"flights",`select f.carrier,avg(p.seats) as average_seats_per_flight from flights f join planes p on p.tailnum=f.tailnum group by f.carrier`,["average_seats_per_flight"]],
[1,"flights",`select avg(f.arr_delay) as average_delay,avg(p.seats) as average_seats_per_flight from flights f join planes p on p.tailnum=f.tailnum`,["average_delay","average_seats_per_flight"]],
[0,"flights",`select avg(p.seats) as average_seats_per_flight,avg(p.year) as average_year from flights f join planes p on p.tailnum=f.tailnum`,["average_seats_per_flight","average_year"]],
[0,"flights",`select avg(p.seats) as average_seats_per_plane from flights f join planes p on p.tailnum=f.tailnum`,["average_seats_per_plane"]],
[0,"flights",`select sum(p.seats) as seats_per_flight from flights f join planes p on p.tailnum=f.tailnum`,["seats_per_flight"]],
[0,"flights",`select avg(p.seats) as average_seats_per_flight from flights f join planes p on p.tailnum=f.tailnum join weather w on w.origin=f.origin and w.day=f.day`,["average_seats_per_flight"]],
[0,"flights",`with t as (select tailnum,sum(distance) as miles from flights group by 1) select avg(t.miles) as average_miles_per_flight from flights f join t on t.tailnum=f.tailnum`,["average_miles_per_flight"]],
[0,"racing",`select avg(d.totalRaceWins) as average_wins_per_driver from races_race_results f join drivers d on d.id=f.driverId`,["average_wins_per_driver"]],
// SQLite: misuse of aggregate. The total can sit under a comparison, a function or an output name.
...["sum(l_quantity)>1","total>1","not total>1","l_orderkey=1 or coalesce(sum(l_quantity),0)>1","count(*)>1","l_quantity between 1 and avg(l_quantity)","l_quantity in (max(l_quantity))",
  "case when min(l_quantity)=1 then 1 else 0 end=1","exists (select 1 from orders where o_orderkey<sum(o_orderkey))"]
  .map(x=>[0,"commerce",`select l_shipmode,sum(l_quantity) as total from lineitem where ${x} group by l_shipmode`,["total"]]),
[0,"commerce",`select count(*) as order_lines from lineitem join orders on o_orderkey=l_orderkey and sum(l_quantity)>1`,["order_lines"]],
// A total from a finished query, a window from a CTE and a two-value max are plain values.
[1,"commerce",`select l_shipmode,sum(l_quantity) as total from lineitem group by l_shipmode having sum(l_quantity)>1`,["total"]],
[1,"commerce",`with x as (select l_shipmode,sum(l_quantity) as total from lineitem group by l_shipmode) select l_shipmode,total from x where total>1`,["total"]],
[1,"commerce",`with x as (select l_orderkey,l_quantity,sum(l_quantity) over (partition by l_orderkey) as total from lineitem) select l_orderkey,l_quantity from x where total>1`,["l_quantity"]],
// A subquery may compare with a total of the query around it. Its FILTER counts too, and so does a subquery inside it.
[1,"commerce",`select o_custkey,(select sum(l_quantity) from lineitem where l_orderkey<count(*) filter (where o_orderkey>1)) as total from orders group by o_custkey`,["total"]],
[0,"commerce",`select o_custkey,(select sum(l_quantity) from lineitem where l_orderkey<sum(o_orderkey) filter (where l_quantity>1)) as total from orders group by o_custkey`,["total"]],
[1,"commerce",`select o_custkey,(select sum(l_quantity) from lineitem where l_orderkey=max((select o_orderkey))) as total from orders group by o_custkey`,["total"]],
[1,"commerce",`select o_custkey,(select sum(l_quantity) from lineitem where l_orderkey=max(o_orderkey)) as total from orders group by o_custkey`,["total"]],
[1,"commerce",`select o_custkey,(select sum(l_quantity) from lineitem join supplier on s_suppkey=l_suppkey and l_orderkey=max(o_orderkey)) as total from orders group by o_custkey`,["total"]],
[1,"commerce",`select l_shipmode,sum(l_quantity) as total from lineitem group by l_shipmode having (select count(*) from orders where o_orderkey>sum(l_quantity))>0`,["total"]],
[1,"commerce",`select count(*) as order_lines from lineitem where max(l_quantity,5)>5 and l_quantity<(select avg(l_quantity) from lineitem)`,["order_lines"]],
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
for(const sql of ["select round(avg(l_receiptdate>l_commitdate)) as v from lineitem","select sum(l_extendedprice*(1-round(l_discount))) as v from lineitem",
  "select sum(l_extendedprice*(1-l_discount)) as v from (select distinct l_extendedprice,l_discount from lineitem) x",
  "select sum(l_extendedprice*(1-l_discount)-l_quantity*x.ps_supplycost) as v from lineitem join (select ps_partkey,ps_supplycost from partsupp group by ps_partkey) x on x.ps_partkey=l_partkey"])
  assert.deepEqual(badge("commerce",sql,"v"),{},"A changed formula is not reviewed: "+sql);
assert.deepEqual(badge("commerce",`select ${rev} as v,count(*) as n from (select l_extendedprice,l_discount from lineitem limit 100) x`,"v","n"),{});
assert.deepEqual(badge("racing","select avg(coalesce(cast(positionNumber as text) between 1 and 3,0)) as v from races_race_results","v"),{});
assert.deepEqual(badge("racing","select avg(coalesce(cast(positionNumber as int) between 1 and 3,0)) as v from races_race_results","v"),{v:"podium_rate"});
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
