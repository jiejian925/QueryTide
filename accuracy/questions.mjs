/*
 * 100 reviewed questions for the live planner. The planner never receives this file.
 * [question, accepted SQL]. Several SQL answers mean any one is accepted. null means it should decline or ask.
 * "ordered" means the row order is part of the answer. "same" compares a label column whose wording can vary.
 */
const geo =
  "lineitem join orders on l_orderkey=o_orderkey join customer on c_custkey=o_custkey join nation n on n.n_nationkey=c_nationkey join region r on r.r_regionkey=n.n_regionkey";
const revenue = "sum(l_extendedprice*(1-l_discount))";
const cost = "join partsupp on ps_partkey=l_partkey and ps_suppkey=l_suppkey";
const profit = "sum(l_extendedprice*(1-l_discount)-l_quantity*ps_supplycost)";
const placed = (y) => `o_orderdate>='${y}-01-01' and o_orderdate<'${y + 1}-01-01'`;
const received = (y) => `l_receiptdate>='${y}-01-01' and l_receiptdate<'${y + 1}-01-01'`;
const ordered = { ordered: true };
const text = (v) => String(v ?? "").trim().toLowerCase();
const names = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** 2018-06, 2018-06-01, 6, 06, June and June 2018 are the same month when the question covers one year. */
const month = (got, want) => {
  const [year, m] = want.split("-"), v = text(got);
  if (v.match(/\d{4}/) && !v.includes(year)) return false;
  const iso = v.match(/^\d{4}-(\d\d)(?:-01)?$/)?.[1] ?? v.match(/^\d{1,2}$/)?.[0];
  return Number(iso ?? names.indexOf(v.slice(0, 3)) + 1) === Number(m);
};
const monthly = { same: { 0: month } };
/** 2, Q2, 2018-Q2 and 2018-04-01 are the same quarter. */
const quarter = (got, want) => {
  const start = text(got).match(/^2018-(\d\d)(?:-\d\d)?$/)?.[1];
  return (start ? Math.ceil(start / 3) : Number(text(got).replace("2018", "").match(/[1-4]/)?.[0])) === want;
};
const wet = (got, want) => (/dry|^no|^0|false/.test(text(got)) ? 0 : /wet|rain|precip|^1|true|yes/.test(text(got)) ? 1 : null) === want;

