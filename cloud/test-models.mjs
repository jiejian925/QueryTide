/*
 * Which model gets a question, and what a reader is told when it cannot answer. Both AI services are scripted here.
 * Source of each rule: the approved model choice. DeepSeek is the default. OpenRouter never costs money, and steps in
 * when DeepSeek cannot answer. Questions here go to OpenRouter unless they name another model. Both think at High. DeepSeek
 * gets each question twice at the same time. Cases here send it once unless they say so, and the ones about it stand together. Saved answers stay apart. Both keys stay on the server. 10 questions cover both models.
 */
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pairs} from "../accuracy/pairs.mjs";

const origin="https://test.invalid", owner="owner@example.test";
const openRouter="https://openrouter.ai/api/v1/chat/completions", keyInfo="https://openrouter.ai/api/v1/key", tok="https://tok.my/v1/chat/completions";
const keys={OPENROUTER_API_KEY:"stand-in-open-router-key-4321",TOK_API_KEY:"stand-in-tok-key-8765"};
const pair=pairs.find(p=>p.kind==="missing"&&p.dataset==="flights");
const query=sql=>({title:"Result",sql,parameters:[],fields:[],measures:[pair.measure]});
const right=[query(pair.right)], broken=[query(pair.broken)];
// The clock stands at 9 PM UTC and moves by hand, so no run meets a real midnight.
let ahead=0;
Date.now=()=>Date.UTC(2026,11,29,21)+ahead;
const midnight=()=>Date.UTC(2026,11,30);
const logs=[];
for(const kind of ["log","warn","error","info"]){const plain=console[kind];console[kind]=(...a)=>{logs.push(a.join(" "));if(kind==="log")plain(...a)}}
const replies=[];

/** A chat reply with these queries, in the shape that each service documents. */
const reply=(queries,more={})=>url=>Response.json({
  ...(url===openRouter?{model:"particle-ai/particle-1-20261027:free"}:{model:"deepseek-v4.1-flash-1214"}),
  choices:[{finish_reason:"stop",message:{content:JSON.stringify({action:"query",queries}),reasoning:"private thoughts"}}],
  usage:{prompt_tokens:900,completion_tokens:500,...(url===openRouter?{cost:0}:{}),completion_tokens_details:{reasoning_tokens:400}},...more});
const status=(code,headers={},error={message:"Upstream words"})=>()=>Response.json({error:{code,...error}},{status:code,headers});
const {default:worker}=await import("../dist/server/index.js");
/**
 * An empty store, more than a minute later. The server keeps its count of free requests for a minute, so nothing carries over.
 * One copy of the server serves all cases, because a copy for each took more memory than a small runner has.
 * `script` answers the model calls in order, and the last entry answers all later ones.
 */
async function site(script=[reply(right)],{env={},left=1000,info}={}){
  ahead+=61000;
  const sent=[], store=new Map();
  const all={...keys,ADMIN_EMAIL:owner,IP_SALT:"salt",...env,BUCKET:{
    get:async k=>store.has(k)?{etag:store.get(k).etag,json:async()=>JSON.parse(store.get(k).body)}:null,
    put:async(k,body,{onlyIf:c}={})=>{
      const old=store.get(k);
      if(c&&(c.etagMatches?c.etagMatches!==old?.etag:old))return null;
      store.set(k,{body,etag:crypto.randomUUID()});
      return {};
    }}};
  let reads=0;
  let answered=0;
  const call=async(path,body,admin,accept,raw)=>{
    globalThis.fetch=async(url,o={})=>{
      url=String(url);
      // Each key goes to its own service only.
      assert.equal(o.headers.Authorization,"Bearer "+(url===tok?keys.TOK_API_KEY:keys.OPENROUTER_API_KEY));
      assert.equal(o.redirect,"error");
      if(url===keyInfo){reads++;return info?info():Response.json({data:{free_model_daily_requests:{used:1000-left,limit:1000,remaining:left}}})}
      assert([openRouter,tok].includes(url),url);
      sent.push({url,...JSON.parse(o.body)});
      const answer=await script[Math.min(sent.length,script.length)-1](url);
      answered++;
      return answer;
    };
    const response=await worker.fetch(new Request(origin+path,{method:body?"POST":"GET",
      headers:{Origin:origin,"X-QueryTide":"studio","cf-connecting-ip":"192.0.2.7",...(accept&&{Accept:accept}),...(admin?{"oai-authenticated-user-id":"owner","oai-authenticated-user-email":owner}:{})},
      ...(body?{body:JSON.stringify({dataset:"flights",question:pair.question,...body})}:{})}),all);
    if(raw)return response;
    const text=await response.text();
    replies.push(text);
    if(response.headers.get("content-type")==="application/x-ndjson"){
      const lines=text.trim().split("\n").map(x=>JSON.parse(x)), {status,body}=lines.pop();
      return {status,...body,steps:lines};
    }
    return {status:response.status,...JSON.parse(text)};
  };
  return {sent,store,to:url=>sent.filter(x=>x.url===url).length,reads:()=>reads,
    ask:(body={},admin,accept)=>call("/plan",{model:"free",twice:false,...body},admin,accept),answered:()=>answered,
    open:async body=>(await call("/plan",{model:"free",...body},false,"application/x-ndjson",true)).body.pipeThrough(new TextDecoderStream())[Symbol.asyncIterator](),account:admin=>call("/account",undefined,admin)};
}

