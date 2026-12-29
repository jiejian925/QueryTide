/*
 * 40 questions, each with a right query and one broken on purpose, 8 for each kind of mistake.
 * No AI is asked. The two queries of a pair differ only in the mistake, and their results must differ too.
 * [dataset, question, measure, right, broken]
 * `named` holds what the warning of each broken query has to say. A warning about something else is no evidence.
 */
const lines = "lineitem join orders on o_orderkey=l_orderkey";
const customer = "join customer on c_custkey=o_custkey";
const region = customer + " join nation on n_nationkey=c_nationkey join region on r_regionkey=n_regionkey";
const cost = "join partsupp on ps_partkey=l_partkey and ps_suppkey=l_suppkey";
const revenue = "sum(l_extendedprice*(1-l_discount)) as revenue";
const profit = "sum(l_extendedprice*(1-l_discount)-l_quantity*ps_supplycost) as gross_profit";
const overdue = "avg(l_receiptdate>l_commitdate) as late_rate from lineitem";
const placed = (from, to) => `o_orderdate>='${from}' and o_orderdate<'${to}'`;
const received = (from, to) => `l_receiptdate>='${from}' and l_receiptdate<'${to}'`;
const both = "orders o join shipments s on s.order_id=o.order_id";
const bought = (from, to) => `o.purchase_date>='${from}' and o.purchase_date<'${to}'`;
const late = `avg(s.actual>s.promised) as late_rate from ${both}`;
const delayed = "avg(arr_delay>=15) as delay_rate from flights";
const results = "races_race_results f join races r on r.id=f.raceId join drivers d on d.id=f.driverId join constructors c on c.id=f.constructorId";
const wins = "sum(cast(f.positionNumber as integer)=1) as wins from " + results;
const podiums = "avg(coalesce(cast(f.positionNumber as integer) between 1 and 3,0)) as podium_rate from " + results;
const seasons = (from, to) => `cast(r.year as integer) between ${from} and ${to}`;

