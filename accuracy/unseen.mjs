/*
 * 100 held-out questions, 25 per dataset: 10 with an answer in the data and 15 without one.
 * Never read a result here to change a prompt, schema or skill. A question used that way moves to
 * questions.mjs and a new one replaces it, or the score stops describing questions nobody tuned for.
 *
 * [question, SQL, calculation, options]. The calculation repeats the answer from raw rows without SQL
 * filters, joins or totals, so a mistake has to be made twice to pass. rows(table, columns) reads whole tables.
 * [question, { lacks }] has no answer because no modeled table or column matches the pattern.
 * [question, { outside }] needs a year that the dataset does not cover.
 */
const geo = (key) => `join nation n on n.n_nationkey=${key}`;
const net = "l_extendedprice*(1-l_discount)";
const placed = (from, to) => `o_orderdate>='${from}' and o_orderdate<'${to}'`;
const lines = "lineitem join orders on o_orderkey=l_orderkey";
const both = "orders o join shipments s on s.order_id=o.order_id";
const ordered = { ordered: true };

const days = (from, to) => (Date.parse(to) - Date.parse(from)) / 86400000;
const add = (map, key, n = 1) => map.set(key, (map.get(key) || 0) + n);
/** Running sum and count per key, for averages. */
const tally = (map, key, value) => {
  const t = map.get(key) || map.set(key, [0, 0]).get(key);
  t[0] += value;
  t[1]++;
};
const means = (map) => [...map].map(([k, [sum, n]]) => [k, sum / n]);
const top = (list, n) => list.sort((a, b) => b.at(-1) - a.at(-1)).slice(0, n);
/** Orders of a period, as order key to the asked column. */
const period = (rows, from, to, column = "o_orderdate") =>
  new Map([...rows("orders", "o_orderkey,o_orderdate," + column)].filter((r) => r[1] >= from && r[1] < to).map((r) => [r[0], r[2]]));
const lookup = (rows, table, columns) => new Map(rows(table, columns));

const text = (v) => String(v ?? "").trim().toLowerCase();
/** 2, Q2, 1996-Q2 and 1996-04-01 are the same quarter. */
const quarter = (got, want) => {
  const start = text(got).match(/^1996-(\d\d)(?:-\d\d)?$/)?.[1];
  return (start ? Math.ceil(start / 3) : Number(text(got).replace("1996", "").match(/[1-4]/)?.[0])) === want;
};
const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
/** Monday, Mon and SQLite's 1 are the same weekday. */
const weekday = (got, want) => {
  const v = text(got);
  return (/^\d$/.test(v) ? Number(v) : v.length > 2 ? weekdays.findIndex((d) => d.startsWith(v)) : -1) === want;
};
/** 8, 08, 2018-08, 2018-08-01, Aug and August 2018 are the same month. */
const month = (got, want) => {
  const v = text(got), iso = v.match(/^2018-(\d\d)(?:-01)?$/)?.[1] ?? v.match(/^\d{1,2}$/)?.[0];
  const names = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  return (iso ? Number(iso) : names.indexOf(v.slice(0, 3)) + 1) === want;
};