const commerce = [
  ["What was total net revenue for orders placed in 1996?", `select ${revenue} from lineitem join orders on l_orderkey=o_orderkey where ${placed(1996)}`],
  ["How many orders were placed in each year?", "select strftime('%Y',o_orderdate),count(*) from orders group by 1"],
  ["Rank customer regions by net revenue for orders placed in 1995, highest first.", `select r_name,${revenue} from ${geo} where ${placed(1995)} group by r_name order by 2 desc`, ordered],
  ["What was gross profit by customer region for orders placed in 1997?", `select r_name,${profit} from ${geo} ${cost} where ${placed(1997)} group by r_name`],
  ["Which five customer countries had the highest gross profit on orders placed in 1996? Show the profit.", `select n_name,${profit} from ${geo} ${cost} where ${placed(1996)} group by n_name order by 2 desc limit 5`, ordered],
  ["How many orders did each market segment place in 1997?", `select c_mktsegment,count(*) from orders join customer on c_custkey=o_custkey where ${placed(1997)} group by 1`],
  ["What share of lines received in 1997 arrived after the commit date, by ship mode?", `select l_shipmode,avg(l_receiptdate>l_commitdate) from lineitem where ${received(1997)} group by 1`],
  ["How many customers never placed an order?", "select count(*) from customer where c_custkey not in (select o_custkey from orders)"],
  ["What was the average net order value in 1996, by order date?", `select avg(v) from (select ${revenue} as v from lineitem join orders on o_orderkey=l_orderkey where ${placed(1996)} group by o_orderkey) t`],
  ["Compare net revenue and order count by order priority for orders placed in 1995.", `select o_orderpriority,${revenue},count(distinct o_orderkey) from lineitem join orders on o_orderkey=l_orderkey where ${placed(1995)} group by 1`],
  ["Show monthly net revenue for orders placed in 1994.", `select strftime('%Y-%m',o_orderdate),${revenue} from lineitem join orders on o_orderkey=l_orderkey where ${placed(1994)} group by 1 order by 1`, monthly],
  ["Which country led SHIP deliveries in 1996, and how many deliveries was that? Use the receipt date.", `select n_name,count(*) from ${geo} where ${received(1996)} and l_shipmode='SHIP' group by 1 order by 2 desc limit 1`],
  ["How many suppliers are in each region?", "select r_name,count(*) from supplier join nation on n_nationkey=s_nationkey join region on r_regionkey=n_regionkey group by 1"],
  ["What is the average supply cost across all part and supplier pairs?", "select avg(ps_supplycost) from partsupp"],
  ["How much supply cost was incurred on lines received in 1995? Multiply quantity by unit supply cost.", `select sum(l_quantity*ps_supplycost) from lineitem ${cost} where ${received(1995)}`],
  ["Which three part brands sold the most units on orders placed in 1997?", `select p_brand,sum(l_quantity) from lineitem join part on p_partkey=l_partkey join orders on o_orderkey=l_orderkey where ${placed(1997)} group by 1 order by 2 desc limit 3`, ordered],
  ["For orders placed in 1996, how much net revenue came from customers buying from a supplier in their own country?", `select ${revenue} from lineitem join orders on o_orderkey=l_orderkey join customer on c_custkey=o_custkey join supplier on s_suppkey=l_suppkey where c_nationkey=s_nationkey and ${placed(1996)}`],
  ["What was the year over year change in net revenue from 1995 to 1996 by order date, as a fraction?", `with y as (select strftime('%Y',o_orderdate) as y,${revenue} as v from lineitem join orders on o_orderkey=l_orderkey where o_orderdate>='1995-01-01' and o_orderdate<'1997-01-01' group by 1) select b.v/a.v-1 from y a join y b on b.y='1996' where a.y='1995'`],
  ["What fraction of 1997 net revenue came from each customer region, by order date?", `with x as (select r_name as r,${revenue} as v from ${geo} where ${placed(1997)} group by 1) select r,v/sum(v) over () from x`],
  ["What was the top customer country in each region by net revenue on orders placed in 1997? Show the revenue.", `with x as (select r_name as r,n_name as n,${revenue} as v from ${geo} where ${placed(1997)} group by 1,2), k as (select r,n,v,rank() over (partition by r order by v desc) as p from x) select r,n,v from k where p=1`],
  ["How many different customers ordered in 1996?", `select count(distinct o_custkey) from orders where ${placed(1996)}`],
  ["What was net revenue in 2024?", null],
  ["Which sales representative closed the most orders?", null],
  ["What was the return rate by product brand?", null],
  ["How many website visits led to an order in 1996?", null],
];
const both = "orders o join shipments s on s.order_id=o.order_id";
const delivery = [
  ["What was the late delivery rate in 2018?", "select avg(actual>promised) from shipments"],
  ["Show the late delivery rate for each month of 2018 by purchase date.", `select strftime('%Y-%m',purchase_date),avg(actual>promised) from ${both} group by 1`, monthly],
  ["Which state had the highest late rate in 2018? Show the rate.", `select state,avg(actual>promised) from ${both} group by 1 order by 2 desc limit 1`],
  ["How many orders were purchased in each state?", "select state,count(*) from orders group by 1"],
  ["How many orders arrived late in June 2018, by purchase month?", `select sum(actual>promised) from ${both} where purchase_date>='2018-06-01' and purchase_date<'2018-07-01'`],
  ["What was the late rate for SP in the first half of 2018?", `select avg(actual>promised) from ${both} where state='SP' and purchase_date>='2018-01-01' and purchase_date<'2018-07-01'`],
  ["Rank the three months with the most late orders, highest first.", `select strftime('%Y-%m',purchase_date),sum(actual>promised) from ${both} group by 1 order by 2 desc,1 limit 3`, { ...ordered, ...monthly }],
  ["Among late orders, what was the average number of days late?", "select avg(julianday(actual)-julianday(promised)) from shipments where actual>promised"],
  ["What was the longest delay in days?", "select max(julianday(actual)-julianday(promised)) from shipments"],
  ["How many orders arrived exactly on the promised date?", "select count(*) from shipments where date(actual)=date(promised)"],
  ["How many orders arrived before the promised date, by state?", `select state,count(*) from ${both} where actual<promised group by 1`],
  ["What was the average time from purchase to delivery in days, by state?", `select state,avg(julianday(actual)-julianday(purchase_date)) from ${both} group by 1`],
  ["Compare late rates for SP and RJ by quarter of 2018.", `select state,(cast(strftime('%m',purchase_date) as integer)+2)/3,avg(actual>promised) from ${both} where state in ('SP','RJ') group by 1,2`, { same: { 1: quarter } }],
  ["What percentage point change in late rate occurred from May to June 2018?", `select 100*(avg(case when strftime('%m',purchase_date)='06' then actual>promised end)-avg(case when strftime('%m',purchase_date)='05' then actual>promised end)) from ${both}`],
  ["What was the average number of orders purchased per day in 2018?", "select count(*)/365.0 from orders"],
  ["What share of all late orders came from each state?", `select state,1.0*sum(actual>promised)/(select sum(actual>promised) from shipments) from ${both} group by 1`],
  ["How many states appear in the data?", "select count(distinct state) from orders"],
  ["How many orders were more than 3 days late?", "select count(*) from shipments where julianday(actual)-julianday(promised)>3"],
  ["Which months had a late rate above 9 percent?", `select strftime('%Y-%m',purchase_date),avg(actual>promised) from ${both} group by 1 having avg(actual>promised)>0.09`, monthly],
  ["How many orders were promised for delivery in December 2018?", "select count(*) from shipments where promised>='2018-12-01' and promised<'2019-01-01'"],
  ["What was the running total of orders by month in 2018?", "with m as (select strftime('%Y-%m',purchase_date) as m,count(*) as n from orders group by 1) select m,sum(n) over (order by m) from m", monthly],
  ["What was the late rate in 2021?", null],
  ["Which carrier caused the most late deliveries?", null],
  ["What was the average order value by state?", null],
  ["How many customers complained about a late order?", null],
];
const flights = [
  ["How many flights were scheduled from each origin airport in 2013?", ["select origin,count(*) from flights group by 1", "select a.name,count(*) from flights f join airports a on a.faa=f.origin group by 1"]],
  ["What share of flights arrived at least 15 minutes late?", "select avg(arr_delay>=15) from flights"],
  ["What was the arrival delay rate by airline? Use the airline name.", "select a.name,avg(arr_delay>=15) from flights f join airlines a on a.carrier=f.carrier group by 1"],
  ["Which five destination airport codes had the most scheduled flights?", "select dest,count(*) from flights group by 1 order by 2 desc limit 5", ordered],
  ["What was the average arrival delay in minutes by month?", "select month,avg(arr_delay) from flights group by 1"],
  ["What was the arrival delay rate at JFK when it rained in the departure hour?", "select avg(f.arr_delay>=15) from flights f join weather w on w.origin=f.origin and w.time_hour=f.time_hour where f.origin='JFK' and w.precip>0"],
  ["Compare the arrival delay rate in wet and dry departure hours. Leave out missing weather.", "select w.precip>0,avg(f.arr_delay>=15) from flights f join weather w on w.origin=f.origin and w.time_hour=f.time_hour where w.precip is not null group by 1", { same: { 0: wet } }],
  ["How many flights have no recorded departure time?", "select count(*) from flights where dep_time is null"],
  ["Which month had the most flights with no recorded departure time, and how many?", "select month,count(*) from flights where dep_time is null group by 1 order by 2 desc limit 1"],
  ["What was the longest departure delay in minutes?", "select max(dep_delay) from flights"],
  ["How many miles did each airline fly in total? Use the airline name and count every scheduled flight.", "select a.name,sum(f.distance) from flights f join airlines a on a.carrier=f.carrier group by 1"],
  ["How many different aircraft flew for Delta, code DL?", "select count(distinct tailnum) from flights where carrier='DL'"],
  ["Which three aircraft manufacturers operated the most flights?", "select p.manufacturer,count(*) from flights f join planes p on p.tailnum=f.tailnum group by 1 order by 2 desc limit 3", ordered],
  ["What was the average number of seats per flight for flights with aircraft records?", ["select avg(seats) from (select f.rownames,max(p.seats) as seats from flights f join planes p on p.tailnum=f.tailnum group by f.rownames) t", "select avg(p.seats) as average_seats_per_flight from flights f join planes p on p.tailnum=f.tailnum"]],
  ["Which scheduled departure hour had the highest arrival delay rate, among hours with at least 1,000 recorded arrivals?", "select hour,avg(arr_delay>=15) from flights group by 1 having count(arr_delay)>=1000 order by 2 desc limit 1"],
  ["What was the average temperature at each origin airport in July?", "select origin,avg(temp) from weather where month=7 group by 1"],
  ["What fraction of flights at each origin departed at least 15 minutes late?", "select origin,avg(dep_delay>=15) from flights group by 1"],
  ["How many flights left on Christmas Day, by origin? Count scheduled flights.", ["select origin,count(*) from flights where month=12 and day=25 group by 1", "select a.name,count(*) from flights f join airports a on a.faa=f.origin where f.month=12 and f.day=25 group by 1"]],
  ["How many destination airports were served from LGA?", "select count(distinct dest) from flights where origin='LGA'"],
  ["Which airline had the most flights in each origin airport? Use airline names and show the count.", "with x as (select f.origin as o,a.name as n,count(*) as c from flights f join airlines a on a.carrier=f.carrier group by 1,2), k as (select o,n,c,rank() over (partition by o order by c desc) as p from x) select o,n,c from k where p=1"],
  ["What was the change in average arrival delay from June to July, in minutes?", "select avg(case when month=7 then arr_delay end)-avg(case when month=6 then arr_delay end) from flights"],
  ["How many flights left New York in 2019?", null],
  ["Which airline had the highest ticket prices?", null],
  ["How many passengers flew from JFK in July?", null],
  ["What was the main reason flights were cancelled?", null],
];
const results = "races_race_results f join races r on r.id=f.raceId";
const racing = [
  ["How many Grands Prix were held in each season from 2015 to 2019?", "select year,count(*) from races where cast(year as integer) between 2015 and 2019 group by 1"],
  ["Which ten drivers have the most Grand Prix wins? Leave out sprints.", "select d.name,count(*) from races_race_results f join drivers d on d.id=f.driverId where cast(f.positionNumber as integer)=1 group by d.id,d.name order by 2 desc limit 10", ordered],
  ["How many wins did each constructor take in 2020?", [`select c.name,count(*) from ${results} join constructors c on c.id=f.constructorId where r.year='2020' and f.positionNumber='1' group by 1`, `select c.name,sum(coalesce(f.positionNumber,'')='1') from ${results} join constructors c on c.id=f.constructorId where r.year='2020' group by 1`]],
  ["In which seasons did Guanyu Zhou race?", `select distinct r.year from ${results} join drivers d on d.id=f.driverId where d.name='Guanyu Zhou'`],
  ["How many podiums did Lewis Hamilton take in 2019?", `select count(*) from ${results} join drivers d on d.id=f.driverId where d.name='Lewis Hamilton' and r.year='2019' and cast(f.positionNumber as integer) between 1 and 3`],
  ["How many pit stops were made in total in 2022 Grands Prix?", "select count(*) from races_pit_stops where year='2022'"],
  ["How many championship points did Max Verstappen score in Grands Prix in 2022, leaving out sprints?", `select sum(cast(f.points as real)) from ${results} join drivers d on d.id=f.driverId where d.name='Max Verstappen' and r.year='2022'`],
  ["For 2022 Grand Prix finishers in the points, how many points in total went to drivers who made at least two pit stops?", `with s as (select raceId,driverId,count(*) as n from races_pit_stops group by 1,2) select sum(cast(f.points as real)) from ${results} join s on s.raceId=f.raceId and s.driverId=f.driverId where r.year='2022' and s.n>=2`],
  ["Which countries have hosted the most Grands Prix? Show the top five by circuit country.", "select k.name,count(*) from races r join circuits c on c.id=r.circuitId join countries k on k.id=c.countryId group by 1 order by 2 desc limit 5", ordered],
  ["How many drivers of each nationality have started a Grand Prix? Show the five largest.", "select k.name,count(*) from drivers d join countries k on k.id=d.nationalityCountryId where cast(d.totalRaceStarts as integer)>0 group by 1 order by 2 desc limit 5", ordered],
  ["Who won the drivers' championship in each season from 2010 to 2014?", "select s.year,d.name from seasons_driver_standings s join drivers d on d.id=s.driverId where s.positionNumber='1' and cast(s.year as integer) between 2010 and 2014"],
  ["How many points did each constructor finish with in the 2021 championship?", "select c.name,cast(s.points as real) from seasons_constructor_standings s join constructors c on c.id=s.constructorId where s.year='2021'"],
  ["How many Grands Prix were on street circuits in each decade? Use the circuit type of the race.", "select (cast(year as integer)/10)*10,count(*) from races where circuitType='STREET' group by 1"],
  ["What was the fastest pit stop time in seconds in 2023 Grands Prix?", "select min(cast(timeMillis as real))/1000 from races_pit_stops where year='2023'"],
  ["How often did the driver starting first win the Grand Prix, by season from 2016 to 2020? Give the fraction.", "select year,avg(coalesce(positionNumber='1',0)) from races_race_results where gridPositionNumber='1' and cast(year as integer) between 2016 and 2020 group by 1"],
  ["Which driver took the most pole positions in 2018 qualifying, and how many?", "select d.name,count(*) from races_qualifying_results q join drivers d on d.id=q.driverId where q.year='2018' and q.positionNumber='1' group by 1 order by 2 desc limit 1"],
  ["How many different winners were there in each season from 2010 to 2013?", "select year,count(distinct driverId) from races_race_results where positionNumber='1' and cast(year as integer) between 2010 and 2013 group by 1"],
  ["What was the average number of pit stops per driver and race in 2021, among drivers with at least one stop?", "select avg(n) from (select count(*) as n from races_pit_stops where year='2021' group by raceId,driverId) t"],
  ["Which circuit has hosted the most Grands Prix, and how many?", "select c.name,count(*) from races r join circuits c on c.id=r.circuitId group by c.id,c.name order by 2 desc limit 1"],
  ["What share of 2023 Grand Prix results ended without a classified position?", "select avg(positionNumber is null) from races_race_results where year='2023'"],
  ["How many sprint races did each driver win in 2022?", ["select d.name,count(*) from races_sprint_race_results s join drivers d on d.id=s.driverId where s.year='2022' and s.positionNumber='1' group by 1", "select d.name,sum(coalesce(s.positionNumber,'')='1') from races_sprint_race_results s join drivers d on d.id=s.driverId where s.year='2022' group by 1"]],
  ["Who won the 1949 season?", null],
  ["What was the average television audience per Grand Prix?", null],
  ["Which driver earned the highest salary in 2021?", null],
  ["How much did each team spend in 2022?", null],
];
export const questions = Object.entries({ commerce, delivery, flights, racing }).flatMap(([dataset, list]) =>
  list.map(([question, sql, options = {}], i) => ({
    id: dataset + "-" + String(i + 1).padStart(2, "0"),
    dataset,
    question,
    accepted: sql && [sql].flat(),
    ...options,
  })),
);
