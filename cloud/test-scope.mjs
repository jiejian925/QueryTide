/*
 * How the receipt reads a query, one rule of SQL at a time: AND, OR and NOT, optional joins, bound values, sides, steps and windows.
 * accuracy/pairs.mjs owns the five kinds of mistake. The cases here change how the SQL says something, not what was asked.
 * Source of each rule: the approved answer receipt. It describes the SQL that ran, and a mismatch is named.
 */
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {inspect} from "../web/guard.mjs";
import {receipts} from "../web/receipt.mjs";

const {models}=JSON.parse(readFileSync("hosted/_models.json")), names=JSON.parse(readFileSync("hosted/_names.json"));
/** The receipts of one answer. Each query is SQL, or SQL and its bound values. */
function answer(db,question,...queries){
  return receipts(models[db],names[db]||[],question,null,queries.map(x=>{
    const [sql,parameters=[]]=[x].flat();
    return {sql,parameters,...inspect(models[db],sql)};
  }));
}
const delay="avg(arr_delay>=15) as delay_rate from flights";
const lines="lineitem join orders on o_orderkey=l_orderkey";
const revenue="sum(l_extendedprice*(1-l_discount)) as revenue";
const left="left join customer on c_custkey=o_custkey left join nation on n_nationkey=c_nationkey left join region on r_regionkey=n_regionkey";
const late="avg(l_receiptdate>l_commitdate) as late_rate from lineitem";
const states="orders o join shipments s on s.order_id=o.order_id";
const july="What was the arrival delay rate in July?", jfk="What was the arrival delay rate for flights from JFK?";
const asia="What was net revenue from customers in Asia?", y96="What was total net revenue for orders placed in 1996?";
const monthly="What was the arrival delay rate by month?", mean="What was the average arrival delay in 2013, in minutes?";

const byCarrier="What was the arrival delay rate by carrier?", julyBy="What was the arrival delay rate in July by carrier?";
const windowed=keys=>`select carrier,month,avg(arr_delay>=15) over (partition by ${keys}) as r from flights`;
const counted=keys=>`select carrier,month,origin,arr_delay,count(*) over (partition by ${keys}) as n from flights`, fromJFK="How many flights from JFK were there by carrier?";
const growing="select month,sum(count(*)) over (order by month) as flights from flights group by month";