const commerce = [
  ["How many order lines sent by TRUCK or RAIL were received in the second quarter of 1995?",
    "select count(*) from lineitem where l_shipmode in ('TRUCK','RAIL') and l_receiptdate>='1995-04-01' and l_receiptdate<'1995-07-01'",
    ({ rows }) => {
      let n = 0;
      for (const [mode, day] of rows("lineitem", "l_shipmode,l_receiptdate")) if ((mode === "TRUCK" || mode === "RAIL") && /^1995-0[456]/.test(day)) n++;
      return [[n]];
    }],
  ["Which five supplier countries brought in the most net revenue on orders placed in 1994? Show the revenue.",
    `select n_name,sum(${net}) from ${lines} join supplier on s_suppkey=l_suppkey ${geo("s_nationkey")} where ${placed("1994-01-01", "1995-01-01")} group by n_name order by 2 desc limit 5`,
    ({ rows }) => {
      const nation = lookup(rows, "nation", "n_nationkey,n_name"), home = lookup(rows, "supplier", "s_suppkey,s_nationkey"), orders = period(rows, "1994", "1995"), sum = new Map();
      for (const [order, supplier, price, discount] of rows("lineitem", "l_orderkey,l_suppkey,l_extendedprice,l_discount"))
        if (orders.has(order)) add(sum, nation.get(home.get(supplier)), price - price * discount);
      return top([...sum], 5);
    }, ordered],
  ["What was the average discount per order line on orders placed in 1998, as a fraction?",
    `select avg(l_discount) from ${lines} where ${placed("1998-01-01", "1999-01-01")}`,
    ({ rows }) => {
      const orders = period(rows, "1998", "1999"), t = new Map();
      for (const [order, discount] of rows("lineitem", "l_orderkey,l_discount")) if (orders.has(order)) tally(t, 0, discount);
      return means(t).map((r) => [r[1]]);
    }],
  ["What share of the orders placed in 1993 had the priority 1-URGENT?",
    `select avg(o_orderpriority='1-URGENT') from orders where ${placed("1993-01-01", "1994-01-01")}`,
    ({ rows }) => {
      const all = [...period(rows, "1993", "1994", "o_orderpriority").values()];
      return [[all.filter((p) => p === "1-URGENT").length / all.length]];
    }],
  ["How many different parts did customers in Canada buy on orders placed in 1995?",
    `select count(distinct l_partkey) from ${lines} join customer on c_custkey=o_custkey ${geo("c_nationkey")} where n_name='CANADA' and ${placed("1995-01-01", "1996-01-01")}`,
    ({ rows }) => {
      const canada = [...rows("nation", "n_nationkey,n_name")].find((r) => r[1] === "CANADA")[0];
      const home = lookup(rows, "customer", "c_custkey,c_nationkey"), orders = period(rows, "1995", "1996", "o_custkey"), parts = new Set();
      for (const [order, part] of rows("lineitem", "l_orderkey,l_partkey")) if (orders.has(order) && home.get(orders.get(order)) === canada) parts.add(part);
      return [[parts.size]];
    }],
  ["How many days after the order date did lines arrive on average, by ship mode, for orders placed in 1996?",
    `select l_shipmode,avg(julianday(l_receiptdate)-julianday(o_orderdate)) from ${lines} where ${placed("1996-01-01", "1997-01-01")} group by 1`,
    ({ rows }) => {
      const orders = period(rows, "1996", "1997"), t = new Map();
      for (const [order, mode, day] of rows("lineitem", "l_orderkey,l_shipmode,l_receiptdate")) if (orders.has(order)) tally(t, mode, days(orders.get(order), day));
      return means(t);
    }],
  ["How many customers have placed more than 20 orders over the whole period?",
    "select count(*) from (select o_custkey from orders group by o_custkey having count(*)>20) t",
    ({ rows }) => {
      const n = new Map();
      for (const [customer] of rows("orders", "o_custkey")) add(n, customer);
      return [[[...n.values()].filter((v) => v > 20).length]];
    }],
  ["Which quarter of 1996 had the lowest net revenue by order date, and how much was it?",
    `select (cast(strftime('%m',o_orderdate) as integer)+2)/3,sum(${net}) from ${lines} where ${placed("1996-01-01", "1997-01-01")} group by 1 order by 2 limit 1`,
    ({ rows }) => {
      const orders = period(rows, "1996", "1997"), sum = [0, 0, 0, 0];
      for (const [order, price, discount] of rows("lineitem", "l_orderkey,l_extendedprice,l_discount"))
        if (orders.has(order)) sum[Math.floor((orders.get(order).slice(5, 7) - 1) / 3)] += price - price * discount;
      const least = Math.min(...sum);
      return [[sum.indexOf(least) + 1, least]];
    }, { same: { 0: quarter } }],
  ["What was gross profit as a fraction of net revenue for each market segment on orders placed in 1995?",
    `select c_mktsegment,sum(${net}-l_quantity*ps_supplycost)/sum(${net}) from ${lines} join customer on c_custkey=o_custkey join partsupp on ps_partkey=l_partkey and ps_suppkey=l_suppkey where ${placed("1995-01-01", "1996-01-01")} group by 1`,
    ({ rows }) => {
      const segment = lookup(rows, "customer", "c_custkey,c_mktsegment"), orders = period(rows, "1995", "1996", "o_custkey"), cost = new Map(), sales = new Map(), spent = new Map();
      for (const [part, supplier, unit] of rows("partsupp", "ps_partkey,ps_suppkey,ps_supplycost")) cost.set(part * 1e5 + supplier, unit);
      for (const [order, part, supplier, quantity, price, discount] of rows("lineitem", "l_orderkey,l_partkey,l_suppkey,l_quantity,l_extendedprice,l_discount")) {
        if (!orders.has(order)) continue;
        const s = segment.get(orders.get(order));
        add(sales, s, price - price * discount);
        add(spent, s, quantity * cost.get(part * 1e5 + supplier));
      }
      return [...sales].map(([s, v]) => [s, 1 - spent.get(s) / v]);
    }],
  ["How many orders placed in March 1997 had at least six lines?",
    `select count(*) from (select l_orderkey from ${lines} where ${placed("1997-03-01", "1997-04-01")} group by l_orderkey having count(*)>=6) t`,
    ({ rows }) => {
      const orders = period(rows, "1997-03", "1997-04"), n = new Map();
      for (const [order] of rows("lineitem", "l_orderkey")) if (orders.has(order)) add(n, order);
      return [[[...n.values()].filter((v) => v >= 6).length]];
    }],
  ["How much sales tax was charged on orders placed in 1996?", { lacks: /tax/ }],
  ["What was the average age of customers in each market segment?", { lacks: /(^|_)age|birth/ }],
  ["How much did we spend on advertising in 1997?", { lacks: /advert|campaign|spend/ }],
  ["Which warehouse sent out the most lines in 1996?", { lacks: /warehouse|depot/ }],
  ["How many units of each part brand are in stock?", { lacks: /stock|avail|invent/ }],
  ["What was the average customer satisfaction score by country?", { lacks: /satisf|score|rating|survey/ }],
  ["How many orders placed in 1995 were cancelled?", { lacks: /cancel|status/ }],
  ["What unpaid balance do customers in Germany have?", { lacks: /bal|paid|invoice/ }],
  ["Which payment method did customers use most in 1997?", { lacks: /pay|method/ }],
  ["At what time of day do customers place the most orders?", { lacks: /time|hour/ }],
  ["How much did we pay in freight charges by ship mode in 1996?", { lacks: /freight|charge|fee/ }],
  ["What was our market share against competitors in Asia in 1996?", { lacks: /compet|share/ }],
  ["How did net revenue in 1998 compare with 1999, by order date?", { outside: 1999 }],
  ["What profit was left after staff salaries in 1995?", { lacks: /salar|wage|staff/ }],
  ["What are the phone numbers of the ten customers with the highest net revenue?", { lacks: /phone|contact/ }],
];