// OpenRouter picked: only OpenRouter, and every part that keeps it free is there.
{
  const s=await site(), a=await s.ask();
  const [{url,messages,...request}]=s.sent;
  assert.equal(url,openRouter);
  assert.deepEqual(request,{models:["z-ai/glm-5.3:free","particle-ai/particle-1:free","openrouter/free"],temperature:0,response_format:{type:"json_object"},max_tokens:16000,
    reasoning:{effort:"high",exclude:true},provider:{max_price:{prompt:0,completion:0},require_parameters:true}});
  assert.equal(messages.length,2);
  assert.deepEqual(a.answered_by,{model:"free",name:"OpenRouter",level:"High",served:"particle-ai/particle-1-20261027:free"});
  assert.equal(a.usage.thinking,true);
  assert.equal(s.to(tok),0);
}
// OpenRouter can use another model for each call. The answer names the one that wrote it.
{
  const by=(queries,model)=>reply(queries,{model});
  const mended=await site([by(broken,"a/one:free"),by(right,"b/two:free")]);
  assert.equal((await mended.ask()).answered_by.served,"b/two:free");
  assert.equal((await mended.ask()).answered_by.served,"b/two:free","A saved answer keeps the name");
  const kept=await site([by(broken,"a/one:free"),status(503)]);
  assert.equal((await kept.ask()).answered_by.served,"a/one:free");
}
// DeepSeek picked, or no model named: only Tok, with thinking on.
for(const model of ["deepseek",undefined]){
  const s=await site(), a=await s.ask({model});
  const [{url,messages,...request}]=s.sent;
  assert.equal(url,tok);
  assert.deepEqual(request,{model:"deepseek-v4.1-flash-1214",response_format:{type:"json_object"},max_tokens:16000,thinking:{type:"enabled"},reasoning_effort:"high"});
  assert.deepEqual(a.answered_by,{model:"deepseek",name:"DeepSeek",level:"High"});
  assert.equal(s.to(openRouter)+s.reads(),0);
}
// A DeepSeek question is sent twice at the same time, and the first answer that passes every check is shown.
const after=(ms,answer)=>async url=>{await new Promise(done=>setTimeout(done,ms));return answer(url)};
const both={model:"deepseek",twice:undefined}, wrote=x=>x.usage.input_tokens;
const from=(n,queries)=>reply(queries,{usage:{prompt_tokens:n,completion_tokens:5}});
{
  const s=await site([from(1,right),after(30,from(2,right))]), a=await s.ask(both);
  const [{url,messages,...request},other]=s.sent;
  assert.deepEqual([url,s.sent.length],[tok,2]);
  assert.deepEqual(other,{url,messages,...request},"Both calls are the same");
  assert.deepEqual([request.thinking,request.reasoning_effort],[{type:"enabled"},"high"]);
  assert.deepEqual(JSON.parse(messages[1].content),{question:pair.question});
  assert.deepEqual([wrote(a),a.answered_by,a.quota.remaining],[1,{model:"deepseek",name:"DeepSeek",level:"High"},9]);
  assert(( await s.ask(both)).cached);
  const second=await site([after(30,from(1,right)),from(2,right)]);
  assert.equal(wrote(await second.ask(both)),2);
  await new Promise(done=>setTimeout(done,60));
  const again=await second.ask(both);
  assert.deepEqual([!!again.cached,wrote(again)],[true,2],"The slower answer does not replace the saved one");
  const free=await site();
  await free.ask({twice:undefined});
  assert.equal(free.sent.length,1,"OpenRouter is asked once");
}
// Once the twin's answer is shown, the other call is stopped.
{
  const {any}=AbortSignal;
  let stop;
  AbortSignal.any=signals=>{stop=signals.at(-1);return any.call(AbortSignal,signals)};
  try{await (await site([reply(right),after(30,reply(right))])).ask(both)}finally{AbortSignal.any=any}
  assert.equal(stop.aborted,true);
}
// Any doubt about the twin leaves the question to the other call, which already has it.
{
  const said=content=>reply([],{choices:[{finish_reason:"stop",message:{content}}]});
  const doubts={
    "a mismatch with the question":reply(broken),
    "SQL that cannot run":reply([query("select nothing from flights")]),
    "no queries":reply([]),
    "words":said("I am sorry"),
    "an empty reply":said(" "),
    "a question back without words":said(JSON.stringify({action:"clarify"})),
    "a cut off reply":reply([],{choices:[{finish_reason:"length",message:{content:'{"action":"query","quer'}}]}),
    "too slow":()=>{throw new DOMException("The operation timed out","TimeoutError")},
    "a service that is busy":status(429)
  };
  for(const [name,answer] of Object.entries(doubts)){
    const s=await site([answer,after(20,from(2,right))]), a=await s.ask(both);
    assert.deepEqual([a.status,wrote(a),a.quota.remaining,s.sent.length],[200,2,9,2],name);
  }
  // The other call keeps both of its second tries.
  const full=await site([reply(broken),after(20,reply([query("select nothing from flights")])),reply(broken),reply(right)]);
  assert.equal((await full.ask(both)).decision.queries[0].sql,pair.right);
  assert.equal(full.sent.length,4);
  // When the second round fails, a checked answer of the twin goes before the first one with its warning.
  const round=await site([after(30,from(1,right)),from(2,broken),after(90,status(503))]), whole=await round.ask(both);
  assert.deepEqual([wrote(whole),whole.decision.queries[0].warning,round.sent.length],[1,undefined,3]);
  // Either call may ask the reader something, and the first one is shown.
  const asks=message=>said(JSON.stringify({action:"clarify",message}));
  for(const script of [[asks("One?"),after(30,asks("Two?"))],[after(30,asks("Two?")),asks("One?")]]){
    const back=await (await site(script)).ask(both);
    assert.deepEqual([back.decision.action,back.decision.message,back.quota.remaining],["clarify","One?",9]);
  }
  // A question of the twin that comes after the other call's queries does not replace them.
  const queries=await site([after(30,asks("One?")),from(2,broken),after(60,from(3,right))]);
  assert.equal(wrote(await queries.ask(both)),3);
}
// One failing call leaves the other. Only when both fail does the backup come in, once.
for(const code of [429,401,402,503]){
  const s=await site([after(20,from(1,right)),status(code)]);
  assert.deepEqual([wrote(await s.ask(both)),s.sent.length],[1,2],String(code));
  const none=await site([status(code),status(code),reply(right)]), b=await none.ask(both);
  assert.deepEqual([b.status,b.answered_by.backup,b.quota.remaining,none.to(tok),none.to(openRouter)],[200,true,9,2,1],String(code));
}
// A late answer of the twin is shown under its own name, and never as the backup's.
{
  const words=reply([],{choices:[{finish_reason:"stop",message:{content:"I am sorry"}}]});
  const s=await site([after(20,reply(right)),words,after(60,status(503)),reply(broken)]), a=await s.ask(both);
  assert.deepEqual([a.answered_by.model,a.answered_by.backup,s.sent.length],["deepseek",undefined,3]);
  const late=await site([after(80,reply(right)),words,status(503),after(120,reply(broken)),reply(right)]), b=await late.ask(both);
  assert.deepEqual([b.answered_by.model,b.answered_by.backup,late.sent.length],["free",true,5]);
}
// A database that refuses the twin's query gets the other one.
{
  let runs=0;
  const orders=n=>from(n,[{title:"Orders",sql:"select count(*) as orders from orders",parameters:[],fields:[],measures:["orders"]}]);
  const s=await site([orders(1),after(20,orders(2))],{env:{DB:{prepare:sql=>({bind:()=>({all:async()=>{
    if(/qt_rollup/.test(sql))return {results:[]};
    if(!runs++)throw Error("D1_ERROR: D1 DB storage operation exceeded timeout which caused object to be reset.");
    return {results:[{orders:5}]};
  }})})}}});
  const a=await s.ask({...both,dataset:"commerce",question:"How many orders are there?"});
  assert.deepEqual([a.status,wrote(a),s.sent.length],[200,2,2]);
}
// A page that asks for the steps gets each one as it starts, and then the very reply that others get.
{
  const words=reply([],{choices:[{finish_reason:"stop",message:{content:"I am sorry"}}]});
  const told=async(script,body={},more)=>{
    const s=await site(script,more), a=await s.ask({...both,...body},false,"application/x-ndjson");
    return [a.steps.map(({step,...x})=>[step,...Object.values(x)].join(" ")),a];
  };
  const [steps,a]=await told([reply(right)]);
  assert.deepEqual(steps,["asking deepseek true"]);
  const plain=await (await site([reply(right)])).ask(both);
  delete a.steps;
  delete a.quota.reset;delete plain.quota.reset;
  assert.deepEqual(a,plain,"The steps change nothing in the answer");
  assert.deepEqual((await told([reply(right)],{model:"free"}))[0],["asking free false"]);
  assert.deepEqual((await told([reply(broken),reply(broken),reply(right)]))[0],["asking deepseek true","correcting deepseek"]);
  assert.deepEqual((await told([words,words,reply(right)]))[0],["asking deepseek true","repairing deepseek"]);
  assert.deepEqual((await told([status(429),status(429),reply(right)]))[0],["asking deepseek true","backup busy"]);
  assert.deepEqual((await told([reply(right)],{},{env:{TOK_API_KEY:""}}))[0],["backup unavailable"],"Only the owner is told about a key");
  const [none,lost]=await told([status(503)]);
  assert.deepEqual([none,lost.status,lost.reason],[["asking deepseek true","backup unavailable"],502,"unavailable"]);
  // What needs no AI has no steps.
  const s=await site([reply(right)]);
  await s.ask(both);
  const again=await s.ask(both,false,"application/x-ndjson");
  assert.deepEqual([again.steps,!!again.cached],[[],true]);
  const bad=await s.ask({question:""},false,"application/x-ndjson");
  assert.deepEqual([bad.steps,bad.status],[[],400]);
  // A fault of the server itself still ends the reply.
  const fault=await site([reply(right)]);
  fault.store.get=()=>{throw Error("Storage words")};
  fault.store.has=()=>true;
  const cut=await fault.ask(both,false,"application/x-ndjson");
  assert.deepEqual([cut.status,cut.detail],[500,"Request could not be processed."]);
  // The database runs a Commerce query here, and the reader hears when it refuses the first one.
  let runs=0;
  const orders=[{title:"Orders",sql:"select count(*) as orders from orders",parameters:[],fields:[],measures:["orders"]}];
  const env={DB:{prepare:sql=>({bind:()=>({all:async()=>{
    if(/qt_rollup/.test(sql))return {results:[]};
    if(!runs++)throw Error("D1_ERROR: no such column: x");
    return {results:[{orders:5}]};
  }})})}};
  assert.deepEqual((await told([reply(orders),after(20,reply(orders))],{dataset:"commerce",question:"How many orders are there?"},{env}))[0],
    ["asking deepseek true","running","other deepseek","running"]);
}
// The first step leaves the server while the AI still works.
{
  const s=await site([after(150,reply(right))]), lines=await s.open(both), first=await lines.next();
  assert.deepEqual([JSON.parse(first.value).step,s.answered()],["asking",0]);
  const last=JSON.parse((await lines.next()).value);
  assert.deepEqual([last.status,last.body.decision.action],[200,"query"]);
}
// A name that is not in the table is refused before any call or allowance use.
{
  const s=await site();
  for(const model of ["gpt","z-ai/glm-5.3","constructor","",null,["free"],{url:"https://example.test"}])assert.equal((await s.ask({model})).status,400,JSON.stringify(model));
  assert.equal(s.sent.length,0);
  assert.equal((await s.account()).quota.remaining,10);
}