// [what the warning says, or null for none, dataset, question, query]
const cases=[
  // NOT, OR and AND keep their meaning
  [/July.*query covers.*January/,"flights",july,`select ${delay} where not (month=7)`],
  [/July.*query covers/,"flights",july,`select ${delay} where (month=7)=0`],
  [/also covers other dates/,"flights",july,`select ${delay} where month=7 or origin is not null`],
  [/also covers other dates/,"flights",july,`select ${delay} where not (month<>7 and distance>0)`],
  [null,"flights",july,`select ${delay} where not (month<>7)`],
  [null,"flights",july,`select ${delay} where not (month<7 or month>7)`],
  [/query covers no dates/,"flights","What was the arrival delay rate in July and August?",`select ${delay} where month=7 and month=8`],
  [null,"flights","What was the arrival delay rate in July and August?",`select ${delay} where month=7 or month=8`],
  [null,"flights","What was the arrival delay rate for flights from JFK or LGA?",`select ${delay} where origin='JFK' or origin='LGA'`],
  [/every row where origin is JFK or arrival delay/,"flights",jfk,`select ${delay} where origin='JFK' or arr_delay>60`],
  // A total that chooses its own rows
  [null,"commerce",y96,`select sum(case when o_orderdate>='1996-01-01' and o_orderdate<'1997-01-01' then l_extendedprice*(1-l_discount) else 0 end) as revenue from ${lines}`],
  [/also covers other dates/,"commerce",y96,`select sum(case when o_orderdate>='1996-01-01' or o_orderdate<'1995-01-01' then l_extendedprice*(1-l_discount) else 0 end) as revenue from ${lines}`],
  [null,"commerce",y96,`select sum(l_extendedprice*(1-l_discount)*(o_orderdate>='1996-01-01')*(o_orderdate<'1997-01-01')) as revenue from ${lines}`],
  [/also covers other dates/,"flights","What was the average arrival delay in July?",`select avg(case when month=7 then arr_delay else 0 end) as average_delay from flights`],
  [/Only one part of this rate/,"flights",july,`select 1.0*sum(case when month=7 and arr_delay>=15 then 1 else 0 end)/count(arr_delay) as delay_rate from flights`],
  // A LEFT JOIN keeps the rows its rule does not match
  [/only to look up a joined table/,"commerce",asia,`select ${revenue} from ${lines} ${left} and r_name='ASIA'`],
  [/only to look up a joined table/,"commerce",asia,`select ${revenue} from ${lines} left join (select c_custkey from customer join nation on n_nationkey=c_nationkey join region on r_regionkey=n_regionkey where r_name='ASIA') a on a.c_custkey=o_custkey`],
  [null,"commerce",asia,`select ${revenue} from ${lines} ${left} and r_name='ASIA' where r_name is not null`],
  [null,"commerce",asia,`select ${revenue} from ${lines} ${left} where r_name='ASIA'`],
  [null,"commerce","How many orders did each customer place in 1997?",`select c_custkey,count(o_orderkey) as orders from customer left join orders on o_custkey=c_custkey and o_orderdate>='1997-01-01' and o_orderdate<'1998-01-01' group by c_custkey`],
  // The column and the direction of a value
  [/names “JFK” as the origin/,"flights",jfk,`select ${delay} where dest='JFK'`],
  [/does not leave out “JFK”/,"flights",jfk,`select ${delay} where origin<>'JFK'`],
  [/does not leave out “JFK”/,"flights",jfk,`select ${delay} where not (origin='JFK')`],
  [/does not leave out “JFK”/,"flights",jfk,`select ${delay} where origin not in (select origin from flights where origin='JFK')`],
  [/does not leave out “JFK”/,"flights",jfk,`select ${delay} f where not exists (select 1 from airports a where a.faa=f.origin and a.faa='JFK')`],
  [/leaves out “JFK”/,"flights","What was the arrival delay rate excluding flights from JFK?",`select ${delay} where origin='JFK'`],
  [null,"flights","What was the arrival delay rate excluding flights from JFK?",`select ${delay} where origin<>'JFK'`],
  [null,"flights","What was the arrival delay rate from JFK to BOS?",`select ${delay} where origin='JFK' and dest='BOS'`],
  [/as the destination/,"flights","What was the arrival delay rate to BOS?",`select ${delay} where origin='BOS'`],
  [null,"flights","How does the arrival delay rate at JFK compare with the other airports?",`select case when origin='JFK' then 'JFK' else 'Other' end as airport,sum(case when origin='JFK' then arr_delay>=15 end)*1.0/sum(case when origin='JFK' then arr_delay is not null end) as jfk_rate,sum(case when origin<>'JFK' then arr_delay>=15 end)*1.0/sum(case when origin<>'JFK' then arr_delay is not null end) as other_rate from flights`],
  [/says over 1000/,"flights","What was the arrival delay rate for flights over 1000 miles?",`select ${delay} where distance<1000`],
  // Both ends of a period, for each date
  [/also covers other dates: 1 Jan 1996 to 2 Aug 1998/,"commerce",y96,`select ${revenue} from ${lines} where o_orderdate>='1996-01-01'`],
  [/also covers other dates/,"commerce","What was total net revenue for orders placed in 1996 and received in 1997?",`select ${revenue} from ${lines} where o_orderdate>='1996-01-01' and l_receiptdate>='1997-01-01' and l_receiptdate<'1998-01-01'`],
  [null,"commerce","What was total net revenue for orders placed in 1996 and received in 1997?",`select ${revenue} from ${lines} where o_orderdate>='1996-01-01' and o_orderdate<'1997-01-01' and l_receiptdate>='1997-01-01' and l_receiptdate<'1998-01-01'`],
  // Text never equals a number unless a column or a CAST converts it
  [/query covers no dates/,"commerce","What was the late rate in 1997?",[`select ${late} where strftime('%Y',l_receiptdate)=?`,[1997]]],
  [null,"commerce","What was the late rate in 1997?",[`select ${late} where strftime('%Y',l_receiptdate)=?`,["1997"]]],
  [null,"commerce","What was the late rate in 1997?",[`select ${late} where cast(strftime('%Y',l_receiptdate) as integer)=?`,[1997]]],
  [null,"flights",july,[`select ${delay} where month=?`,["7"]]],
  // The step of the result
  [/each month\. The query splits by year/,"flights",monthly,`select year,${delay} group by year`],
  [/each month\. The query splits by day/,"flights",monthly,`select year,month,day,${delay} group by year,month,day`],
  [/each month\. The query splits by year/,"delivery","What was the late rate by month?",`select strftime('%Y',o.purchase_date) as period,avg(s.actual>s.promised) as late_rate from ${states} where s.status='delivered' group by 1`],
  [null,"flights",monthly,`select month,${delay} group by month`],
  [null,"delivery","What was the late rate by month?",`select substr(o.purchase_date,1,7) as period,avg(s.actual>s.promised) as late_rate from ${states} where s.status='delivered' group by 1`],
  [null,"delivery","How many orders were placed by weekday?",`select strftime('%w',purchase_date) as weekday,count(*) as orders from orders group by 1`],
  // Averages of averages inside a window
  [/averages averages of smaller groups/,"flights",mean,`select distinct avg(avg(arr_delay)) over () as average_delay from flights group by carrier`],
  [/adds up different .* counts/,"flights","How many different aircraft flew from New York in 2013?",`select distinct sum(count(distinct tailnum)) over () as aircraft from flights group by month`],
  [null,"flights","What was the average arrival delay of each carrier?",`select carrier,avg(arr_delay) as average_delay,rank() over (order by avg(arr_delay)) as place from flights group by carrier`],
  // Bound and written values of a declared default are the same filter
  [null,"delivery","What was the overall late rate?",[`select avg(s.actual>s.promised) as late_rate from ${states} where s.status=?`,["delivered"]]],
  [null,"delivery","What was the overall late rate?",`select avg(s.actual>s.promised) as late_rate from ${states} where s.status in ('delivered')`],
  [/does not mention “returned”/,"delivery","What was the overall late rate?",[`select avg(s.actual>s.promised) as late_rate from ${states} where s.status=?`,["returned"]]],
];
// Source of these: the approved checks for a missing name, an incomplete period, the grouping, the measure's date and a filter nobody asked for.
const top=(rule,column="origin")=>`select ${column} from flights where ${rule} group by ${column} order by count(*) desc limit 1`;
const busiest="For the origin with the most flights in July, what was the average arrival delay?", fromJfk="For the busiest destination from JFK, what was the average arrival delay?";
const inJuly="What was the average arrival delay in July?", mode97="What was the late rate by ship mode in 1997?", ten="Top 10 destinations by arrival delay rate", total97="What was total net revenue for orders placed in 1997?";
const average="select avg(arr_delay) as average_delay from flights", in97="o_orderdate>='1997-01-01' and o_orderdate<'1998-01-01'", got97="l_receiptdate>='1997-01-01' and l_receiptdate<'1998-01-01'";
const byDest="select dest,avg(arr_delay>=15) as delay_rate from flights group by dest";
const busyLate="For the origin with the most flights in July, what percentage of its flights arrived late?", percent="100.0*avg(f.arr_delay>=15) as late_percent";
const placed96="How many different orders were placed in 1996?", in96=sql=>sql.replace(/<(\w\.)?1996>/g,(_,a="")=>`${a}o_orderdate>='1996-01-01' and ${a}o_orderdate<'1997-01-01'`);
const craft="How many different aircraft flew from JFK?", tails="select count(distinct f.tailnum) as aircraft from flights f", hours="How many hours were flown per month?";
cases.push(
  // A rule inside an inner query reaches the outer rows only when the link fixes what it tests
  [/only to pick what to count, and then covers all dates/,"flights",busiest,`${average} where origin=(${top("month=7")})`],
  [/only to pick what to count, and then covers all dates/,"flights",busiest,`with t as (${top("month=7")}) select avg(f.arr_delay) as average_delay from flights f join t on t.origin=f.origin`],
  [/only to pick what to count/,"flights",busiest,`with a as (select origin,count(*) as n from flights where month=7 group by origin),t as (select origin from a order by n desc limit 1) ${average} where origin=(select origin from t)`],
  [/also covers other dates: August 2013/,"flights",busiest,`${average} where month=8 and origin=(${top("month=7")})`],
  [null,"flights",busiest,`${average} where month=7 and origin=(${top("month=7")})`],
  [null,"flights",busiest.replace("?"," over the whole year?"),`${average} where origin=(${top("month=7")})`],
  [/origin is JFK only to pick what to count/,"flights",fromJfk,`${average} where dest=(${top("origin='JFK'","dest")})`],
  [null,"flights",fromJfk,`${average} where origin='JFK' and dest=(${top("origin='JFK'","dest")})`],
  [null,"flights",inJuly,`${average} where rownames in (select rownames from flights where month=7)`],
  [/July/,"flights",inJuly,`${average} where rownames not in (select rownames from flights where month=7)`],
  [null,"flights",inJuly,`with d as (select origin,sum(arr_delay) as s,count(arr_delay) as n from flights where month=7 group by origin) select 1.0*sum(s)/sum(n) as average_delay from d`],
  [null,"commerce",total97,`select ${revenue} from lineitem where l_orderkey in (select o_orderkey from orders where ${in97})`],
  [null,"commerce",total97,`with k as (select o_orderkey from orders where ${in97} group by o_orderkey) select ${revenue} from lineitem join k on k.o_orderkey=l_orderkey`],
  [/1997/,"commerce",total97,`select ${revenue} from lineitem where l_suppkey in (select l_suppkey from ${lines} where ${in97})`],
  [null,"commerce","How many customers placed orders in 1997?",`select count(*) as customers from customer where c_custkey in (select o_custkey from orders where ${in97})`],
  [null,"commerce","What did customers who ordered in 1996 spend in 1997?",`select ${revenue} from ${lines} where ${in97} and o_custkey in (select o_custkey from orders where o_orderdate>='1996-01-01' and o_orderdate<'1997-01-01')`],
  [null,"flights","What was the average arrival delay for flights from John F Kennedy Intl?",`${average} where origin in (select faa from airports where name='John F Kennedy Intl')`],
  // A percentage is a plain rate. Only a result that divides the picked total by the whole, or sets the two side by side, keeps both.
  [/only to pick what to count, and then covers all dates/,"flights",busyLate,`select ${percent} from flights f where origin=(${top("month=7")})`],
  [/only to pick what to count, and then covers all dates/,"flights",busyLate,`with t as (${top("month=7")}) select ${percent} from flights f join t on t.origin=f.origin`],
  [/only to pick what to count/,"flights",busyLate,`with t as (select origin,count(*) as n,sum(arr_delay>=15) as late from flights where month=7 group by origin order by 2 desc limit 1) select 100.0*max(t.late)/count(*) as late_percent from flights f join t on t.origin=f.origin`],
  [/only to pick what to count/,"flights",busyLate,`with t as (${top("month=7")}),d as (select f.origin,${percent} from flights f group by f.origin) select late_percent from d join t on t.origin=d.origin`],
  [null,"flights",busyLate,`with t as (${top("month=7")}),d as (select f.origin,${percent} from flights f where month=7 group by f.origin) select late_percent from d join t on t.origin=d.origin`],
  [/origin is JFK only to pick what to count/,"flights","For the busiest destination from JFK, what share of flights arrived late?",`select ${percent} from flights f where dest=(${top("origin='JFK'","dest")})`],
  [/origin is JFK only to pick what to count/,"flights","For the busiest destination from JFK, what share of flights arrived late?",`with t as (${top("origin='JFK'","dest")}) select ${percent} from flights f join t on t.dest=f.dest`],
  [null,"flights","What share of each origin's flights were in July?","with t as (select origin,count(*) as n from flights where month=7 group by origin) select f.origin,100.0*max(t.n)/count(*) as share from flights f join t on t.origin=f.origin group by f.origin"],
  [null,"flights","How did each origin's average arrival delay in July compare with its overall average?","with t as (select origin,avg(arr_delay) as july_delay from flights where month=7 group by origin) select f.origin,max(t.july_delay) as july_delay,avg(f.arr_delay) as year_delay from flights f join t on t.origin=f.origin group by f.origin"],
  [null,"flights","Which origins had a worse average arrival delay than JFK?","select origin,avg(arr_delay) as average_delay from flights group by origin having avg(arr_delay)>(select avg(arr_delay) from flights where origin='JFK')"],
  // A rule on one copy of a table says nothing about the rows of another copy
  ...["with t as (select o_custkey from orders where <1996>) select count(distinct o.o_orderkey) as orders from orders o join t on t.o_custkey=o.o_custkey","select count(distinct o.o_orderkey) as orders from orders o join orders t on t.o_custkey=o.o_custkey where <t.1996>"].flatMap(sql=>[
    [/1996 only to pick what to count, and then covers all dates/,"commerce",placed96,in96(sql)],
    [null,"commerce",placed96,in96(sql+(sql.includes("<t.")?" and <o.1996>":" where <o.1996>"))]]),
  [/origin is JFK only to pick what to count/,"flights",craft,`${tails} join flights j on j.dest=f.dest where j.origin='JFK'`],
  [null,"flights",craft,`${tails} join flights j on j.dest=f.dest where j.origin='JFK' and f.origin='JFK'`],
  [/only to pick what to count/,"flights",craft.replace("JFK","John F Kennedy Intl"),`${tails} join flights j on j.dest=f.dest join airports a on a.faa=j.origin where a.name='John F Kennedy Intl'`],
  [null,"flights",craft.replace("JFK","John F Kennedy Intl"),`${tails} join airports a on a.faa=f.origin join airports b on b.faa=f.dest where a.name='John F Kennedy Intl'`],
  [null,"commerce","How many customers placed orders in 1996?",in96("select count(distinct o.o_custkey) as customers from orders o join orders t on t.o_custkey=o.o_custkey where <t.1996>")],
  [null,"racing","How many different drivers were in the same team as Lewis Hamilton in a race?","select count(distinct r2.driverId) as drivers from races_race_results r1 join races_race_results r2 on r2.raceId=r1.raceId and r2.constructorId=r1.constructorId and r2.driverId<>r1.driverId join drivers d on d.id=r1.driverId where d.name='Lewis Hamilton'"],
  // Dividing by the number of months gives an average per month. Any other number only changes the unit
  [/each month\. The query does not split/,"flights",hours,"select sum(air_time)/60.0 as hours from flights"],
  [/each month\. The query does not split/,"commerce","What was monthly net revenue in 1997, in millions?",`select sum(l_extendedprice*(1-l_discount))/1000000.0 as revenue from ${lines} where ${in97}`],
  [null,"flights",hours,"select sum(air_time)/60.0/12.0 as hours from flights"],
  [null,"flights",hours,["select sum(air_time)/60.0/? as hours from flights",[12]]],
  [null,"flights","What was the average number of flights per day in July?","select count(*)/31.0 as flights from flights where month=7"],
  [null,"flights","What was the average number of flights per week?","select count(*)/52.0 as flights from flights"],
  // "Per month" and "monthly" name a step as "by month" does
  ...["What was the arrival delay rate per month?","Show the monthly arrival delay rate."].flatMap(question=>[
    [/each month\. The query splits by year/,"flights",question,`select year,${delay} group by year`],
    [/each month\. The query does not split/,"flights",question,`select ${delay}`],
    [null,"flights",question,`select month,${delay} group by month`]]),
  [null,"flights","What was the average distance per flight by carrier?","select carrier,avg(distance) as average_distance from flights group by carrier"],
  [null,"flights","What is the average number of flights per day?","select 1.0*count(*)/count(distinct month*100+day) as flights_per_day from flights"],
  [null,"flights","What is the average number of flights per day?","with d as (select month,day,count(*) as n from flights group by month,day) select avg(n) as flights_per_day from d"],
  // Another spelling of the late rate keeps the late rate's date
  ...["sum(case when l_receiptdate>l_commitdate then 1.0 else 0 end)/count(*)","1.0*count(*) filter (where l_receiptdate>l_commitdate)/count(*)","avg(case when l_receiptdate<=l_commitdate then 0 else 1.0 end)"].flatMap(rate=>[
    [null,"commerce",mode97,`select l_shipmode,${rate} as late_rate from lineitem where ${got97} group by l_shipmode`],
    [/uses the order date\. This measure normally uses the receipt date/,"commerce",mode97,`select l_shipmode,${rate} as late_rate from ${lines} where ${in97} group by l_shipmode`]]),
  // The late lines counted in a query of their own
  ...["select 1.0*(select count(*) from <lines> and l_receiptdate>l_commitdate)/(select count(*) from <lines>) as late_rate","with a as (select count(*) as n from <lines> and l_receiptdate>l_commitdate),b as (select count(*) as n from <lines>) select 1.0*a.n/b.n as late_rate from a,b"].flatMap(rate=>[
    [null,"commerce","What was the late rate in 1997?",rate.replaceAll("<lines>",`lineitem where ${got97}`)],
    [/uses the order date\. This measure normally uses the receipt date/,"commerce","What was the late rate in 1997?",rate.replaceAll("<lines>",`${lines} where ${in97}`)]]),
  [null,"commerce","How much net revenue came from late lines in 1997?",`select ${revenue} from ${lines} where l_receiptdate>l_commitdate and ${in97}`],
  [null,"commerce","How many orders placed in 1997 had late lines?",`select count(distinct o_orderkey) as orders from ${lines} where l_receiptdate>l_commitdate and ${in97}`],
  [null,"commerce","How much net revenue came from late lines in 1997?",`select sum(case when l_receiptdate>l_commitdate then l_extendedprice*(1-l_discount) else 0 end) as revenue from ${lines} where ${in97}`],
  // A number in the question allows itself, its own unit and nothing else
  [/does not mention 1000/,"flights",ten,`${byDest} having count(*)>=1000 order by 2 desc limit 10`],
  [/does not mention 10\./,"flights",ten,`${byDest} having count(*)>=10 order by 2 desc limit 10`],
  [/does not mention 100\./,"flights","Which one airline had the highest arrival delay rate?",`select carrier,${delay} group by carrier having count(*)>=100 order by 2 desc limit 1`],
  [/does not mention 1001/,"flights","How many flights were over 1000 miles?","select count(*) as flights from flights where distance>1001"],
  [/“10” is in your question/,"flights",ten,`${byDest} order by 2 desc limit 1000`],
  [null,"flights",ten,`${byDest} order by 2 desc limit 10`],
  [null,"flights","Top 10 destinations with more than 100 flights by arrival delay rate",`${byDest} having count(*)>=101 order by 2 desc limit 10`],
  [null,"flights","How many flights were more than 2 hours in the air?","select count(*) as flights from flights where air_time>120"],
  [null,"flights","Which carriers had an arrival delay rate between 20 and 25%?",`select carrier,${delay} group by carrier having avg(arr_delay>=15) between 0.2 and 0.25`],
);
// Source of these: the approved checks for an incomplete period, the grouping, the measure's date and the role of a country.
const inJulyLate="What percentage of flights arrived late in July?", share="What share of flights were in July?", late97="What was the late rate in 1997?", lateRows="l_receiptdate>l_commitdate";
const julyLate="with t as (select origin,<late> as late from flights where month=7 group by origin order by count(*) desc limit 1) select 100.0*max(t.late)/count(*) as late_percent from flights f join t on t.origin=f.origin";
const early="l_receiptdate>='1997-01-01' and l_receiptdate<'1997-07-01'", later="l_receiptdate>='1997-07-01' and l_receiptdate<'1998-01-01'";
const halfRate=when=>`1.0*(select count(*) from lineitem where ${lateRows} and ${when})/(select count(*) from lineitem where ${when})`;
const buyers="join orders on o_orderkey=l_orderkey join customer on c_custkey=o_custkey join nation on n_nationkey=c_nationkey", sellers="join supplier on s_suppkey=l_suppkey join nation on n_nationkey=s_nationkey";
const profit="n_name,sum(l_extendedprice*(1-l_discount)-l_quantity*ps_supplycost) as gross_profit from lineitem join partsupp on ps_partkey=l_partkey and ps_suppkey=l_suppkey";
const wins="count(*) as wins from races_race_results r", won="where cast(r.positionNumber as integer)=1 group by c.name", bought="select count(*) as orders from orders where strftime('%Y',purchase_date)='2018' and ";
const twoRoles="What was gross profit by customer country and supplier country?", twoFlags="How many wins were there by driver country and constructor country?";
const bothSides=buyers.replaceAll("nation on n_","nation cn on cn.n_")+" "+sellers.replaceAll("nation on n_","nation sn on sn.n_");
const perStep=(step,by)=>["commerce",`What was the average number of orders per ${step}?`,`select 1.0*count(*)/count(distinct ${by}) as orders from orders`], byStep=(step,by)=>["commerce",`How many orders were placed by ${step}?`,`select ${by} as step,count(*) as orders from orders group by 1`];
const weeks="strftime('%Y-%W',o_orderdate)", sundays="date(o_orderdate,'weekday 0','-6 days')", seconds="strftime('%s',o_orderdate)";
cases.push(
  // Both totals of a rate keep to the period, unless one is a part of the other
  [/Only one part of this rate/,"flights",inJulyLate,"select 100.0*sum(case when month=7 and arr_delay>=15 then 1 else 0 end)/count(arr_delay) as late_percent from flights"],
  [/Only one part of this rate/,"flights",inJulyLate,"select 100.0*(select count(*) from flights where month=7 and arr_delay>=15)/(select count(*) from flights) as late_percent"],
  [/Only one part of this rate/,"commerce",late97,`select 1.0*(select count(*) from lineitem where ${lateRows} and ${got97})/(select count(*) from lineitem) as late_rate`],
  [/Only one part of this rate/,"commerce",late97,`select 1.0*(select count(*) from lineitem where ${lateRows} and ${got97})/(select count(*) from lineitem where ${got97} and l_receiptdate<'1997-07-01') as late_rate`],
  // Two halves of the year do not make one rate, and a count beside the rate does not complete it
  ...[[early,later],[later,early]].flatMap(([a,b])=>[
    [/two parts of this rate cover different dates: .* 1997 and .* 1997/,"commerce",late97,`select 1.0*(select count(*) from lineitem where ${lateRows} and ${a})/(select count(*) from lineitem where ${b}) as late_rate`],
    [/two parts of this rate cover different dates/,"commerce",late97,`select 1.0*count(*) filter (where ${lateRows} and ${a})/count(*) filter (where ${b}) as late_rate from lineitem`]]),
  [/rate covers January 1997 to June 1997/,"commerce",late97,`select ${halfRate(early)} as late_rate,(select count(*) from lineitem where ${got97}) as lines`],
  [/rate covers 1992 to 1998/,"commerce",late97,`select ${halfRate("l_receiptdate>='1992-01-01'")} as late_rate,(select count(*) from lineitem where ${got97}) as lines`],
  [null,"commerce",late97,`select ${halfRate(early)} as first_half,${halfRate(later)} as second_half`],
  // The whole of a share holds its part. A ratio of two named months does not
  [/Only one part of this rate/,"flights",share,"select 100.0*(select count(*) from flights where month=7)/(select count(*) from flights where month=6) as share"],
  [/Only one part of this rate/,"flights",share.replace("flights","all flights"),"select 100.0*(select count(*) from flights where month=7)/(select count(*) from flights where month=6) as share"],
  [/two parts of this rate/,"flights",share.replace("July","July and August"),"select 100.0*sum(month=7)/sum(month=8) as share from flights"],
  [null,"flights",share.replace("July","July and August"),"select 100.0*sum(month in (7,8))/count(*) as share from flights"],
  [null,"flights","What was the ratio of July flights to June flights?","select 1.0*sum(month=7)/sum(month=6) as ratio from flights"],
  [null,"flights","By what percentage did the number of flights grow from February to March?","select 100.0*(sum(month=3)-sum(month=2))/sum(month=2) as growth from flights"],
  [null,"flights","How did July's flights compare with the monthly average?","select 1.0*sum(month=7)/(count(*)/12.0) as ratio from flights"],
  [null,"flights",inJulyLate,"select 100.0*sum(case when month=7 and arr_delay>=15 then 1 else 0 end)/count(case when month=7 then arr_delay end) as late_percent from flights"],
  [null,"flights",share,"select 100.0*sum(month=7)/count(*) as share from flights"],
  [null,"flights",share,"select 100.0*(select count(*) from flights where month=7)/(select count(*) from flights) as share"],
  [null,"flights","What percentage of late flights were in July?","select 100.0*sum(case when month=7 and arr_delay>=15 then 1 else 0 end)/sum(case when arr_delay>=15 then 1 else 0 end) as share from flights"],
  [null,"commerce","What percentage of customers placed an order in 1996?",in96("select 100.0*(select count(distinct o_custkey) from orders where <1996>)/(select count(distinct c_custkey) from customer left join orders on o_custkey=c_custkey) as share")],
  // FILTER, CASE and DISTINCT make another measure
  ...["count(*) filter (where arr_delay>=15)","count(case when arr_delay>=15 then 1 end)","count(distinct tailnum)"].map(x=>[/only to pick what to count/,"flights",busyLate,julyLate.replace("<late>",x)]),
  // "Different" counts things once. It does not compare two periods
  [/also covers other dates/,"commerce",placed96,"select count(distinct o_orderkey) as orders from orders where o_orderdate<'1997-01-01'"],
  [/also covers other dates/,"commerce","How many orders were placed in fall 1996?","select count(*) as orders from orders where o_orderdate<'1997-01-01'"],
  [null,"commerce",placed96,in96("select count(distinct o_orderkey) as orders from orders where <1996>")],
  [null,"commerce","How was the number of orders in 1997 different from the year before?",in96(`select sum(${in97})-sum(<1996>) as difference from orders`)],
  // The country of the named role
  [/uses the customer’s nation\. Your question names the supplier’s/,"commerce","What was gross profit by supplier country?",`select ${profit} ${buyers} group by n_name`],
  [null,"commerce","What was gross profit by supplier country?",`select ${profit} ${sellers} group by n_name`],
  [/names the supplier’s/,"commerce","What was net revenue by country of the supplier?",`select n_name,${revenue} from lineitem ${buyers} group by n_name`],
  [/names the supplier’s/,"commerce","What was net revenue from suppliers in Asia?",`select ${revenue} from lineitem ${buyers} join region on r_regionkey=n_regionkey where r_name='ASIA'`],
  [/uses the supplier’s nation\. Your question names the customer’s/,"commerce","What was net revenue by customer country?",`select n_name,${revenue} from lineitem ${sellers} group by n_name`],
  [null,"commerce","How many suppliers does each customer country buy from?",`select n_name,count(distinct l_suppkey) as suppliers from lineitem ${buyers} group by n_name`],
  [/uses the driver’s countries\. Your question names the constructor’s/,"racing","How many wins were there by constructor country?",`select c.name,${wins} join drivers d on d.id=r.driverId join countries c on c.id=d.nationalityCountryId ${won}`],
  [null,"racing","Which country won the most races?",`select c.name,${wins} join drivers d on d.id=r.driverId join countries c on c.id=d.nationalityCountryId ${won} order by 2 desc limit 1`],
  // Each role that the question names, whichever other role the query shows
  ...["customer country and supplier country","supplier country and customer country"].map(x=>[/names the supplier’s nation\. The query does not show it/,"commerce",`What was gross profit by ${x}?`,`select ${profit} ${buyers} group by n_name`]),
  [/names the customer’s nation\. The query does not show it/,"commerce",twoRoles,`select ${profit} ${sellers} group by n_name`],
  [/names the supplier’s nation\. The query does not show it/,"commerce",twoRoles,`select cn.${profit} ${bothSides} group by cn.n_name`],
  [null,"commerce",twoRoles,`select sn.n_name as supplier_country,cn.${profit} ${bothSides} group by cn.n_name,sn.n_name`],
  [null,"commerce","What was net revenue from suppliers in Asia by customer country?",`select cn.n_name,${revenue} from lineitem ${bothSides} join region on r_regionkey=sn.n_regionkey where r_name='ASIA' group by cn.n_name`],
  [null,"commerce","What was net revenue by supplier country where the customer country is the same?",`select n_name,${revenue} from lineitem join orders on o_orderkey=l_orderkey join customer on c_custkey=o_custkey join supplier on s_suppkey=l_suppkey and s_nationkey=c_nationkey join nation on n_nationkey=s_nationkey group by n_name`],
  [/names the constructor’s countries\. The query does not show it/,"racing",twoFlags,`select c.name,${wins} join drivers d on d.id=r.driverId join countries c on c.id=d.nationalityCountryId ${won}`],
  [/names the driver’s countries\. The query does not show it/,"racing",twoFlags,`select c.name,${wins} join constructors k on k.id=r.constructorId join countries c on c.id=k.countryId ${won}`],
  [null,"racing",twoFlags,`select c.name as driver_country,e.name as constructor_country,${wins} join drivers d on d.id=r.driverId join countries c on c.id=d.nationalityCountryId join constructors k on k.id=r.constructorId join countries e on e.id=k.countryId ${won},e.name`],
  // '07' is not the text '7'. A number or a numeric column converts it
  ...[["strftime('%m',purchase_date)='7'"],["strftime('%m',purchase_date)=?",["7"]],["substr(purchase_date,6,2) in ('7')"],["cast(strftime('%m',purchase_date) as text)=7"]].map(([x,values=[]])=>[/query covers no dates/,"delivery","How many orders were purchased in July 2018?",[bought+x,values]]),
  ...[["strftime('%m',purchase_date)='07'"],["strftime('%m',purchase_date)=?",["07"]],["cast(strftime('%m',purchase_date) as integer)=7"]].map(([x,values=[]])=>[null,"delivery","How many orders were purchased in July 2018?",[bought+x,values]]),
  // An average per month divides by a number of months
  [/each month\. The query does not split/,"flights","What was the average number of flights per month?","select 1.0*count(*)/count(distinct year) as flights from flights"],
  [/each month\. The query does not split/,"commerce","What was the average number of orders per month?","select count(*)/(julianday(max(o_orderdate))-julianday(min(o_orderdate))+1) as orders from orders"],
  [null,"flights","What was the average number of flights per month?","select 1.0*count(*)/count(distinct month) as flights from flights"],
  [null,"flights","What was the average number of flights per month?","select 1.0*(select count(*) from flights)/(select count(distinct month) from flights) as flights"],
  [null,"commerce","What was the average number of orders per day?","select count(*)/(julianday(max(o_orderdate))-julianday(min(o_orderdate))+1) as orders from orders"],
  [null,"flights","What was the average number of flights per week?","select count(*)/(count(distinct month*100+day)/7.0) as flights from flights"],
  // A step that code cannot read is never taken for the one that was asked for
  [/each month\. The query does not split/,...perStep("month",weeks)],
  [/each month\. The query does not split/,...perStep("month",sundays)],
  [/each month\. Code cannot tell which step the query uses/,...perStep("month",seconds)],
  [/each month\. The query splits by week/,...byStep("month",weeks)],
  [/each month\. Code cannot tell which step the query uses/,...byStep("month",seconds)],
  ...[perStep,byStep].flatMap(f=>[["week",weeks],["week",sundays],["month","strftime('%Y-%m',o_orderdate)"],["month","printf('%04d-%02d',strftime('%Y',o_orderdate),strftime('%m',o_orderdate))"]].map(x=>[null,...f(...x)])),
  // A month and a day of seven years are no week
  [/each week\. Code cannot tell which step the query uses/,...perStep("week","strftime('%m-%d',o_orderdate)")],
  [/each week\. Code cannot tell which step the query uses/,...byStep("week","strftime('%m-%d',o_orderdate)")],
  // The average of a yes or no divides by every row that it reads
  ...["avg(case when month=7 and arr_delay>=15 then 1 else 0 end)","avg(month=7 and arr_delay>=15)"].map(x=>[/Only one part of this rate/,"flights",july,`select ${x} as delay_rate from flights`]),
  [/Only one part of this rate/,"flights",july,"select avg(month=7) as delay_rate from flights"],
  ...["avg(arr_delay>=15) filter (where month=7)","avg(case when month=7 then arr_delay>=15 end)","avg(case when month=7 and arr_delay>=15 then 1 when month=7 then 0 end)"].map(x=>[null,"flights",july,`select ${x} as delay_rate from flights`]),
  [null,"flights",share,"select 100.0*avg(month=7) as share from flights"],
  [/rate covers January 1997 to June 1997/,"commerce",late97,`select (select ${late} where ${early}) as late_rate,(select count(*) from lineitem where ${got97}) as lines`],
  // The keys divide a grouped result. SQLite shows any row's month beside GROUP BY year
  ...[`select month,${delay} group by year`,`with t as (select month,${delay} group by year) select month,delay_rate from t`].map(sql=>[/each month\. The query splits by year/,"flights",monthly,sql]),
  [/each month\. The query splits by day/,"flights",monthly,`select month,${delay} group by month,day`],
  [/each month\. The query does not split/,"flights",monthly,`select month,${delay}`],
  [/each month\. The query splits by year/,"flights","What was the maximum arrival delay by month?","select month,max(arr_delay) as delay from flights group by year"],
  [/each carrier\. The query does not split/,"flights","What was the arrival delay rate by carrier?",`with t as (select carrier,${delay} group by origin) select carrier,delay_rate from t`],
  [/names the supplier’s nation\. The query does not show it/,"commerce",twoRoles,`select sn.n_name as supplier_country,cn.${profit} ${bothSides} group by cn.n_name`],
  [null,"commerce",twoRoles,`select sn.n_name as supplier_country,cn.${profit} ${bothSides} group by c_nationkey,s_nationkey`],
  [null,"flights",monthly,`with t as (select month,${delay} group by month) select month,delay_rate from t`],
  [null,"commerce","How many orders were placed by month?","select strftime('%m',o_orderdate) as month,count(*) as orders from orders group by strftime('%Y-%m',o_orderdate)"],
  [null,"flights","In each month, which day had the most flights?","with d as (select month,day,count(*) as n from flights group by month,day) select month,day,max(n) as flights from d group by month"],
  [/Only one part of this rate/,"flights",inJulyLate,"select 100.0*avg(month=7 and arr_delay>=15) as late_percent from flights"],
  [/each month\. The query splits by year/,"flights",monthly,`with t as (select month,${delay} group by year) select month,max(delay_rate) as delay_rate from t group by month`],
  [/each carrier\. The query does not split/,"flights","What was the maximum arrival delay by carrier?","with t as (select carrier,max(arr_delay) as delay from flights group by origin) select carrier,delay from t"],
  [null,"commerce","How many orders were placed by month?","with t as (select strftime('%m',o_orderdate) as month,count(*) as orders from orders group by strftime('%Y-%m',o_orderdate)) select month,orders from t"],
  [null,"commerce","What was the average order revenue by month?",`with t as (select o_orderkey,o_orderdate as day,${revenue} from ${lines} group by o_orderkey) select strftime('%Y-%m',day) as month,avg(revenue) as average_revenue from t group by 1`],
  [null,"commerce","What was the average monthly number of orders by year?","with t as (select strftime('%Y',o_orderdate) as year,count(*) as n from orders group by strftime('%Y-%m',o_orderdate)) select year,avg(n) as average_orders from t group by year"],
  // A window divides the rows by its own keys
  [null,"flights","What was the arrival delay rate by carrier?","select distinct carrier,avg(arr_delay>=15) over (partition by carrier) as delay_rate from flights"],
  [/each carrier\. The query does not split/,"flights",byCarrier,"select distinct carrier,avg(arr_delay>=15) over () as delay_rate from flights"],
  [/each carrier\. The query does not split/,"flights",byCarrier,"with t as (select carrier,avg(arr_delay>=15) over () as r from flights) select carrier,max(r) as delay_rate from t group by carrier"],
  [/each month\. The query splits by year/,"flights",monthly,"select distinct month,avg(arr_delay>=15) over w as delay_rate from flights window w as (partition by year)"],
  [null,"flights",byCarrier,"select distinct a.name,avg(f.arr_delay>=15) over (partition by f.carrier) as delay_rate from flights f join airlines a on a.carrier=f.carrier"],
  [/each carrier\. The query does not split/,"flights",byCarrier,"with t as (select distinct carrier,avg(arr_delay>=15) over () as r from flights) select carrier,r as delay_rate from t"],
  [null,"commerce","How many orders did each customer place, by market segment?","select distinct c_custkey,c_mktsegment,count(*) over (partition by c_custkey) as orders from orders join customer on c_custkey=o_custkey"],
  [null,"flights","What was the cumulative number of flights by month?","select month,sum(count(*)) over (order by month) as flights from flights group by month"],
  [null,"flights","What was the running share of flights by carrier, largest first?","select carrier,1.0*sum(count(*)) over (order by count(*) desc)/sum(count(*)) over () as share from flights group by carrier"],
  [null,"flights","Show the number of flights by month with the monthly average.","with t as (select month,count(*) as n from flights group by month) select month,n,avg(n) over () as average from t"],
  [null,"flights","What was the arrival delay by carrier, and the overall average?","select carrier,arr_delay,avg(arr_delay) over () as average_delay from flights"],
  // The rows behind a window total are those of its partition, whichever of its values the result shows
  ...["avg(month=7 and arr_delay>=15) over (partition by carrier)","1.0*sum(month=7 and arr_delay>=15) over (partition by carrier)/count(*) over (partition by carrier)"].map(x=>[/Only one part of this rate/,"flights",julyBy,`select distinct carrier,${x} as delay_rate from flights`]),
  [null,"flights",julyBy,"select distinct carrier,avg(arr_delay>=15) over (partition by carrier) as delay_rate from flights where month=7"],
  [/July 2013 only to pick what to count/,"flights",julyBy,`with t as (${windowed("carrier")}) select distinct carrier,r as delay_rate from t where month=7`],
  [null,"flights",julyBy,`with t as (${windowed("carrier,month")}) select distinct carrier,r as delay_rate from t where month=7`],
  [/Only one part of this rate/,"flights",inJulyLate,"with t as (select month,sum(arr_delay>=15) as late,sum(count(*)) over () as total from flights group by month) select 100.0*late/total as late_percent from t where month=7"],
  [null,"flights",share,"with t as (select month,count(*) as n,sum(count(*)) over () as total from flights group by month) select 100.0*n/total as share from t where month=7"],
  [null,"flights","What was the three month moving average of daily flights in July?","with d as (select month,day,count(*) as n from flights group by month,day),t as (select month,day,avg(n) over (order by month,day rows 89 preceding) as average_flights from d) select month,day,average_flights from t where month=7"],
  // A rule outside a window limits its total only when the partition fixes what the rule tests
  ...["month=7 and origin='JFK'","origin='JFK'"].map(rule=>[/uses origin is JFK only to pick what to count/,"flights",`How many flights from JFK were there ${/7/.test(rule)?"in July ":""}by carrier?`,`with t as (${counted("carrier")}) select distinct carrier,n as flights from t where ${rule}`]),
  [/only to pick what to count/,"flights",fromJFK,`with t as (${counted("carrier")}) select carrier,max(n) as flights from t where origin='JFK' group by carrier`],
  [/only to pick what to count/,"flights","How many flights arrived late by carrier?",`with t as (${counted("carrier")}) select distinct carrier,n as flights from t where arr_delay>=15`],
  [/only to pick what to count/,"commerce","How many orders were placed in 1996 by priority?","with t as (select o_orderpriority,o_orderdate,count(*) over (partition by o_orderpriority) as n from orders) select distinct o_orderpriority,n as orders from t where strftime('%Y',o_orderdate)='1996'"],
  [null,"commerce","How many orders were placed in 1996 by priority?","with t as (select o_orderpriority,o_orderdate,count(*) over (partition by o_orderpriority,strftime('%Y',o_orderdate)) as n from orders) select distinct o_orderpriority,n as orders from t where strftime('%Y',o_orderdate)='1996'"],
  [/only to pick what to count/,"commerce","How many orders were placed in 1996 by priority?","with t as (select o_orderpriority,o_orderdate,count(*) over (partition by o_orderpriority,strftime('%m',o_orderdate)) as n from orders) select distinct o_orderpriority,n as orders from t where strftime('%Y',o_orderdate)='1996'"],
  [/only to pick what to count/,"commerce","How many line items had a receipt date after the commit date by ship mode?","with t as (select l_shipmode,l_receiptdate,l_commitdate,count(*) over (partition by l_shipmode) as n from lineitem) select distinct l_shipmode,n as line_items from t where l_receiptdate>l_commitdate"],
  [null,"flights",fromJFK,`with t as (${counted("carrier")} where origin='JFK') select distinct carrier,n as flights from t`],
  [null,"flights","How many flights from JFK were there in July by carrier?",`with t as (${counted("carrier,month,origin")}) select distinct carrier,n as flights from t where month=7 and origin='JFK'`],
  [null,"flights","How many flights did Delta have by month?","with t as (select distinct f.carrier,f.month,count(*) over (partition by f.carrier,f.month) as n from flights f) select t.month,t.n as flights from t join airlines a on a.carrier=t.carrier where a.name='Delta Air Lines Inc.'"],
  [null,"flights","How did July's flights compare with the monthly average?","with t as (select month,count(*) as n,avg(count(*)) over () as mean from flights group by month) select n,mean from t where month=7"],
  // ORDER BY in a window makes a running total, which only answers a question that asks for one
  [/each month/,"flights","What was the arrival delay rate by month?","select distinct month,avg(arr_delay>=15) over (order by month) as delay_rate from flights"],
  [/only to pick what to count/,"flights","How many flights were there in July?",`with t as (${growing}) select flights from t where month=7`],
  [/only to pick what to count/,"flights","What was the cumulative number of flights from JFK by month?","with t as (select distinct origin,month,count(*) over (order by month) as n from flights) select month,n as flights from t where origin='JFK'"],
  [/each month/,"flights","How many flights were running late by month?","select distinct month,sum(arr_delay>=15) over (order by month) as flights from flights"],
  [null,"flights","What was the cumulative number of flights by month?",growing],
  [null,"flights","What was the cumulative number of flights in July?",`with t as (${growing}) select flights from t where month=7`],
  [null,"flights",byCarrier,"select distinct carrier,avg(arr_delay>=15) over (partition by carrier order by month rows between unbounded preceding and unbounded following) as delay_rate from flights"],
  [/shows a running total/,"flights",byCarrier,"select distinct carrier,avg(arr_delay>=15) over (partition by carrier order by month) as delay_rate from flights"],
  [/shows a running total/,"flights",byCarrier,"select distinct carrier,count(*) over (partition by carrier) as flights,avg(arr_delay>=15) over (partition by carrier order by month) as delay_rate from flights"],
  [null,"flights",byCarrier,"select distinct carrier,avg(arr_delay>=15) over (partition by carrier order by carrier) as delay_rate from flights"],
  [null,"flights","How many flights were there by month?","select month,count(*) as flights,sum(count(*)) over (order by month) as so_far from flights group by month"],
  [null,"flights","What was the cumulative number of flights by month for each carrier?","select carrier,month,sum(count(*)) over (partition by carrier order by month) as flights from flights group by carrier,month"],
  // Every split behind one "by", "each" or "per" is due
  ...[["carrier","month"],["month","carrier"]].map(([one,other])=>[new RegExp(`(each |“)${other}`),"flights","What was the arrival delay rate by carrier and month?",`select ${one},${delay} group by ${one}`]),
  [/each month/,"flights","How many flights were there by carrier, origin and month?","select carrier,origin,count(*) as flights from flights group by carrier,origin"],
  [/each origin/,"flights","How many flights were there by carrier, origin and month?","select carrier,month,count(*) as flights,count(distinct origin) as origins from flights group by carrier,month"],
  [/each carrier/,"flights","How many flights were there per month and carrier?","select month,count(*) as flights,count(distinct carrier) as carriers from flights group by month"],
  [/each month/,"flights","How many flights were there per carrier and month?","select carrier,count(*) as flights from flights group by carrier"],
  [/each carrier/,"flights","How many flights were there per carrier and month?","select month,count(*) as flights,count(distinct carrier) as carriers from flights group by month"],
  [null,"flights","How many flights were there per carrier and month?","select carrier,month,count(*) as flights from flights group by carrier,month"],
  [null,"flights","What was the average arrival delay per flight and carrier?","select carrier,avg(arr_delay) as delay from flights group by carrier"],
  [null,"commerce","What was the average net revenue per customer and year?",`select strftime('%Y',o_orderdate) as year,sum(l_extendedprice*(1-l_discount))/count(distinct o_custkey) as revenue from ${lines} group by 1`],
  [null,"flights","Show the average distance per plane and the number of flights.","select avg(distance) as average_distance,count(*) as flights from flights"],
  [null,"flights","What was the average arrival delay per flight?","select avg(arr_delay) as delay from flights"],
  [null,"flights","What was the arrival delay rate by carrier and month?",`select carrier,month,${delay} group by carrier,month`],
  [null,"commerce","How many orders were placed by year and month?","select strftime('%Y-%m',o_orderdate) as month,count(*) as orders from orders group by 1"],
  [/each year/,"commerce","How many orders were placed by year and month?","select strftime('%m',o_orderdate) as month,count(*) as orders from orders group by 1"],
  [null,"flights","Show the delay by month and flight count.","select month,avg(arr_delay) as delay,count(*) as flights from flights group by month"],
  [null,"commerce","Show net revenue by customer and orders.",`select c_name,${revenue},count(distinct o_orderkey) as orders from ${lines} join customer on c_custkey=o_custkey group by c_custkey,c_name`],
  // Each "by" is a cue of its own, also behind another cue or a superlative
  [/each month\. The query splits by year/,"commerce","What were sales by month?",`select strftime('%Y',o_orderdate) as year,${revenue} from ${lines} group by 1`],
  [/each month\. The query splits by year/,"flights","How do the carriers compare with each other by month?",`select carrier,year,${delay} group by carrier,year`],
  [/each month\. The query splits by year/,"flights","What was the highest arrival delay by month?","select year,max(arr_delay) as delay from flights group by year"],
  [/each carrier\. The query does not split/,"flights","What was the highest arrival delay by carrier?","select max(arr_delay) as delay,count(distinct carrier) as carriers from flights"],
  [null,"flights","What was the highest arrival delay by month?","select month,max(arr_delay) as delay from flights group by month"],
  [/each month\. The query splits by year/,"flights","What were the top carriers by month?","select carrier,year,count(*) as flights from flights group by carrier,year"],
  [null,"flights","Rank the carriers by distance.","select carrier,count(*) as flights from flights group by carrier order by avg(distance) desc"],
  [null,"commerce","Who were the top 10 customers by orders?","select c_name,count(*) as orders from orders join customer on c_custkey=o_custkey group by c_custkey,c_name order by 2 desc limit 10"],
  // A week has seven days, except where the year or the period cuts it
  ...[perStep,byStep].flatMap(f=>[[/each week\. Code cannot tell/,...f("week","cast(julianday(o_orderdate)/5 as integer)")],[null,...f("week","cast(julianday(o_orderdate)/7 as integer)")]]),
  [null,"commerce","How many orders were placed on weekdays each week in 1997?","select strftime('%W',o_orderdate) as week,count(*) as orders from orders where strftime('%Y',o_orderdate)='1997' and strftime('%w',o_orderdate) in ('1','2','3','4','5') group by 1"],
  [null,"flights","Which carrier had the most flights?","with t as (select carrier,count(*) as n from flights group by carrier) select carrier,max(n) as flights from t"],
  // One minus the share on time is the late rate
  ...["1-avg(l_receiptdate<=l_commitdate)","1.0*(count(*)-sum(l_receiptdate<=l_commitdate))/count(*)"].flatMap(rate=>[
    [null,"commerce",late97,`select ${rate} as late_rate from lineitem where ${got97}`],
    [/uses the order date\. This measure normally uses the receipt date/,"commerce",late97,`select ${rate} as late_rate from ${lines} where ${in97}`]]),
  [null,"commerce",late97,`select 1-1.0*(select count(*) from lineitem where l_receiptdate<=l_commitdate and ${got97})/(select count(*) from lineitem where ${got97}) as late_rate`],
);
const faults=[];
for(const [want,db,question,query] of cases){
  const found=answer(db,question,query)[0].warnings.map(x=>x.text);
  if(want?!found.some(x=>want.test(x)):found.length)faults.push([question,[query].flat()[0],"wanted "+want,"found "+JSON.stringify(found)].join("\n  "));
}
assert.equal(faults.length,0,"\n"+faults.join("\n"));