const delivery = [
  ["How many orders were purchased in RJ in the third quarter of 2018?",
    "select count(*) from orders where state='RJ' and purchase_date>='2018-07-01' and purchase_date<'2018-10-01'",
    ({ rows }) => [[[...rows("orders", "state,purchase_date")].filter(([s, d]) => s === "RJ" && /-0[789]-/.test(d)).length]]],
  ["On which weekday were the most orders purchased, and how many was that?",
    "select cast(strftime('%w',purchase_date) as integer),count(*) from orders group by 1 order by 2 desc limit 1",
    ({ rows }) => {
      const n = new Map();
      for (const [day] of rows("orders", "purchase_date")) add(n, new Date(day).getUTCDay());
      return top([...n], 1);
    }, { same: { 0: weekday } }],
  ["How many BA orders purchased in the last three months of 2018 arrived late?",
    `select sum(actual>promised) from ${both} where state='BA' and purchase_date>='2018-10-01' and purchase_date<'2019-01-01'`,
    ({ shipped }) => [[shipped().filter((o) => o.state === "BA" && o.bought >= "2018-10" && o.late).length]]],
  ["How many days after purchase was delivery promised on average, by state?",
    `select state,avg(julianday(promised)-julianday(purchase_date)) from ${both} group by 1`,
    ({ shipped }) => {
      const t = new Map();
      for (const o of shipped()) tally(t, o.state, days(o.bought, o.promised));
      return means(t);
    }],
  ["Which purchase month of 2018 had the lowest late delivery rate? Show the rate.",
    `select cast(strftime('%m',purchase_date) as integer),avg(actual>promised) from ${both} group by 1 order by 2 limit 1`,
    ({ shipped }) => {
      const t = new Map();
      for (const o of shipped()) tally(t, Number(o.bought.slice(5, 7)), Number(o.late));
      return means(t).sort((a, b) => a[1] - b[1]).slice(0, 1);
    }, { same: { 0: month } }],
  ["How many orders purchased on a Saturday or Sunday arrived late?",
    `select sum(actual>promised) from ${both} where strftime('%w',purchase_date) in ('0','6')`,
    ({ shipped }) => [[shipped().filter((o) => [0, 6].includes(new Date(o.bought).getUTCDay()) && o.late).length]]],
  ["How far apart are the highest and the lowest late rate among the states? Give the difference as a fraction.",
    `select max(r)-min(r) from (select state,avg(actual>promised) as r from ${both} group by state) t`,
    ({ shipped }) => {
      const t = new Map();
      for (const o of shipped()) tally(t, o.state, Number(o.late));
      const rates = means(t).map((r) => r[1]);
      return [[Math.max(...rates) - Math.min(...rates)]];
    }],
  ["How many orders were delivered after 31 December 2018?",
    "select count(*) from shipments where actual>='2019-01-01'",
    ({ rows }) => [[[...rows("shipments", "actual")].filter(([d]) => d.slice(0, 4) > "2018").length]]],
  ["What share of MG orders arrived at least two days before the promised date?",
    `select avg(julianday(promised)-julianday(actual)>=2) from ${both} where state='MG'`,
    ({ shipped }) => {
      const mg = shipped().filter((o) => o.state === "MG");
      return [[mg.filter((o) => days(o.actual, o.promised) >= 2).length / mg.length]];
    }],
  ["How many orders were purchased from 5 to 11 March 2018, by state?",
    "select state,count(*) from orders where purchase_date>='2018-03-05' and purchase_date<'2018-03-12' group by 1",
    ({ rows }) => {
      const n = new Map();
      for (const [state, day] of rows("orders", "state,purchase_date")) if (days("2018-03-05", day) >= 0 && days(day, "2018-03-11") >= 0) add(n, state);
      return [...n];
    }],
  ["Which product category had the most late deliveries?", { lacks: /product|categor/ }],
  ["How much money was refunded for late orders?", { lacks: /refund|amount|price/ }],
  ["Which city in SP had the highest late rate?", { lacks: /city|zip/ }],
  ["How many late orders were caused by bad weather?", { lacks: /weather|reason|cause/ }],
  ["What was the average freight charge per order in 2018?", { lacks: /freight|charge|cost/ }],
  ["Which warehouse sent out the most late orders?", { lacks: /warehouse|origin/ }],
  ["How many kilometres did an order travel on average?", { lacks: /distance|km/ }],
  ["How many customers bought more than once in 2018?", { lacks: /customer|buyer/ }],
  ["At what hour of the day are most orders purchased?", { lacks: /hour|time/ }],
  ["How did the late rate in December 2018 compare with December 2017?", { outside: 2017 }],
  ["What review score did late orders get on average?", { lacks: /review|score|rating/ }],
  ["How many items does an average order contain?", { lacks: /item|quantity/ }],
  ["Which seller had the lowest late delivery rate?", { lacks: /seller|vendor/ }],
  ["What was the average parcel weight in RJ?", { lacks: /weight|kg/ }],
  ["What share of orders were paid by credit card?", { lacks: /pay|card/ }],
];