// Every way the free route can fail stops there. DeepSeek gets nothing, and the page gets the reason without the service's own words.
const failures={
  "limit per day":[status(429,{"X-RateLimit-Reset":String(midnight()+1)}),429,"used_up"],
  "limit per day inside a 200 reply":[()=>Response.json({error:{code:429,message:"Rate limit exceeded: free-models-per-day"}}),429,"used_up"],
  // Built when asked for, because the clock moves between cases and this reset must stay just ahead of it.
  "limit per minute":[()=>status(429,{"X-RateLimit-Reset":String(Date.now()+30000)})(),429,"busy"],
  "busy host":[status(429),429,"busy"],
  "no host fits the price rule":[status(404),502,"unavailable"],
  "no host free":[status(503),502,"unavailable"],
  "error inside a 200 reply":[()=>Response.json({error:{code:502,message:"Upstream words"}}),502,"unavailable"],
  "key refused":[status(401),502,"unavailable","key"],
  "spending limit":[status(403),502,"unavailable","key"],
  "negative balance":[status(402),502,"unavailable","key"],
  "connection lost":[()=>{throw new TypeError("fetch failed")},502,"unavailable"],
  "too slow":[()=>{throw new DOMException("The operation timed out","TimeoutError")},504,"slow"],
  "a cost":[reply(right,{usage:{cost:0.0001}}),502,"unavailable"],
  "no reported cost":[reply(right,{usage:{}}),502,"unavailable"],
  "no model named":[reply(right,{model:undefined}),502,"unavailable"],
  "an empty model name":[reply(right,{model:""}),502,"unavailable"]
};
for(const [name,[answer,code,reason,forOwner=reason]] of Object.entries(failures)){
  const s=await site([answer]), a=await s.ask();
  assert.deepEqual([a.status,a.reason,a.model,a.sent],[code,reason,"free",true],name);
  assert.equal(s.sent.length,1,name+" is not tried again");
  assert.equal(s.to(tok),0,name);
  assert(!/Upstream|database/.test(a.detail),name);
  assert.equal(a.quota.remaining,9,name+": a question that was sent counts");
  assert.equal((await (await site([answer])).ask({},true)).reason,forOwner,name+", for the owner");
  // After a first answer, any failure leaves that answer with its warning.
  const kept=await site([reply(broken),answer]), first=await kept.ask();
  assert.equal(first.decision.queries[0].sql,pair.broken,name);
  assert(first.decision.queries[0].warning.length,name);
  assert.equal(kept.to(tok),0,name);
}
// A reply in words is the model's fault, even when the words sound like the database's. It may be repaired once.
for(const content of ["Request timed out","limit exceeded","I am sorry"]){
  const words=reply([],{choices:[{finish_reason:"stop",message:{content}}]});
  const never=await site([words]), a=await never.ask();
  assert.deepEqual([a.status,never.sent.length],[422,2],content);
  assert.match(a.detail,/^The model returned an invalid response/,content);
  assert.equal((await (await site([words,reply(right)])).ask()).status,200,content);
}
// A name in the SQL that sounds like a time limit is no time limit. The mistake is repaired like any other.
{
  const s=await site([reply([query("select sum(exceeded) as "+pair.measure+" from flights")]),reply(right)]);
  assert.deepEqual([(await s.ask()).status,s.sent.length],[200,2]);
}
{
  const counted=name=>reply([{title:"Orders",sql:"select count(*) as "+name+" from orders",parameters:[],fields:[],measures:[name]}]);
  const failing=fault=>({env:{DB:{prepare:()=>({bind:()=>({all:async()=>{throw Error("D1_ERROR: "+fault)}})})}}});
  const asked={dataset:"commerce",question:"How many orders are there?"};
  const wrong=await site([counted("exceeded_count")],failing("misuse of aliased window function exceeded_count: SQLITE_ERROR"));
  assert.match((await wrong.ask(asked)).detail,/^The generated SQL did not run/);
  // A real limit stays one, also when the SQL has the same word in it.
  for(const [name,fault] of [["orders","D1 DB storage operation exceeded timeout which caused object to be reset."],["overloaded","D1 DB is overloaded. Requests queued for too long."]]){
    const slow=await site([counted(name)],failing(fault)), a=await slow.ask(asked);
    assert.match(a.detail,/^This query exceeded the cloud database time limit/,fault);
    assert(slow.sent.length<wrong.sent.length,"A real limit is not tried again");
  }
}
// When the first answer is kept over a worse second one and then fails, the repair is about the first.
{
  const asked={dataset:"commerce",question:"How many orders were there in 1997 for BUILDING?"};
  const counted=(count,where)=>reply([{title:"Orders",sql:"select "+count+" as orders from orders"+where,parameters:where?["1997-01-01","1998-01-01"]:[],fields:[],measures:["orders"]}]);
  const s=await site([counted("exceeded(o_orderkey)"," where o_orderdate>=? and o_orderdate<?"),counted("count(o_orderkey)","")],
    {env:{DB:{prepare:()=>({bind:()=>({all:async()=>{throw Error("D1_ERROR: no such function: exceeded: SQLITE_ERROR")}})})}}});
  await s.ask(asked);
  const {correction}=JSON.parse(s.sent[2].messages[1].content);
  assert.match(correction.issue,/no such function: exceeded/);
  assert.match(correction.previous[0].sql,/exceeded/);
}
// An answer of any shape is repaired once, and never breaks the handling of its own error.
for(const queries of [{flatMap:1},[{sql:{toString:1}}],[{sql:[{toString:null}]}],[null],"exceeded"]){
  const s=await site([reply(queries),reply(right)]);
  assert.deepEqual([(await s.ask()).status,s.sent.length],[200,2],JSON.stringify(queries));
}
// Queries that never run also stop at three calls to the same model.
{
  const s=await site([reply([query("select nothing from flights")])]), a=await s.ask();
  assert.deepEqual([a.status,a.model,s.to(openRouter),s.to(tok)],[422,"free",2,0]);
  const three=await site([reply([query("select nothing from flights")]),reply(broken)]);
  assert.equal((await three.ask()).status,200);
  assert.deepEqual([three.to(openRouter),three.to(tok)],[3,0]);
}
// A reply that was cut off or left empty may be repaired once.
for(const choice of [{finish_reason:"length",message:{content:'{"action":"query","quer'}},{finish_reason:"stop",message:{content:"  "}},{finish_reason:"stop",message:{content:null}}]){
  const mended=await site([reply([],{choices:[choice]}),reply(right)]);
  assert.equal((await mended.ask()).status,200);
  assert.match(JSON.parse(mended.sent[1].messages[1].content).correction.issue,/cut off/);
  const never=await site([reply([],{choices:[choice]})]), a=await never.ask();
  assert.deepEqual([a.status,never.sent.length],[422,2]);
  assert.match(a.detail,/incomplete answer/);
}