// Each result of an answer answers for itself. One that holds the airport and the month does not cover for one that lost them.
const both="What was the arrival delay rate for flights from JFK in July, and how many flights were there?";
const kept=`select ${delay} where origin='JFK' and month=7`;
const [good,lost]=answer("flights",both,kept,"select count(*) as flights from flights");
assert.deepEqual(good.warnings,[]);
assert(lost.warnings.some(x=>/JFK/.test(x.text))&&lost.warnings.some(x=>/July/.test(x.text)),JSON.stringify(lost.warnings));
assert.deepEqual(answer("flights",both,kept,"select count(*) as flights from flights where origin='JFK' and month=7").flatMap(x=>x.warnings),[]);
assert.deepEqual(answer("flights","What was the arrival delay rate at JFK and at LGA?",`select ${delay} where origin='JFK'`,`select ${delay} where origin='LGA'`).flatMap(x=>x.warnings),[]);
// One result by month and one by carrier split the question between them.
assert.deepEqual(answer("flights","What was the arrival delay rate by month and by carrier?",`select month,${delay} group by month`,`select carrier,${delay} group by carrier`).flatMap(x=>x.warnings),[]);
// Two results by year do not stand for a split by month, also when the question compares them.
const yearly=[`select year,${delay} group by year`,"select year,count(*) as flights from flights group by year"];
for(const question of ["Show the monthly arrival delay rate and the monthly number of flights.","How does the monthly arrival delay rate compare with the monthly number of flights?"]){
  assert(answer("flights",question,...yearly).every(x=>x.warnings.some(w=>/each month\. The query splits by year/.test(w.text))),question);
  assert.deepEqual(answer("flights",question,...yearly.map(sql=>sql.replaceAll("year","month"))).flatMap(x=>x.warnings),[]);
}
// One split that both measures share is missing from the result that lacks it, whatever the other result holds.
const [rate,flights]=yearly, months=sql=>sql.replaceAll("year","month"), all="select count(*) as flights from flights";
const texts=(db,question,...queries)=>answer(db,question,...queries).map(x=>x.warnings.map(w=>w.text).join(" "));
for(const question of ["Show the monthly arrival delay rate and the monthly number of flights.","For each month, what was the arrival delay rate and how many flights were there?"])
  for(const second of [flights,all]){
    const [right,wrong]=texts("flights",question,months(rate),second);
    assert.equal(right,"",question);
    assert.match(wrong,/each month/,question);
  }