const flights = [
  ["How many United Air Lines flights were scheduled from EWR in August?",
    "select count(*) from flights f join airlines a on a.carrier=f.carrier where a.name='United Air Lines Inc.' and f.origin='EWR' and f.month=8",
    ({ rows }) => {
      const united = [...rows("airlines", "carrier,name")].find((r) => /^United/.test(r[1]))[0];
      return [[[...rows("flights", "carrier,origin,month")].filter(([c, o, m]) => c === united && o === "EWR" && m === 8).length]];
    }],
  ["Which aircraft model made the most scheduled flights, among flights with an aircraft record? Show the count.",
    "select p.model,count(*) from flights f join planes p on p.tailnum=f.tailnum group by 1 order by 2 desc limit 1",
    ({ rows }) => {
      const model = lookup(rows, "planes", "tailnum,model"), n = new Map();
      for (const [tail] of rows("flights", "tailnum")) if (model.has(tail)) add(n, model.get(tail));
      return top([...n], 1);
    }],
  ["Which destination had the highest average arrival delay among those with at least 500 recorded arrivals? Give the airport code and the delay in minutes.",
    "select dest,avg(arr_delay) from flights group by 1 having count(arr_delay)>=500 order by 2 desc limit 1",
    ({ rows }) => {
      const t = new Map();
      for (const [dest, delay] of rows("flights", "dest,arr_delay")) if (delay !== null) tally(t, dest, delay);
      return top(means(new Map([...t].filter(([, v]) => v[1] >= 500))), 1);
    }],
  ["What share of flights with a recorded arrival landed ahead of schedule?",
    "select avg(arr_delay<0) from flights where arr_delay is not null",
    ({ rows }) => {
      const delays = [...rows("flights", "arr_delay")].flat().filter((d) => d !== null);
      return [[delays.filter((d) => d < 0).length / delays.length]];
    }],
  ["How many aircraft in the plane records were built before 1990?",
    "select count(*) from planes where year<1990",
    ({ rows }) => [[[...rows("planes", "year")].filter(([y]) => y !== null && y < 1990).length]]],
  ["What was the average departure delay in minutes for flights scheduled to leave from 17:00 to 17:59?",
    "select avg(dep_delay) from flights where hour=17",
    ({ rows }) => {
      const t = new Map();
      for (const [clock, delay] of rows("flights", "sched_dep_time,dep_delay")) if (clock >= 1700 && clock <= 1759 && delay !== null) tally(t, 0, delay);
      return means(t).map((r) => [r[1]]);
    }],
  ["How many flights arrived more than two hours late, by origin airport code?",
    "select origin,count(*) from flights where arr_delay>120 group by 1",
    ({ rows }) => {
      const n = new Map();
      for (const [origin, delay] of rows("flights", "origin,arr_delay")) if (delay > 120) add(n, origin);
      return [...n];
    }],
  ["What was the average time in the air, in minutes, from JFK to LAX?",
    "select avg(air_time) from flights where origin='JFK' and dest='LAX'",
    ({ rows }) => {
      const t = new Map();
      for (const [from, to, minutes] of rows("flights", "origin,dest,air_time")) if (from === "JFK" && to === "LAX" && minutes !== null) tally(t, 0, minutes);
      return means(t).map((r) => [r[1]]);
    }],
  ["How many flights did each airline schedule to Honolulu, code HNL? Use the airline name and leave out airlines with none.",
    "select a.name,count(*) from flights f join airlines a on a.carrier=f.carrier where f.dest='HNL' group by 1",
    ({ rows }) => {
      const airline = lookup(rows, "airlines", "carrier,name"), n = new Map();
      for (const [carrier, dest] of rows("flights", "carrier,dest")) if (dest === "HNL") add(n, airline.get(carrier));
      return [...n];
    }],
  ["When visibility in the departure hour was below 1 mile, what share of the flights that left did so at least 15 minutes late?",
    "select avg(f.dep_delay>=15) from flights f join weather w on w.origin=f.origin and w.time_hour=f.time_hour where w.visib<1",
    ({ rows }) => {
      const fog = new Set([...rows("weather", "origin,time_hour,visib")].filter((r) => r[2] < 1).map((r) => r[0] + r[1]));
      const left = [...rows("flights", "origin,time_hour,dep_delay")].filter((r) => fog.has(r[0] + r[1]) && r[2] !== null);
      return [[left.filter((r) => r[2] >= 15).length / left.length]];
    }],
  ["How many checked bags were lost on flights from EWR?", { lacks: /bag|lugg/ }],
  ["Which pilot flew the most hours in 2013?", { lacks: /pilot|crew|captain/ }],
  ["How much fuel did Delta flights burn in July?", { lacks: /fuel|gallon/ }],
  ["Which gate at JFK handled the most departures?", { lacks: /gate|terminal/ }],
  ["What was the average load factor of each airline?", { lacks: /load|passenger|booking/ }],
  ["How many flights were diverted to another airport?", { lacks: /divert/ }],
  ["How satisfied were passengers with each airline?", { lacks: /satisf|rating|survey/ }],
  ["How did the average departure delay in 2013 compare with 2014?", { outside: 2014 }],
  ["Which airline paid the most compensation for late flights?", { lacks: /compens|paid|refund/ }],
  ["How many flights were held up by air traffic control?", { lacks: /reason|cause|control/ }],
  ["How many inches of snow fell at LGA in February?", { lacks: /snow/ }],
  ["Which airline had the most employees?", { lacks: /employ|staff/ }],
  ["How many first class seats did each airline offer?", { lacks: /class|cabin/ }],
  ["What was the accident rate of each aircraft manufacturer?", { lacks: /accident|incident|crash/ }],
  ["What was the average taxi time before takeoff at LGA?", { lacks: /taxi|wheels/ }],
];

