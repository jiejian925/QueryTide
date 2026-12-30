import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import worker from "../dist/server/index.js";
import {statement} from "../web/analysis.mjs";
import {sameRow} from "../web/reviewed.mjs";
const models=JSON.parse(readFileSync("hosted/_models.json")).models;
for (const sql of ["UPDATE orders SET x=1","SELECT * FROM other","SELECT * FROM sqlite_master","SELECT 1 FROM orders; DELETE FROM orders","WITH RECURSIVE r AS (SELECT * FROM orders) SELECT * FROM r"])
  assert.throws(()=>statement(models.commerce,{sql,fields:["x"],measures:[]}));
let calls=0;
const origin="https://test.invalid";
const env={ADMIN_EMAIL:"admin@example.test",TOK_API_KEY:"mock",BUCKET:{get:async()=>null}};
const ask=(dataset,question)=>worker.fetch(new Request(origin+"/plan",{method:"POST",headers:{Origin:origin,"X-QueryTide":"studio","oai-authenticated-user-id":"owner","oai-authenticated-user-email":env.ADMIN_EMAIL},body:JSON.stringify({dataset,question,model:"deepseek"})}),env);
assert.equal((await (await ask("commerce","Which customer led in 2025?")).json()).decision.action,"clarify");
for(const dataset of Object.keys(models)){
  const db=new DatabaseSync(dataset==="commerce"?".querytide/commerce/commerce.sqlite":".querytide/replicas/"+dataset+".sqlite",{readOnly:true});
  env.DB={prepare(sql){return {bind:(...args)=>({all:()=>({results:db.prepare(sql).all(...args)})})}}};
  const tests=JSON.parse(readFileSync("models/"+dataset+"/checks.json")), test=tests[0];
  // A reviewed answer still returns on the real data what the owner accepted.
  for(const x of tests.filter(t=>t.review&&t.full)){
    const rows=db.prepare(x.reference).all().map(Object.values);
    assert(rows.length===x.full.length&&rows.every((r,i)=>sameRow(r,x.full[i])),dataset+" no longer returns the reviewed answer to "+x.question);
  }
  globalThis.fetch=async(url,opts)=>{
    calls++;
    const prompt=JSON.parse(opts.body).messages[0].content;
    assert(prompt.includes("schema.yml") && prompt.includes("skills.md"));
    assert(!prompt.includes(test.reference));
    const plan={sql:test.reference,fields:["label"],measures:["value"],parameters:[]};
    return Response.json({choices:[{message:{content:JSON.stringify({action:"query",queries:[plan]})}}]});
  };
  const res=await (await ask(dataset,test.question)).json();
  assert.equal(res.decision.action,"query");
  const s=statement(models[dataset],res.decision.queries[0]);
  const rows=dataset==="commerce"?res.results[0].rows:db.prepare(s.sql).all();
  assert.deepEqual(rows.map(Object.values),test.full);
  console.log(dataset,"reference passed",rows.length);
  db.close();
}
assert.equal(calls,4);
// A double-counting answer goes back to the AI once with the reason. A second bad answer never runs.
const trap={sql:"select sum(l_extendedprice*(1-l_discount)-l_quantity*ps_supplycost) as gross_profit from lineitem join partsupp on ps_partkey=l_partkey",fields:[],measures:["gross_profit"],parameters:[]};
const fixed={...trap,sql:trap.sql+" and ps_suppkey=l_suppkey where l_orderkey<100"};
let ran=0,replies=[];
env.DB={prepare:()=>({bind:()=>({all:()=>{ran++;return {results:[{gross_profit:1}]}}})})};
globalThis.fetch=async(url,opts)=>{
  const request=JSON.parse(opts.body);
  replies.push(JSON.parse(request.messages[1].content).correction?.issue);
  return Response.json({choices:[{message:{content:JSON.stringify({action:"query",queries:[replies.length===2?fixed:trap]})}}]});
};
const retried=await (await ask("commerce","What was gross profit?")).json();
assert.match(replies[1],/A row of lineitem can repeat/);
assert.equal(ran,1);
assert.deepEqual(retried.results[0].reviewed,{gross_profit:"gross_profit"});
replies=["",""];
const stopped=await ask("commerce","What was gross profit?");
assert.equal(stopped.status,422);
assert.equal(ran,1);
// A release saved before keys existed still uses the checks of this build.
const old=structuredClone(models);
for(const m of Object.values(old)){delete m.keys;delete m.metrics}
env.BUCKET={get:async key=>key==="models/active"?{json:async()=>({revision:"old",models:old}),etag:"1"}:null};
replies=["",""];
assert.equal((await ask("commerce","What was gross profit?")).status,422);
console.log("Double-counting query returned to the AI, then refused");