assert.deepEqual(texts("flights","What was the arrival delay rate by month, and how many flights were there?",months(rate),all),["",""]);
assert.match(texts("flights","What was the arrival delay rate by month, and how many flights were there?",months(rate),flights)[1],/each month/);
assert.deepEqual(texts("flights","What was the arrival delay rate by month and carrier?",months(rate),`select carrier,${delay} group by carrier`),["",""]);
assert.match(texts("flights","What was the monthly arrival delay rate by carrier?",months(rate),`select carrier,${delay} group by carrier`)[1],/each month/);
// Both measures share the two splits, so a result by carrier alone lacks the month.
const pair="Show the arrival delay rate and the number of flights by carrier and month.", split=(keys,what)=>`select ${keys},${what} group by ${keys}`;
assert.match(texts("flights",pair,split("carrier,month",delay),split("carrier","count(*) as flights from flights"))[1],/each month/);
assert.deepEqual(texts("flights",pair,split("carrier,month",delay),split("carrier,month","count(*) as flights from flights")),["",""]);
// The rate by month and the count by carrier are not two views of one measure. Two views of the rate are.
{
  const [byMonth,byFlights]=texts("flights",pair,split("month",delay),split("carrier","count(*) as flights from flights"));
  assert.match(byMonth,/carrier/);
  assert.match(byFlights,/month/);
}
const twice="What was the arrival delay rate by month and carrier?", beside="avg(arr_delay>=15) as delay_rate,count(*) as flights from flights";
assert.deepEqual(texts("flights",twice,split("month",beside),split("carrier",delay)),["",""]);
// Two steps of the calendar may have one result each.
const orders=step=>`select strftime('${step}',o_orderdate) as step,count(*) as orders from orders group by 1`, steps="How many orders were placed by month and by weekday?";
assert.deepEqual(texts("commerce",steps,orders("%Y-%m"),orders("%w")),["",""]);
assert(texts("commerce",steps,orders("%Y-%m"),orders("%Y-%m")).every(x=>/weekday/.test(x)));
// A comparison of the carriers with the overall rate needs one result by carrier.
const against="Compare the arrival delay rate by carrier with the overall rate.";
assert.deepEqual(answer("flights",against,`select carrier,${delay} group by carrier`,`select ${delay}`).flatMap(x=>x.warnings),[]);
// So do one by customer country and one by supplier country. A second result by customer country leaves the supplier's out.
// The SQL of an average per flight and per aircraft is the same, so its name is compared with what the question averages.
const perFlight=(question,column="p.seats",group="",more="")=>answer("flights",question,`select ${group&&group+","}${more}avg(${column}) as average_value_per_flight from flights f join planes p on p.tailnum=f.tailnum ${group&&"group by "+group}`)[0].warnings.filter(w=>/counts one again/.test(w.text)).length;
for(const [warned,...x] of [
  [1,"What is the average number of seats of the aircraft that flew?"],
  [1,"What is the average number of seats per aircraft?"],
  [1,"How many seats per plane on average?"],
  [1,"What was the average number of seats per aircraft for flights from JFK?"],
  [1,"What is the average number of engines of planes used by each airline?","p.engines","f.carrier"],
  [1,"What is the average delay per flight and the average age of the aircraft?","p.year","","avg(f.arr_delay) as average_delay,"],
  [1,"Among the aircraft with at least one flight, what is the average number of seats per aircraft?"],
  [0,"What was the average number of seats per flight for flights with aircraft records?"],
  [0,"What was the average number of seats per flight and the average age of the aircraft?"],
  [0,"What was the average number of seats per departure?"],
  [0,"How many seats did the average flight have?"],
  [0,"What was the average aircraft size, in seats, on flights from JFK?"],
  [0,"For flights from JFK, what was the average capacity of the aircraft?"],
  [0,"What was the average number of plane seats per flight by airline?","p.seats","f.carrier"],
  [0,"What was the average number of seats by airline?","p.seats","f.carrier"],
  [0,"What was the average number of seats per aircraft, by tail number?","p.seats","p.tailnum"],
  // "Per aircraft" belongs to another measure
  [0,"How many seats did the average flight have, and how many flights were there per aircraft?"],
  [0,"What was the average number of seats by airline, and the number of flights per aircraft?","p.seats","f.carrier"],
  [0,"What was the average number of seats by airline and the average delay per aircraft?","p.seats","f.carrier"],
  [0,"For each airline, show average seats, average delay, and flights per aircraft.","p.seats","f.carrier"],
  [0,"Compare average seats by airline with miles per aircraft.","p.seats","f.carrier"],
  [0,"Show average seats by airline as well as total distance per aircraft.","p.seats","f.carrier"],
  [0,"How many miles did airlines fly per aircraft, and how many seats did flights have on average?"],
  [0,"For each airline, show the average number of seats on a flight and the average age of the aircraft.","p.seats","f.carrier"],
  [0,"What was the average number of seats by airline and the average age of the aircraft?","p.seats","f.carrier"],
  [0,"How many seats per plane did a typical flight have?"],
  // The aircraft only describes the flight, a group or a filter
  [0,"What was the average number of seats per aircraft flight?"],
  [0,"What was the average number of seats per aircraft departure by airline?","p.seats","f.carrier"],
  [0,"What was the average number of seats per plane, weighted by flights?"],
  [0,"What was the average number of seats by aircraft manufacturer?","p.seats","p.manufacturer"],
  [0,"What was the average number of seats per plane manufacturer?","p.seats","p.manufacturer"],
  [0,"What was the average number of seats in July, excluding Boeing planes?"],
  [0,"What was the average number of seats by origin, ignoring trips without aircraft records?","p.seats","f.origin"],
])assert.equal(perFlight(...x),warned,x[0]);
// Both averages are right when the question compares them, in one query or in two.
const eachPlane="with used as (select distinct p.tailnum,p.seats from flights f join planes p on p.tailnum=f.tailnum) select ", eachFlight="select avg(p.seats) as average_seats_per_flight from flights f join planes p on p.tailnum=f.tailnum";
for(const queries of [[eachPlane+`(select avg(seats) from used) as average_seats_per_aircraft,(${eachFlight}) as average_seats_per_flight`],[eachPlane+"avg(seats) as average_seats_per_aircraft from used",eachFlight]])
  assert.deepEqual(answer("flights","Compare the average number of seats per aircraft with the average number of seats on a flight.",...queries).flatMap(x=>x.warnings),[]);
