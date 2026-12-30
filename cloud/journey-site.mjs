/*
 * The built Worker on this computer, for cloud/test-boards.mjs and cloud/journey.mjs: a store in memory, the real replicas
 * and a small Commerce database. A stand-in answers for the AI with the SQL below, and `asked` counts what reached it.
 */
import fs from "node:fs";
import http from "node:http";
import {DatabaseSync} from "node:sqlite";

export const owner={"oai-authenticated-user-id":"1","oai-authenticated-user-email":"owner@example.test"};
const one=(title,sql,fields,measures,chart="horizontal",parameters=[])=>({title,sql,parameters,fields,measures,chart});
const late="avg(flights.arr_delay >= 15) as delay_rate";
/** What the stand-in answers. The questions and SQL are of the kind the real AI returns for these tables. */
export const replies={
  "What was the delay rate for each airline at JFK in July?":[one("Delay rate by airline",
    `select airlines.name as airline, ${late} from flights join airlines on airlines.carrier=flights.carrier where flights.origin=? and flights.month=? group by airlines.name order by delay_rate desc`,["airline"],["delay_rate"],"horizontal",["JFK",7])],
  "How did the delay rate of each airport compare by month?":[one("Delay rate by month and airport",
    `select flights.month as month, flights.origin as origin, ${late} from flights group by flights.month, flights.origin order by flights.month`,["month","origin"],["delay_rate"],"comparison")],
  "What were the delay rate and the number of flights of each airport?":[
    one("Delay rate by airport",`select flights.origin as origin, ${late} from flights group by flights.origin order by delay_rate desc`,["origin"],["delay_rate"]),
    one("Flights by airport","select flights.origin as origin, count(*) as flights from flights group by flights.origin order by flights desc",["origin"],["flights"])],
  // The query leaves the airport out, which the checks find.
  "How many flights left JFK each month?":[one("Flights by month","select flights.month as month, count(*) as flights from flights group by flights.month order by flights.month",["month"],["flights"],"line")],
  "How many races did each driver win in 2024?":[one("Wins by driver",
    "select drivers.name as driver, sum(cast(races_race_results.positionNumber as integer) = 1) as wins from races_race_results join drivers on drivers.id=races_race_results.driverId where races_race_results.year=? group by drivers.id, drivers.name having wins > 0 order by wins desc",["driver"],["wins"],"horizontal",[2024])],
  "What was the revenue of each region in 1997?":[one("Revenue by region",
    `select region.r_name as region, sum(lineitem.l_extendedprice * (1 - lineitem.l_discount)) as revenue from lineitem join orders on orders.o_orderkey=lineitem.l_orderkey join customer on customer.c_custkey=orders.o_custkey
     join nation on nation.n_nationkey=customer.c_nationkey join region on region.r_regionkey=nation.n_regionkey where orders.o_orderdate >= ? and orders.o_orderdate < ? group by region.r_name order by revenue desc`,["region"],["revenue"],"horizontal",["1997-01-01","1998-01-01"])],
};
export const asked=[];
/** The earlier answer that came with each of those questions. */
export const followed=[];
/** What happens before the next calls to the AI are answered, in order: a wait, and an error status if there is one. */
export const turns=[];
/** The two providers' addresses in place of the providers. Each reply has what the site asks of the free model. */
export async function standIn(url,body){
  if(url==="https://openrouter.ai/api/v1/key")return Response.json({data:{}});
  if(!["https://tok.my/v1/chat/completions","https://openrouter.ai/api/v1/chat/completions"].includes(url))throw Error("Unexpected address "+url);
  const {question,previous}=JSON.parse(JSON.parse(body).messages[1].content);
  asked.push(question);
  followed.push(previous);
  const turn=turns.shift();
  if(turn)await new Promise(done=>setTimeout(done,turn.wait));
  if(turn?.status)return Response.json({error:{code:turn.status,message:"Stand-in"}},{status:turn.status});
  const queries=replies[question];
  return Response.json({model:"particle-ai/particle-1:free",usage:{prompt_tokens:900,completion_tokens:120,cost:0},choices:[{message:{content:JSON.stringify(queries?{action:"query",assumptions:"All scheduled records.",queries}:{action:"clarify",message:"Name a measure."})}}]});
}
/** An object store with the conditional writes of the real one. */
export function store(){
  const items=new Map();
  return {
    items,
    async get(k){
      const x=items.get(k);
      return x?{etag:x.etag,body:x.body,json:async()=>JSON.parse(x.body)}:null;
    },
    async put(k,body,{onlyIf:c}={}){
      const old=items.get(k);
      if(c&&(c.etagMatches?c.etagMatches!==old?.etag:old))return null;
      const item={body,etag:crypto.randomUUID()};
      items.set(k,item);
      return item;
    },
    async delete(k){items.delete(k)},
  };
}
export async function replicas(bucket){
  for(const [db,{sha}] of Object.entries(JSON.parse(fs.readFileSync("hosted/_replicas.json","utf8"))))
    await bucket.put("warehouse/"+sha,fs.readFileSync(".querytide/replicas/"+db+".gz"));
}
const rows=(n,row)=>"INSERT INTO "+row(0)[0]+" VALUES "+Array.from({length:n},(_,i)=>"("+row(i).slice(1).map(v=>typeof v==="string"?"'"+v+"'":v).join(",")+")").join(",");
/** Twenty orders of the Commerce tables, enough for a join, a sum and a period. */
export function commerce(){
  const db=new DatabaseSync(":memory:"), regions=["AFRICA","AMERICA","ASIA","EUROPE","MIDDLE EAST"];
  db.exec(`CREATE TABLE region(r_regionkey INTEGER PRIMARY KEY,r_name TEXT);CREATE TABLE nation(n_nationkey INTEGER PRIMARY KEY,n_name TEXT,n_regionkey INTEGER);
    CREATE TABLE customer(c_custkey INTEGER PRIMARY KEY,c_name TEXT,c_nationkey INTEGER);CREATE TABLE orders(o_orderkey INTEGER PRIMARY KEY,o_custkey INTEGER,o_orderdate TEXT);
    CREATE TABLE lineitem(l_orderkey INTEGER,l_linenumber INTEGER,l_extendedprice REAL,l_discount REAL,PRIMARY KEY(l_orderkey,l_linenumber));`);
  db.exec(rows(5,i=>["region",i,regions[i]]));
  db.exec(rows(5,i=>["nation",i,["KENYA","BRAZIL","JAPAN","FRANCE","EGYPT"][i],i]));
  db.exec(rows(5,i=>["customer",i+1,"Customer#"+(i+1),i]));
  db.exec(rows(20,i=>["orders",i+1,i%5+1,(i<15?"1997-":"1996-")+String(i%12+1).padStart(2,"0")+"-10"]));
  db.exec(rows(20,i=>["lineitem",i+1,1,1000*(i+1),0.1]));
  return {db,prepare:sql=>({bind:(...args)=>({all:async()=>({results:db.prepare(sql).all(...args)})})})};
}
/** Serve the built Worker, on the store of an earlier run if one is given. Whoever sends the owner's headers is the owner, as behind the real gateway. */
export async function serve(bucket){
  const {default:worker}=await import("../dist/server/index.js");
  const env={ADMIN_EMAIL:owner["oai-authenticated-user-email"],IP_SALT:"journey",TOK_API_KEY:"stand-in-key",OPENROUTER_API_KEY:"stand-in-key",BUCKET:bucket||store(),DB:commerce()};
  if(!bucket)await replicas(env.BUCKET);
  globalThis.fetch=(url,o)=>standIn(String(url),o.body);
  const server=http.createServer(async(r,out)=>{
    const chunks=[];
    for await(const c of r)chunks.push(c);
    const answer=await worker.fetch(new Request("http://"+r.headers.host+r.url,{method:r.method,headers:{...r.headers,"cf-connecting-ip":"192.0.2.7"},...(chunks.length&&{body:Buffer.concat(chunks)})}),env);
    out.writeHead(answer.status,Object.fromEntries(answer.headers));
    // Sent on as it comes, as the real gateway does.
    if(answer.body)for await(const part of answer.body)out.write(part);
    out.end();
  });
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  return {env,url:"http://127.0.0.1:"+server.address().port,close:()=>new Promise(r=>{server.close(r);server.closeAllConnections()})};
}