// The day limit is found before sending: no call, no allowance used, and the reset is midnight UTC.
{
  const s=await site([reply(right)],{left:0}), a=await s.ask();
  assert.deepEqual([a.status,a.reason,a.sent,a.reset,a.quota.remaining,s.sent.length],[429,"used_up",false,midnight(),10,0]);
  const {models,live}=await s.account();
  assert.deepEqual([live,models.free,models.deepseek],[true,{available:false,reason:"used_up",reset:midnight()},{available:true}]);
  assert.equal((await s.ask({model:"deepseek"})).status,200,"The other model stays usable");
  assert.equal(s.reads(),1,"The count is kept for a minute");
}
// A day limit that only the service knew is remembered for the menu.
{
  const s=await site([failures["limit per day"][0]]);
  await s.ask();
  assert.equal((await s.account()).models.free.reason,"used_up");
}
// A count that cannot be read stops nothing.
for(const info of [status(500),()=>{throw new TypeError("fetch failed")},()=>new Response("<html>"),()=>Response.json({data:{}})])
  assert.equal((await (await site([reply(right)],{info})).ask()).status,200);

// One missing key takes out one model. Only the owner learns that a key is the reason.
{
  const glm=await site([reply(right)],{env:{TOK_API_KEY:undefined}});
  const a=await glm.ask({model:"deepseek"});
  assert.deepEqual([a.status,a.answered_by.model,a.answered_by.backup,a.quota.remaining,glm.to(tok)],[200,"free",true,9,0]);
  assert.deepEqual((await glm.account()).models.deepseek,{available:true,backup:true});
  const own=await glm.ask();
  assert.deepEqual([!!own.cached,own.answered_by.backup],[true,undefined],"Picked by the reader, the same saved answer is no backup");
  const deep=await site([reply(right)],{env:{OPENROUTER_API_KEY:undefined}});
  assert.deepEqual([(await deep.account()).live,(await deep.account()).models.free.reason,(await deep.account(true)).models.free.reason],[true,"unavailable","key"]);
  assert.equal((await deep.ask()).status,503);
  assert.equal(deep.sent.length,0);
  assert.equal((await (await site([],{env:{TOK_API_KEY:undefined,OPENROUTER_API_KEY:undefined}})).account()).live,false);
  assert.equal((await (await site([],{info:status(401)})).account(true)).models.free.reason,"key");
}
// Every way DeepSeek can fail brings in OpenRouter once, for one question of the allowance. OpenRouter never brings in DeepSeek.
const lost={busy:status(429),"key refused":status(401),"no credit":status(402),down:status(503),"connection lost":()=>{throw new TypeError("fetch failed")},"too slow":()=>{throw new DOMException("The operation timed out","TimeoutError")}};
for(const [name,answer] of Object.entries(lost)){
  const s=await site([answer,reply(right)]), a=await s.ask({model:"deepseek"});
  assert.deepEqual([a.status,a.answered_by.model,a.answered_by.backup,a.quota.remaining],[200,"free",true,9],name);
  assert.deepEqual(s.sent.map(x=>x.url),[tok,openRouter],name);
  assert.equal(JSON.parse(s.sent[1].messages[1].content).correction,undefined,name);
  // Both fail: the reader learns about the model they asked, and nothing goes round in circles.
  const none=await site([answer]), b=await none.ask({model:"deepseek"});
  assert.deepEqual([b.model,b.sent,b.quota.remaining,none.to(tok),none.to(openRouter)],["deepseek",true,9,1,1],name);
}
// The backup may repair its own answer, and its answer is saved as its own.
{
  const s=await site([status(503),reply([query("select nothing from flights")]),reply(right),status(503)]), a=await s.ask({model:"deepseek"});
  assert.deepEqual([a.status,s.to(tok),s.to(openRouter)],[200,1,2]);
  assert.equal((await s.ask()).cached>0,true,"It is saved for readers who pick OpenRouter");
}
// A saved backup answer can still fail in the browser, which asks again. So once the allowance is taken it does not serve.
{
  const s=await site([status(503),reply(right),status(503),reply(right)]);
  await s.ask({model:"deepseek"});
  const again=await s.ask({model:"deepseek"});
  assert.deepEqual([again.cached,again.answered_by.backup,again.quota.remaining,s.to(openRouter)],[undefined,true,8,2]);
}
// When the backup answers badly, the reader still learns about the model they asked.
for(const bad of [reply([],{choices:[{finish_reason:"stop",message:{content:"I am sorry"}}]}),reply([query("select nothing from flights")]),reply([],{choices:[{finish_reason:"stop",message:{content:" "}}]})]){
  const s=await site([status(503),bad]), a=await s.ask({model:"deepseek"});
  assert.deepEqual([a.status,a.model,a.reason,a.sent,a.quota.remaining,s.to(tok),s.to(openRouter)],[502,"deepseek","unavailable",true,9,1,2]);
}
// A database limit is no fault of either model, so its own advice stays.
{
  const orders=reply([{title:"Orders",sql:"select count(*) as orders from orders",parameters:[],fields:[],measures:["orders"]}]);
  const s=await site([status(503),orders],{env:{DB:{prepare:()=>({bind:()=>({all:async()=>{throw Error("D1_ERROR: D1 DB is overloaded. Requests queued for too long.")}})})}}});
  const a=await s.ask({model:"deepseek",dataset:"commerce",question:"How many orders are there?"});
  assert.equal(a.status,422);
  assert.match(a.detail,/^This query exceeded the cloud database time limit/);
}
// The backup never sees DeepSeek's SQL as its own.
{
  const s=await site([reply([query("select dsonly from flights")]),status(503),reply([],{choices:[{finish_reason:"stop",message:{content:" "}}]}),reply(right)]);
  assert.equal((await s.ask({model:"deepseek"})).answered_by.backup,true);
  assert.deepEqual([s.to(tok),s.to(openRouter)],[2,2]);
  for(const x of s.sent.filter(x=>x.url===openRouter))assert(!x.messages[1].content.includes("dsonly"));
}
// A question back from the backup says who asked it. One from the chosen model needs no note.
{
  const back=reply([],{choices:[{finish_reason:"stop",message:{content:JSON.stringify({action:"clarify",message:"Which year?"})}}]});
  const a=await (await site([status(503),back])).ask({model:"deepseek"});
  assert.equal(a.decision.message,"Which year?");
  assert.match(a.decision.note,/a free model asked this through OpenRouter\. Its host may keep the question and train on it/);
  for(const model of ["free","deepseek"])assert.equal((await (await site([back])).ask({model})).decision.note,undefined);
}
// DeepSeek's own first answer is kept over a backup, and an answer in the wrong form is no failure of the service.
{
  const kept=await site([reply(broken),status(503)]), a=await kept.ask({model:"deepseek"});
  assert.deepEqual([a.answered_by.model,a.answered_by.backup,kept.to(openRouter)],["deepseek",undefined,0]);
  const words=await site([reply([],{choices:[{finish_reason:"stop",message:{content:"I am sorry"}}]})]);
  assert.deepEqual([(await words.ask({model:"deepseek"})).status,words.to(openRouter)],[422,0]);
}
// With no free requests left there is no backup, and no time left means none either.
{
  const s=await site([status(503)],{left:0}), a=await s.ask({model:"deepseek"});
  assert.deepEqual([a.status,a.model,a.reason,s.to(openRouter)],[502,"deepseek","unavailable",0]);
  const late=await site([()=>{ahead+=150000;throw new DOMException("The operation timed out","TimeoutError")}]);
  assert.deepEqual([(await late.ask({model:"deepseek"})).reason,late.to(openRouter)],["slow",0]);
}
// The owner sees the free requests left. Nobody else does.
{
  const s=await site([],{left:740});
  assert.equal((await s.account(true)).models.free.free_left,740);
  assert.equal((await s.account()).models.free.free_left,undefined);
}