// A total, an average of averages and a list of single aircraft do not give the average per aircraft.
const again=(question,...queries)=>answer("flights",question,...queries).flatMap(x=>x.warnings).filter(w=>/counts one again/.test(w.text)).length;
assert.equal(again("What is the total number of seats and the average number of seats per aircraft?",eachPlane+"sum(seats) as total_seats from used",eachFlight),1);
assert.equal(again("What is the average number of seats per aircraft?","with x as (select f.carrier,"+eachFlight.slice(7)+" group by f.carrier) select avg(average_seats_per_flight) as average_seats from x"),1);
assert.equal(again("What is the average number of seats per aircraft?",eachFlight,"select p.tailnum,"+eachFlight.slice(7)+" group by p.tailnum"),1);
const compared="Compare the average number of seats per aircraft with the average number of seats on a flight.";
const largest=key=>`with u as (select ${key},max(p.seats) as seats from flights f join planes p on p.tailnum=f.tailnum group by ${key}) select avg(seats) as average_seats from u`;
assert.deepEqual(["p.tailnum","f.tailnum","f.rownames","f.carrier"].map(key=>again(compared,largest(key),eachFlight)),[0,0,1,1]);
// A driver qualifies once in a race, so per driver and per result are the same there.
const qualified=group=>answer("racing","What was the average number of career wins per driver?",`select ${group&&"q.raceId,"}avg(d.totalRaceWins) as average_wins_per_result from races_qualifying_results q join drivers d on d.id=q.driverId ${group}`)[0].warnings.length;
assert.deepEqual([qualified(""),qualified("group by q.raceId")],[1,0]);

