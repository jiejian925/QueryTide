// Prove that the daily totals give the same answers as the order lines.
// Without the Commerce database, only check which queries may use the totals.
import assert from "node:assert/strict";
import {copyFileSync,existsSync,readFileSync,renameSync,rmSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {Worker,isMainThread,parentPort,workerData} from "node:worker_threads";
import {route} from "../web/rollup.mjs";
import {inspect} from "../web/guard.mjs";
const model=JSON.parse(readFileSync("hosted/_models.json")).models.commerce;
const o="lineitem join orders on l_orderkey=o_orderkey",g=o+" join customer on c_custkey=o_custkey join nation on n_nationkey=c_nationkey join region on r_regionkey=n_regionkey";
const cost=" join partsupp on ps_partkey=l_partkey and ps_suppkey=l_suppkey";
const rev="sum(l_extendedprice*(1-l_discount))",profit="sum(l_extendedprice*(1-l_discount)-l_quantity*ps_supplycost)";
const y=n=>` where o_orderdate>='${n}-01-01' and o_orderdate<'${n+1}-01-01' `;
const received=n=>` where l_receiptdate>='${n}-01-01' and l_receiptdate<'${n+1}-01-01' `;
const fast=[
[`select r_name as region,round(${profit},2) as gross_profit,count(distinct o_orderkey) as orders from ${g+cost+y(1997)} group by r_name order by gross_profit desc`],
[`select strftime('%Y-%m',o_orderdate) as month,round(${rev},2) as revenue from ${o} where o_orderdate>=? and o_orderdate<? group by month order by month`,["1994-01-01","1995-01-01"]],
[`select strftime('%Y',o_orderdate) as year,${rev}/count(distinct l_orderkey) as average_order_value from ${o} group by 1 order by 1`],
[`select l_shipmode as ship_mode,avg(l_receiptdate>l_commitdate) as late_rate,count(*) as deliveries from lineitem ${received(1997)} group by l_shipmode order by late_rate desc,ship_mode`],
[`select t2.l_shipmode as mode,100*sum(t2.l_receiptdate>t2.l_commitdate)/count(*) as late_percent from lineitem t2 ${received(1997).replaceAll("l_r","t2.l_r")} group by t2.l_shipmode order by mode`],
[`SELECT N.N_NAME,COUNT(*) AS B FROM LINEITEM L JOIN ORDERS O ON L.L_ORDERKEY=O.O_ORDERKEY JOIN CUSTOMER C ON C.C_CUSTKEY=O.O_CUSTKEY JOIN NATION N ON N.N_NATIONKEY=C.C_NATIONKEY WHERE L.L_RECEIPTDATE>=? GROUP BY N.N_NAME ORDER BY B DESC LIMIT 3`,["1998-01-01"]],
[`select n.n_name as country,sum(case when l.l_receiptdate>l.l_commitdate then 1.0 else 0.0 end)/count(*) as late_rate,sum(case when l.l_receiptdate>l.l_commitdate then 1 else 0 end)/count(*) as whole from lineitem l,orders o,customer c,nation n where l.l_orderkey=o.o_orderkey and o.o_custkey=c.c_custkey and c.c_nationkey=n.n_nationkey and l.l_receiptdate between ? and ? group by n.n_name order by country`,["1996-01-01","1996-12-31"]],
[`select n_name as country,count(l_linenumber) as deliveries from ${g+received(1996)} and r_name in (?,?) group by n_name having count(*)>? order by deliveries desc limit 5`,["ASIA","EUROPE",100]],
[`with x as (select strftime('%Y',o_orderdate) as yr,r_name as reg,${rev} as amount from ${g} group by yr,reg) select yr,reg,amount,amount/sum(amount) over (partition by yr) as share_rate,lag(amount) over (partition by reg order by yr) as prior from x order by yr,reg`],
[`select r_name as region,${rev} as revenue,rank() over (order by ${rev} desc) as position from ${g+y(1995)} group by r_name order by position`],
[`select sum(l_quantity*ps_supplycost) as supply_cost,sum(l_quantity) as units from lineitem${cost+received(1995)}`],
[`select count(*) as deliveries,${rev} as revenue from ${o} where o_orderdate>'2005-01-01'`],
[`select round(100.0*sum(case when l_receiptdate>l_commitdate then 1 else 0 end)/count(*),2) as late_rate from lineitem ${received(1994)}`],
];
// Close to the totals, but the answer would change or a needed column is not stored.
const slow=[
`select n_name as a,sum(l_quantity) as l_quantity from ${g} group by n_name order by -l_quantity`,
`select n_name as rollup_orders,count(*) as b from ${g} group by rollup_orders`,
`select n_name as a,sum(l_quantity) as rollup_lines from ${g} group by a having rollup_lines>30000`,
`select n.n_name as a,count(*) as b from ${g.replace("join nation","join nation n")} group by n.n_name union all select 'ALL' as a,count(*) as b from lineitem order by n.n_name`,
`select c_mktsegment,${rev} as revenue from ${g} group by 1`,
`select sum(round(l_extendedprice*(1-l_discount),2)) as revenue from lineitem`,
`select sum(l_extendedprice) as list_price from lineitem`,
`select count(*) as orders from orders`,
`select strftime('%Y',l_receiptdate) as year,count(distinct l_orderkey) as orders from lineitem group by 1`,
`select o_orderdate,l_shipmode,count(*) as n from ${o} group by 1,2`,
`select o_orderdate,l_receiptdate,count(*) as n from ${o} group by 1,2`,
`select max(l_quantity) as n from lineitem`,
`select ${rev} filter (where l_shipmode='AIR') as revenue from lineitem`,
`select ${rev} as revenue from lineitem left join orders on l_orderkey=o_orderkey where o_orderdate>'1997'`,
`select ${rev} as revenue from lineitem join partsupp on ps_partkey=l_partkey`,
`select ${rev} as revenue from lineitem join orders on l_orderkey=o_custkey`,
`select ${rev} as revenue from lineitem,orders where o_orderdate>'1997'`,
`select n_name,${rev} as revenue from ${o} join customer on c_custkey=o_custkey join supplier on s_suppkey=l_suppkey join nation on n_nationkey=s_nationkey group by 1`,
`select ${rev} as revenue from ${o} where o_custkey in (select c_custkey from customer)`,
`select ${rev} as n_name,o_orderdate from ${o} group by 2`,
`select distinct o_orderdate,count(*) as n from ${o} group by 1`,
`select l_receiptdate>l_commitdate as late,count(*) as n from lineitem group by 1`,
`select l_orderkey,${rev} as revenue from lineitem group by 1 limit 3`,
`select group_concat(n_name) as names,count(*) as n from ${g}`,
`select sum(l_quantity)*l_discount as n from lineitem`,
];
if(!isMainThread){
  const db=new DatabaseSync(workerData.file,{readOnly:true});
  parentPort.on("message",i=>{
    const [sql,args=[]]=fast[i],run=q=>{const at=performance.now();const rows=db.prepare(q).all(...args);return [rows,performance.now()-at]};
    parentPort.postMessage([i,...run(sql),...run(route(model,sql))]);
  });
}else{
  for(const [sql] of fast){
    inspect(model,sql);
    const out=route(model,sql);
    assert.match(out||"",/rollup_/,"Should use the totals: "+sql);
    assert.doesNotMatch(out,/\blineitem\b/);
  }
  for(const sql of slow)assert.equal(route(model,sql),null,"Must use the order lines: "+sql);
  console.log(fast.length+" queries use the daily totals, "+slow.length+" near misses do not");
  const source=".querytide/commerce/commerce.sqlite",file=".querytide/commerce/rollups.sqlite";
  if(existsSync(source)&&!process.argv.includes("rules")){
    rmSync(file+".new",{force:true});
    copyFileSync(source,file+".new");
    const db=new DatabaseSync(file+".new");
    db.exec(readFileSync("cloud/migrations/0002_rollups.sql","utf8"));
    assert.equal(db.prepare("select ready from qt_rollup").get()?.ready,1,"The totals must match the order lines");
    db.close();
    renameSync(file+".new",file);
    const jobs=[...fast.keys()],times=[];
    // Two at a time, so that the timings are not distorted by a busy machine.
    await Promise.all([0,1].map(()=>new Promise((done,bad)=>{
      const w=new Worker(new URL(import.meta.url),{workerData:{file}});
      const next=()=>jobs.length?w.postMessage(jobs.shift()):w.terminate().then(done);
      w.on("error",bad).on("message",([i,raw,slowMs,quick,fastMs])=>{
        try{
          assert.equal(quick.length,raw.length,fast[i][0]);
          raw.forEach((row,n)=>{
            assert.deepEqual(Object.keys(quick[n]),Object.keys(row));
            for(const [k,v] of Object.entries(row)){
              const got=quick[n][k];
              if(typeof v==="number"&&!Number.isInteger(v))assert.ok(Math.abs(got-v)<=Math.max(1e-9,Math.abs(v)*1e-12),k+" "+got+" "+v);
              else assert.ok(got===v||(typeof v==="number"&&Math.abs(got-v)<1e-6),k+" "+got+" "+v);
            }
          });
          times.push([slowMs,fastMs]);
          console.log((i+1)+". "+Math.round(slowMs)+" ms to "+fastMs.toFixed(1)+" ms, "+raw.length+" rows equal");
          next();
        }catch(e){bad(e)}
      });
      next();
    })));
    const median=a=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)];
    console.log("Median "+Math.round(median(times.map(t=>t[0])))+" ms to "+median(times.map(t=>t[1])).toFixed(1)+" ms, median gain "+Math.round(median(times.map(t=>t[0]/t[1])))+" times");
  }
}