/** Something the question names is missing from the query. */
const missing = [
  ["commerce", "What was net revenue from customers in Asia on orders placed in 1997?", "revenue",
    `select ${revenue} from ${lines} ${region} where r_name='ASIA' and ${placed("1997-01-01", "1998-01-01")}`,
    `select ${revenue} from ${lines} ${region} where ${placed("1997-01-01", "1998-01-01")}`],
  ["commerce", "How many deliveries went by SHIP in 1996, by receipt date?", "deliveries",
    `select count(*) as deliveries from lineitem where l_shipmode='SHIP' and ${received("1996-01-01", "1997-01-01")}`,
    `select count(*) as deliveries from lineitem where ${received("1996-01-01", "1997-01-01")}`],
  ["delivery", "What was the late rate for SP in 2018?", "late_rate", `select ${late} where o.state='SP'`, `select ${late}`],
  ["delivery", "What was the late rate by state for orders purchased in June 2018?", "late_rate",
    `select o.state,${late} where ${bought("2018-06-01", "2018-07-01")} group by o.state`,
    `select o.state,${late} group by o.state`],
  ["flights", "What was the arrival delay rate for flights from JFK?", "delay_rate", `select ${delayed} where origin='JFK'`, `select ${delayed}`],
  ["flights", "What was the arrival delay rate for Delta, code DL, in each month?", "delay_rate",
    `select month,${delayed} where carrier='DL' group by month`,
    `select month,${delayed} group by month`],
  ["racing", "How many Grands Prix did Lewis Hamilton win in 2019?", "wins",
    `select ${wins} where d.name='Lewis Hamilton' and r.year='2019'`,
    `select ${wins} where d.name='Lewis Hamilton'`],
  ["racing", "What was Ferrari's podium rate in 2022?", "podium_rate",
    `select ${podiums} where c.name='Ferrari' and r.year='2022'`,
    `select ${podiums} where r.year='2022'`],
];
/** The query has a filter that nobody asked for. */
const unasked = [
  ["commerce", "What was net revenue by ship mode for orders placed in 1995?", "revenue",
    `select l_shipmode,${revenue} from ${lines} ${customer} where ${placed("1995-01-01", "1996-01-01")} group by l_shipmode`,
    `select l_shipmode,${revenue} from ${lines} ${customer} where c_mktsegment='BUILDING' and ${placed("1995-01-01", "1996-01-01")} group by l_shipmode`],
  ["commerce", "What fraction of lines received in 1996 came after the commit date?", "late_rate",
    `select ${overdue} where ${received("1996-01-01", "1997-01-01")}`,
    `select ${overdue} where l_shipmode='AIR' and ${received("1996-01-01", "1997-01-01")}`],
  ["delivery", "What was the overall late rate in 2018?", "late_rate", `select ${late}`, `select ${late} where o.state<>'BA'`],
  ["delivery", "What was the late rate in each purchase month of 2018?", "late_rate",
    `select strftime('%Y-%m',o.purchase_date) as month,${late} group by 1`,
    `select strftime('%Y-%m',o.purchase_date) as month,${late} where o.state='SP' group by 1`],
  ["flights", "What was the arrival delay rate at each origin airport?", "delay_rate",
    `select origin,${delayed} group by origin`,
    `select origin,${delayed} where distance>500 group by origin`],
  ["flights", "What was the arrival delay rate in July?", "delay_rate",
    `select ${delayed} where month=7`,
    `select ${delayed} where month=7 and origin<>'LGA'`],
  ["racing", "How many Grands Prix did Max Verstappen win in 2021?", "wins",
    `select ${wins} where d.name='Max Verstappen' and r.year='2021'`,
    `select ${wins} where d.name='Max Verstappen' and r.year='2021' and f.gridPositionNumber='1'`],
  ["racing", "What was Red Bull's podium rate in 2021?", "podium_rate",
    `select ${podiums} where c.name='Red Bull' and r.year='2021'`,
    `select ${podiums} where c.name='Red Bull' and r.year='2021' and f.reasonRetired is null`],
];
/** The period is right but it limits another date column. */
const date = [
  ["commerce", "What was net revenue for orders placed in 1994?", "revenue",
    `select ${revenue} from ${lines} where ${placed("1994-01-01", "1995-01-01")}`,
    `select ${revenue} from ${lines} where ${received("1994-01-01", "1995-01-01")}`],
  ["commerce", "How many deliveries were received in 1997, by customer region?", "deliveries",
    `select r_name,count(*) as deliveries from ${lines} ${region} where ${received("1997-01-01", "1998-01-01")} group by r_name`,
    `select r_name,count(*) as deliveries from ${lines} ${region} where ${placed("1997-01-01", "1998-01-01")} group by r_name`],
  ["delivery", "What was the late rate for orders purchased in July 2018?", "late_rate",
    `select ${late} where ${bought("2018-07-01", "2018-08-01")}`,
    `select ${late} where s.promised>='2018-07-01' and s.promised<'2018-08-01'`],
  ["delivery", "What was the late rate by state for orders purchased in the last quarter of 2018?", "late_rate",
    `select o.state,${late} where ${bought("2018-10-01", "2019-01-01")} group by o.state`,
    `select o.state,${late} where s.actual>='2018-10-01' and s.actual<'2019-01-01' group by o.state`],
  ["flights", "What was the arrival delay rate on 4 July 2013?", "delay_rate",
    `select ${delayed} where month=7 and day=4`,
    `select ${delayed} where substr(time_hour,1,10)='2013-07-04'`],
  ["flights", "What was the arrival delay rate by origin in March?", "delay_rate",
    `select origin,${delayed} where month=3 group by origin`,
    `select origin,${delayed} where substr(time_hour,1,7)='2013-03' group by origin`],
  ["racing", "How many Grands Prix did McLaren win in June 2025, by race date?", "wins",
    `select ${wins} where c.name='McLaren' and r.date>='2025-06-01' and r.date<'2025-07-01'`,
    `select ${wins} where c.name='McLaren' and r.qualifyingDate>='2025-06-01' and r.qualifyingDate<'2025-07-01'`],
  ["racing", "What was Ferrari's podium rate at races held in December 2024?", "podium_rate",
    `select ${podiums} where c.name='Ferrari' and r.date>='2024-12-01' and r.date<'2025-01-01'`,
    `select ${podiums} where c.name='Ferrari' and r.qualifyingDate>='2024-12-01' and r.qualifyingDate<'2025-01-01'`],
];
/** Part of the period that the question names is left out. */
const partial = [
  ["commerce", "What was gross profit on orders placed in 1996?", "gross_profit",
    `select ${profit} from ${lines} ${cost} where ${placed("1996-01-01", "1997-01-01")}`,
    `select ${profit} from ${lines} ${cost} where ${placed("1996-01-01", "1996-12-31")}`],
  ["commerce", "How many orders were placed in the second half of 1995?", "orders",
    `select count(distinct o_orderkey) as orders from orders where ${placed("1995-07-01", "1996-01-01")}`,
    `select count(distinct o_orderkey) as orders from orders where ${placed("1995-07-01", "1995-12-01")}`],
  ["delivery", "What was the late rate for orders purchased in the first quarter of 2018?", "late_rate",
    `select ${late} where ${bought("2018-01-01", "2018-04-01")}`,
    `select ${late} where ${bought("2018-01-01", "2018-03-31")}`],
  ["delivery", "What was the late rate in RJ for orders purchased in the first half of 2018?", "late_rate",
    `select ${late} where o.state='RJ' and ${bought("2018-01-01", "2018-07-01")}`,
    `select ${late} where o.state='RJ' and ${bought("2018-01-01", "2018-06-01")}`],
  ["flights", "What was the arrival delay rate in the first half of 2013?", "delay_rate",
    `select ${delayed} where month between 1 and 6`,
    `select ${delayed} where month between 1 and 5`],
  ["flights", "What was the arrival delay rate in December by origin?", "delay_rate",
    `select origin,${delayed} where month=12 group by origin`,
    `select origin,${delayed} where month=12 and day<31 group by origin`],
  ["racing", "How many Grands Prix did Mercedes win from 2014 to 2016?", "wins",
    `select ${wins} where c.name='Mercedes' and ${seasons(2014, 2016)}`,
    `select ${wins} where c.name='Mercedes' and ${seasons(2014, 2015)}`],
  ["racing", "What was Red Bull's podium rate over the 2023 season?", "podium_rate",
    `select ${podiums} where c.name='Red Bull' and r.year='2023'`,
    `select ${podiums} where c.name='Red Bull' and r.year='2023' and cast(r.round as integer)<22`],
];
/** Averages, rates or distinct counts of smaller groups are averaged or added up again. */
const regroup = [
  ["commerce", "What share of lines on orders placed in 1996 came after the commit date?", "late_rate",
    `select avg(l_receiptdate>l_commitdate) as late_rate from ${lines} where ${placed("1996-01-01", "1997-01-01")}`,
    `with m as (select strftime('%Y',l_receiptdate) as year,avg(l_receiptdate>l_commitdate) as rate from ${lines} where ${placed("1996-01-01", "1997-01-01")} group by 1) select avg(rate) as late_rate from m`],
  ["commerce", "How many different customers ordered in 1997?", "customers",
    `select count(distinct o_custkey) as customers from orders where ${placed("1997-01-01", "1998-01-01")}`,
    `with m as (select strftime('%m',o_orderdate) as month,count(distinct o_custkey) as n from orders where ${placed("1997-01-01", "1998-01-01")} group by 1) select sum(n) as customers from m`],
  ["delivery", "What was the late rate in the second quarter of 2018?", "late_rate",
    `select ${late} where ${bought("2018-04-01", "2018-07-01")}`,
    `with m as (select o.state,${late} where ${bought("2018-04-01", "2018-07-01")} group by o.state) select avg(late_rate) as late_rate from m`],
  ["delivery", "On how many different days were orders purchased that arrived late?", "purchase_days",
    `select count(distinct o.purchase_date) as purchase_days from ${both} where s.actual>s.promised`,
    `with m as (select o.state,count(distinct o.purchase_date) as n from ${both} where s.actual>s.promised group by o.state) select sum(n) as purchase_days from m`],
  ["flights", "What was the average arrival delay in 2013, in minutes?", "average_delay",
    "select avg(arr_delay) as average_delay from flights",
    "with m as (select carrier,avg(arr_delay) as delay from flights group by carrier) select avg(delay) as average_delay from m"],
  ["flights", "How many different aircraft flew from New York in 2013?", "aircraft",
    "select count(distinct tailnum) as aircraft from flights",
    "with m as (select month,count(distinct tailnum) as n from flights group by month) select sum(n) as aircraft from m"],
  ["racing", "What was Ferrari's podium rate from 2018 to 2020?", "podium_rate",
    `select ${podiums} where c.name='Ferrari' and ${seasons(2018, 2020)}`,
    `with m as (select r.year,${podiums} where c.name='Ferrari' and ${seasons(2018, 2020)} group by r.year) select avg(podium_rate) as podium_rate from m`],
  ["racing", "How many different drivers won a Grand Prix from 2010 to 2019?", "winners",
    `select count(distinct f.driverId) as winners from ${results} where cast(f.positionNumber as integer)=1 and ${seasons(2010, 2019)}`,
    `with m as (select r.year,count(distinct f.driverId) as n from ${results} where cast(f.positionNumber as integer)=1 and ${seasons(2010, 2019)} group by r.year) select sum(n) as winners from m`],
];