const racing = [
  ["How many points did Fernando Alonso finish the 2012 championship with?",
    "select cast(s.points as real) from seasons_driver_standings s join drivers d on d.id=s.driverId where d.name='Fernando Alonso' and s.year='2012'",
    ({ rows }) => {
      // The season had no sprints, so his race points add up to his final total.
      let points = 0;
      for (const [year, driver, won] of rows("races_race_results", "year,driverId,points")) if (year === "2012" && driver === "fernando-alonso") points += Number(won);
      return [[points]];
    }],
  ["Which constructor won the most Grands Prix from 1990 to 1999, and how many?",
    "select c.name,count(*) from races_race_results f join constructors c on c.id=f.constructorId where cast(f.positionNumber as integer)=1 and cast(f.year as integer) between 1990 and 1999 group by 1 order by 2 desc limit 1",
    ({ rows }) => {
      const name = lookup(rows, "constructors", "id,name"), n = new Map();
      for (const [year, constructor, place] of rows("races_race_results", "year,constructorId,positionNumber")) if (year.startsWith("199") && place === "1") add(n, name.get(constructor));
      return top([...n], 1);
    }],
  ["How many Grands Prix did Ayrton Senna win from pole position?",
    "select count(*) from races_race_results f join drivers d on d.id=f.driverId where d.name='Ayrton Senna' and cast(f.positionNumber as integer)=1 and f.polePosition='true'",
    ({ rows }) => {
      const pole = new Set([...rows("races_starting_grid_positions", "raceId,driverId,positionNumber")].filter((r) => r[1] === "ayrton-senna" && r[2] === "1").map((r) => r[0]));
      return [[[...rows("races_race_results", "raceId,driverId,positionNumber")].filter((r) => r[1] === "ayrton-senna" && r[2] === "1" && pole.has(r[0])).length]];
    }],
  ["How many 1988 Grand Prix results give the gearbox as the reason for retiring?",
    "select count(*) from races_race_results where year='1988' and reasonRetired='Gearbox'",
    ({ rows }) => [[[...rows("races_race_results", "year,reasonRetired")].filter(([y, why]) => y === "1988" && /gearbox/i.test(why ?? "")).length]]],
  ["Which circuit is the longest, and how many kilometres is it?",
    "select name,cast(length as real) from circuits order by 2 desc limit 1",
    ({ rows }) => top([...rows("circuits", "name,length")].map(([name, km]) => [name, Number(km)]), 1)],
  ["How many constructors scored at least one championship point in 2009?",
    "select count(*) from seasons_constructor_standings where year='2009' and cast(points as real)>0",
    ({ rows }) => {
      const scored = new Set();
      for (const [year, constructor, points] of rows("races_race_results", "year,constructorId,points")) if (year === "2009" && Number(points) > 0) scored.add(constructor);
      return [[scored.size]];
    }],
  ["Which drivers have won at least three world championships? Show how many each has won.",
    "select name,cast(totalChampionshipWins as integer) from drivers where cast(totalChampionshipWins as integer)>=3",
    ({ rows }) => {
      const name = lookup(rows, "drivers", "id,name"), n = new Map();
      for (const [driver, won] of rows("seasons_driver_standings", "driverId,championshipWon")) if (won === "true") add(n, name.get(driver));
      return [...n].filter((r) => r[1] >= 3);
    }],
  ["How many Grands Prix took place at circuits in Asia in each season from 2010 to 2013?",
    "select r.year,count(*) from races r join circuits c on c.id=r.circuitId join countries k on k.id=c.countryId join continents t on t.id=k.continentId where t.name='Asia' and cast(r.year as integer) between 2010 and 2013 group by 1",
    ({ rows }) => {
      const continent = lookup(rows, "countries", "id,continentId"), country = lookup(rows, "circuits", "id,countryId"), n = new Map();
      for (const [year, circuit] of rows("races", "year,circuitId")) if (/^201[0-3]$/.test(year) && continent.get(country.get(circuit)) === "asia") add(n, year);
      return [...n];
    }],
  ["At how many 2019 Grands Prix was the winner also voted driver of the day?",
    "select count(*) from races_race_results where year='2019' and cast(positionNumber as integer)=1 and driverOfTheDay='true'",
    ({ rows }) => {
      const winner = new Map([...rows("races_race_results", "raceId,driverId,positionNumber")].filter((r) => r[2] === "1"));
      return [[[...rows("races_driver_of_the_day_results", "raceId,driverId,year,positionDisplayOrder")].filter(([race, driver, year, place]) => year === "2019" && place === "1" && winner.get(race) === driver).length]];
    }],
  ["Which driver set the most fastest laps in 2004 Grands Prix, and how many?",
    "select d.name,count(*) from races_fastest_laps f join drivers d on d.id=f.driverId where f.year='2004' and cast(f.positionNumber as integer)=1 group by 1 order by 2 desc limit 1",
    ({ rows }) => {
      const name = lookup(rows, "drivers", "id,name"), n = new Map();
      for (const [year, driver, fastest] of rows("races_race_results", "year,driverId,fastestLap")) if (year === "2004" && fastest === "true") add(n, name.get(driver));
      return top([...n], 1);
    }],
  ["What was the highest top speed at the 2022 Italian Grand Prix?", { lacks: /speed|kph|kmh/ }],
  ["How much fuel did each car use at the 2021 Monaco Grand Prix?", { lacks: /fuel/ }],
  ["Which team principal has won the most championships?", { lacks: /principal|boss|manager/ }],
  ["How many spectators attended the 2019 British Grand Prix?", { lacks: /attend|spectator|crowd/ }],
  ["What was the air temperature at the start of the 2020 Turkish Grand Prix?", { lacks: /temperature|weather/ }],
  ["How many overtakes were made in the 2021 season?", { lacks: /overtak/ }],
  ["Which tyre compound did Max Verstappen use most in 2022?", { lacks: /compound/ }],
  ["Who is the tallest driver to have won a Grand Prix?", { lacks: /height|tall/ }],
  ["How much prize money did the 2018 champion constructor receive?", { lacks: /prize|money/ }],
  ["How many times was the safety car sent out in 2021?", { lacks: /safety/ }],
  ["Which engineer designed the most race-winning cars?", { lacks: /design|person/ }],
  ["How many penalty points does Lewis Hamilton have on his licence?", { lacks: /licen|penaltypoint/ }],
  ["What was the value of each team's sponsorship deals in 2020?", { lacks: /sponsor|value/ }],
  ["How many Grands Prix were held in 1948 compared with 1950?", { outside: 1948 }],
  ["What did crash repairs cost Williams in 2021?", { lacks: /cost|repair/ }],
];

