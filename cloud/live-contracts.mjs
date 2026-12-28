import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import worker from "../dist/server/index.js";
import {statement} from "../web/analysis.mjs";
const models=JSON.parse(readFileSync("hosted/_models.json")).models;
for (const sql of ["UPDATE orders SET x=1","SELECT * FROM other","SELECT * FROM sqlite_master","SELECT 1 FROM orders; DELETE FROM orders","WITH RECURSIVE r AS (SELECT * FROM orders) SELECT * FROM r"])
  assert.throws(()=>statement(models.commerce,{sql,fields:["x"],measures:[]}));
let calls=0;
const origin="https://test.invalid";
const env={ADMIN_EMAIL:"admin@example.test",TOK_API_KEY:"mock",BUCKET:{get:async()=>null}};
const ask=(dataset,question)=>worker.fetch(new Request(origin+"/plan",{method:"POST",headers:{Origin:origin,"X-QueryTide":"studio","oai-authenticated-user-id":"owner","oai-authenticated-user-email":env.ADMIN_EMAIL},body:JSON.stringify({dataset,question})}),env);
assert.equal((await (await ask("commerce","Which customer led in 2025?")).json()).decision.action,"clarify");
for(const dataset of Object.keys(models)){
  const db=new DatabaseSync(dataset==="commerce"?".querytide/commerce/commerce.sqlite":".querytide/replicas/"+dataset+".sqlite",{readOnly:true});
  env.DB={prepare(sql){return {bind:(...args)=>({all:()=>({results:db.prepare(sql).all(...args)})})}}};
  const test=JSON.parse(readFileSync("models/"+dataset+"/checks.json"))[0];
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