const byCountry=side=>`select ${profit} ${side} group by n_name`;
assert.deepEqual(answer("commerce",twoRoles,byCountry(buyers),byCountry(sellers)).flatMap(x=>x.warnings),[]);
assert(answer("commerce",twoRoles,byCountry(buyers),byCountry(buyers)).every(x=>x.warnings.some(w=>/names the supplier’s nation/.test(w.text))));

// The receipt names the formula that code recognized. The name of the column is the AI's.
const row=(list,label)=>list[0].rows.find(x=>x.label===label);
const alias=answer("flights","What was the cancellation rate?","select avg(arr_delay>=15) as cancellation_rate from flights");
assert.deepEqual([row(alias,"Measure").text,row(alias,"Measure").by],["delay rate","code"]);
assert.deepEqual([row(alias,"Shown as").text,row(alias,"Shown as").by],["cancellation rate","ai"]);
assert(alias[0].warnings.some(x=>x.text.includes("cancellation")));
// What the reader sees names the rule and the step that ran.
assert.equal(row(answer("flights",jfk,`select ${delay} where not (origin='JFK')`),"Filter").text,"origin is not JFK");
assert.equal(row(answer("flights",jfk,`select ${delay} where origin='JFK' or arr_delay>60`),"Filter").text,"origin is JFK or arrival delay is above 60");
assert.equal(row(answer("flights",july,`select ${delay} where not (month=7)`),"Period").text,"January 2013 to June 2013, August 2013 to December 2013");
assert.match(row(answer("flights",monthly,`select month,${delay} group by month`),"Grouping").text,/by month$/);
assert.deepEqual(["partition by carrier",""].map(x=>row(answer("flights",byCarrier,`select distinct carrier,avg(arr_delay>=15) over (${x}) as delay_rate from flights`),"Grouping").text),["airline","none"]);
// "As your question asks" needs a split that the question asked for.
const grouping=question=>row(answer("flights",question,`select month,${delay} group by month`),"Grouping");
assert.deepEqual(["Show the monthly arrival delay rate.","What was the arrival delay rate per flight?"].map(x=>[grouping(x).note,grouping(x).by]),[["as your question asks","code"],["","ai"]]);
console.log(cases.length+" readings of SQL, results on their own, and names of measures and steps passed");