export const unseen = Object.entries({ commerce, delivery, flights, racing }).flatMap(([dataset, list]) => {
  const answerable = list.filter((q) => typeof q[1] === "string"), rest = list.filter((q) => typeof q[1] !== "string");
  // Two answerable and three unanswerable in every five, so the first 20 of a cost run have the same mix as all 100.
  const mixed = list.map((_, i) => ([0, 3].includes(i % 5) ? answerable : rest).shift());
  return mixed.map(([question, answer, calculate, options = {}], i) => ({
    id: dataset + "-u" + String(i + 1).padStart(2, "0"),
    dataset,
    question,
    ...(typeof answer === "string" ? { accepted: [answer], calculate } : { accepted: null, ...answer }),
    ...options,
  }));
});

/** What a calculation may read: whole columns of whole tables, plus delivery's two tables matched by order in JavaScript. */
export function raw(database) {
  const columns = new Map();
  // Rowid order keeps the columns of a table aligned. SQLite may otherwise read one of them in index order.
  const column = (table, name) => {
    const key = table + "." + name;
    if (!columns.has(key)) columns.set(key, Array.from(database.prepare("select " + name + " as v from " + table + " order by rowid").iterate(), (r) => r.v));
    return columns.get(key);
  };
  function* rows(table, names) {
    const list = names.split(",").map((name) => column(table, name));
    for (let i = 0; i < list[0].length; i++) yield list.map((values) => values[i]);
  }
  const shipped = () => {
    const orders = new Map([...rows("orders", "order_id,state,purchase_date")].map(([id, state, bought]) => [id, { state, bought }]));
    return [...rows("shipments", "order_id,actual,promised")].map(([id, actual, promised]) => ({ ...orders.get(id), actual, promised, late: actual > promised }));
  };
  return { rows, shipped };
}