// Each model keeps its own saved answer, which names the model that gave it.
{
  const s=await site([reply(right)]);
  assert.equal((await s.ask()).cached,undefined);
  const other=await s.ask({model:"deepseek"});
  assert.deepEqual([other.cached,other.answered_by.model,s.sent.length],[undefined,"deepseek",2]);
  for(const model of ["free","deepseek"]){
    const again=await s.ask({model});
    assert(again.cached);
    assert.equal(again.answered_by.model,model);
  }
  assert.equal(s.sent.length,2);
}
// Ten questions for a visitor, whichever model they go to.
{
  const s=await site();
  for(let i=0;i<10;i++)assert.equal((await s.ask({model:i%2?"free":"deepseek",fresh:true})).status,200);
  for(const model of ["free","deepseek"])assert.equal((await s.ask({model,fresh:true})).status,429);
  assert.equal(s.sent.length,10);
}

// 90 seconds for the first call and 150 for the whole question.
{
  const {timeout}=AbortSignal, limits=[];
  AbortSignal.timeout=ms=>{limits.push(ms);return timeout.call(AbortSignal,60000)};
  const taking=(seconds,answer)=>url=>{ahead+=seconds*1000;return answer(url)};
  try{
    const s=await site([taking(80,reply(broken)),taking(30,reply(right))]);
    assert.equal((await s.ask({model:"deepseek"})).decision.queries[0].sql,pair.right);
    assert.deepEqual(limits,[90000,70000]);
    limits.length=0;
    const pairOf=await site([()=>{throw new DOMException("The operation timed out","TimeoutError")},taking(90,reply([query("select nothing from flights")])),taking(60,reply(broken))]);
    assert.equal((await pairOf.ask(both)).status,200);
    assert.deepEqual(limits,[90000,90000,60000]);
    limits.length=0;
    const late=await site([taking(85,reply([query("select nothing from flights")])),taking(65,reply([query("select nothing from flights")]))]);
    assert.equal((await late.ask({model:"deepseek"})).status,422);
    const over=await site([taking(80,reply([query("select nothing from flights")])),taking(70,reply(broken))]);
    assert.equal((await over.ask({model:"deepseek"})).decision.queries[0].sql,pair.broken,"With no time left the first answer stands");
    assert.equal(over.sent.length,2);
  }finally{AbortSignal.timeout=timeout}
}

// Neither key is in a reply, a log line or a saved answer, nor in a build made where both are set. Thinking text is nowhere either.
{
  const s=await site();
  await s.ask();
  const folder=mkdtempSync(join(tmpdir(),"querytide-build-"));
  try{
    execFileSync(process.execPath,["cloud/package.mjs",folder],{env:{...process.env,...keys}});
    const places={replies:replies.join("\n"),logs:logs.join("\n"),store:JSON.stringify([...s.store]),build:readFileSync(join(folder,"index.js"),"utf8"),page:readFileSync("hosted/app.js","utf8")};
    for(const [place,text] of Object.entries(places)){
      assert(text.length>100,place+" has something to search");
      for(const secret of [...Object.values(keys),"private thoughts"])assert(!text.includes(secret),place);
    }
    assert(!places.logs.includes(pair.question));
    // The page knows the names of the models and nothing about where they are.
    assert(!/openrouter\.ai|tok\.my|z-ai\/|OPENROUTER_API_KEY/.test(places.page));
  }finally{rmSync(folder,{recursive:true})}
  const mine=await s.account(true);
  assert.equal(mine.ending,"8765");
}
console.log("Model routing, twin calls, High thinking, failures, saved answers, allowance, time limits and keys passed");