export const kinds = {
  missing: "Something named is missing",
  unasked: "A filter nobody asked for",
  date: "Another date column",
  partial: "Part of the period left out",
  regroup: "Averages or distinct counts combined again",
};
const averages = "averages averages of smaller groups", counts = (what) => "adds up different " + what + " counts";
const named = {
  missing: ["“Asia”", "“SHIP”", "“SP”", "June 2018. The query covers all dates", "“JFK”", "“DL”", "2019. The query covers all dates", "“Ferrari”"],
  unasked: ["BUILDING", "“AIR”", "state is not BA", "“SP”", "distance is above 500", "origin is not LGA", "mention 1.", "is missing"],
  date: ["uses the receipt date", "uses the order date", "uses the promised date", "uses the delivery date", "uses the UTC hour", "uses the UTC hour", "uses the qualifying date", "uses the qualifying date"],
  partial: ["leaves out 31 Dec 1996", "leaves out December 1995", "leaves out 31 Mar 2018", "leaves out June 2018", "leaves out June 2013", "leaves out 31 Dec 2013", "leaves out 2016", "round is below 22"],
  regroup: [averages, counts("customer"), averages, counts("purchase"), averages, counts("aircraft"), averages, counts("driver")],
};
// A race number is no date, so the season cut short in partial-8 shows up as a filter that nobody asked for.
const seenAs = { "partial-8": "unasked" };
export const pairs = Object.entries({ missing, unasked, date, partial, regroup }).flatMap(([kind, list]) =>
  list.map(([dataset, question, measure, right, broken], i) => ({ id: kind + "-" + (i + 1), kind, seenAs: seenAs[kind + "-" + (i + 1)] || kind, named: named[kind][i], dataset, question, measure, right, broken })),
);
