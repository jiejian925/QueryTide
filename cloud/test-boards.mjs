/*
 * The board server, from the built Worker. cloud/journey.mjs covers the page.
 * Source of each rule: the approved live boards. Only the owner edits, no edit is lost, a board keeps queries and no rows,
 * every run repeats the checks of a new answer without the AI, and a changed definition is named.
 */
import assert from "node:assert/strict";
import {asked,commerce,owner,replies,standIn,store} from "./journey-site.mjs";
import worker from "../dist/server/index.js";

const origin="https://test.invalid", bucket=store(), db=commerce();
let reads=0;
const DB={prepare:sql=>{const x=db.prepare(sql);return {bind:(...a)=>({all:()=>{reads++;return x.bind(...a).all()}})}}};
const env={ADMIN_EMAIL:owner["oai-authenticated-user-email"],IP_SALT:"boards",TOK_API_KEY:"stand-in-key",BUCKET:bucket,DB};
globalThis.fetch=(url,o)=>standIn(String(url),o.body);
const call=async(path,method="GET",body,headers=owner)=>{
  const r=await worker.fetch(new Request(origin+path,{method,headers:{"cf-connecting-ip":"192.0.2.7",...(method!=="GET"&&{origin,"X-QueryTide":"studio","Content-Type":"application/json"}),...headers},
    ...(body!==undefined&&{body:typeof body==="string"?body:JSON.stringify(body)})}),env);
  return {status:r.status,...await r.json()};
};
const contents=()=>JSON.stringify([...bucket.items].filter(([k])=>k.startsWith("board")).map(([k,v])=>[k,v.body]));
const flights=Object.keys(replies)[0], several="What were the delay rate and the number of flights of each airport?", sales="What was the revenue of each region in 1997?";
/** An answer from the site itself, as the tile that its window sends. */
async function answer(dataset,question,show=0){
  const {decision,results,revision}=await call("/plan","POST",{dataset,question,model:"deepseek"});
  assert.equal(decision.action,"query",question);
  const q=decision.queries[show];
  return {tile:{revision,dataset,title:q.title,form:"both",w:3,source:{kind:"sql",question,show,metric:q.measures[0],queries:decision.queries}},results};
}
const definitions={delay_rate:{op:"ratio",description:"Delayed share",numerator:"delayed",denominator:"arrivals"}};
const plan=(filter_value=null)=>({dataset:"flights",title:"Delay rate by month",source:{kind:"plan",plan:{metric:"delay_rate",group_by:"month",filter_value,start:"2013-01-01",end_exclusive:"2014-01-01"}},definitions});

const airlines=(await answer("flights",flights)).tile, second=(await answer("flights",several,1)).tile, revenue=await answer("commerce",sales);
const calls=asked.length;
assert.equal(calls,6,"Three questions, each sent twice");

// Only the owner of the site changes boards, from the site itself.
const made=await call("/boards","POST",{title:" Operations ",tile:airlines}), id=made.board.id, path="/boards/"+id;
assert.deepEqual([made.status,made.board.title,made.board.tiles.length,made.added],[200,"Operations",1,made.board.tiles[0].id]);
const before=contents();
const visitor={"oai-authenticated-user-id":"","oai-authenticated-user-email":""}, other={...owner,"oai-authenticated-user-email":"else@example.test"};
for(const headers of [visitor,other,{...owner,origin:"https://elsewhere.invalid"},{...owner,"X-QueryTide":""}])
  for(const [p,method,body] of [["/boards","POST",{title:"Mine"}],[path,"PATCH",{op:"rename",title:"Mine"}],[path,"PATCH",{op:"add",tile:second}],[path,"DELETE",{}]])
    assert.equal((await call(p,method,body,headers)).status,403,method+" "+JSON.stringify(headers));
assert.equal(contents(),before,"A refused change leaves storage alone");

// Everyone can read, and what was removed is not shown to them.
assert.deepEqual((await call("/boards","GET",undefined,visitor)).boards.map(b=>[b.id,b.title,b.tiles]),[[id,"Operations",1]]);
assert.equal((await call(path,"GET",undefined,visitor)).board.tiles[0].title,airlines.title);
for(const p of ["/boards/"+"0".repeat(32),"/boards/x","/boards/../models/active"])assert.equal((await call(p)).status,404,p);

// Many edits at once are all kept.
const added=await Promise.all([second,revenue.tile,plan(),plan("JFK"),plan("LGA"),plan("EWR")].map(tile=>call(path,"PATCH",{op:"add",tile})));
assert.ok(added.every(x=>x.status===200));
let {board}=await call(path);
assert.equal(board.tiles.length,7);
assert.deepEqual(new Set(added.map(x=>x.added)),new Set(board.tiles.slice(1).map(t=>t.id)));
await Promise.all(board.tiles.map((t,i)=>call(path,"PATCH",i%2?{op:"set",id:t.id,w:6}:{op:"set",id:t.id,form:"chart"})));
({board}=await call(path));
assert.deepEqual(board.tiles.map(t=>[t.form,t.w]),board.tiles.map((_,i)=>i%2?["both",6]:["chart",3]),"An edit of one tile leaves the others");

// An order names the tile it goes before, so it holds after somebody else's edit.
const [first,next,third]=board.tiles.map(t=>t.id), order=async()=>(await call(path)).board.tiles.map(t=>t.id);
await call(path,"PATCH",{op:"move",id:third,before:first});
assert.deepEqual((await order()).slice(0,3),[third,first,next]);
await call(path,"PATCH",{op:"move",id:third});
assert.equal((await order()).at(-1),third,"Without a place it goes last");
await call(path,"PATCH",{op:"move",id:third,before:next});
assert.deepEqual((await order()).slice(0,3),[first,third,next]);

// Undo puts a tile back where it was. Two pages may remove the same tile, and a later edit of it brings nothing back.
const was=await order();
await Promise.all([call(path,"PATCH",{op:"remove",id:third}),call(path,"PATCH",{op:"remove",id:third})]);
assert.deepEqual(await order(),was.filter(x=>x!==third));
assert.equal((await call(path,"PATCH",{op:"set",id:third,w:6})).status,409);
assert.deepEqual(await order(),was.filter(x=>x!==third));
assert.ok(!JSON.stringify(await call(path,"GET",undefined,visitor)).includes(third),"Readers do not get what was removed");
await Promise.all([call(path,"PATCH",{op:"restore",id:third}),call(path,"PATCH",{op:"restore",id:third})]);
assert.deepEqual(await order(),was);

// The place holds when a neighbour goes meanwhile.
await call(path,"PATCH",{op:"remove",id:was[1]});
await call(path,"PATCH",{op:"remove",id:was[2]});
await call(path,"PATCH",{op:"restore",id:was[1]});
assert.deepEqual(await order(),was.filter(x=>x!==was[2]),"It goes before the next tile that is left");
await call(path,"PATCH",{op:"restore",id:was[2]});
assert.deepEqual(await order(),was);
// So does the order of two that both went, whichever comes back first.
for(const back of [[1,2],[2,1]]){
  await call(path,"PATCH",{op:"remove",id:was[2]});
  await call(path,"PATCH",{op:"remove",id:was[1]});
  for(const i of back)await call(path,"PATCH",{op:"restore",id:was[i]});
  assert.deepEqual(await order(),was);
}

// The real store refuses more than about one write a second to one object. The edit is kept all the same.
const put=bucket.put;
let refusals=2;
bucket.put=async(k,...x)=>{if(k==="boards/"+id&&refusals-->0)throw Error("put: Reduce your concurrent request rate for the same object. (10058)");return put(k,...x)};
assert.equal((await call(path,"PATCH",{op:"rename",title:"Operations"})).status,200);
assert.ok(refusals<0);
// A board that could not be written takes no place in the list.
bucket.put=async(k,...x)=>{if(k.startsWith("boards/"))throw Error("put: Internal error. (10001)");return put(k,...x)};
assert.equal((await call("/boards","POST",{title:"Lost"})).status,503);
bucket.put=put;
assert.deepEqual(JSON.parse(bucket.items.get("board-list").body).ids,[id]);
// A delete that failed can be repeated, and frees the place.
const spare=(await call("/boards","POST",{title:"Spare"})).board.id;
for(const key of ["board-list","boards/"+spare]){
  bucket.put=async(k,...x)=>{if(k===key)throw Error("put: Internal error. (10001)");return put(k,...x)};
  assert.equal((await call("/boards/"+spare,"DELETE",{})).status,503);
  assert.equal((await call("/boards/"+spare)).status,200);
}
bucket.put=put;
assert.equal((await call("/boards/"+spare,"DELETE",{})).status,200);
assert.deepEqual(JSON.parse(bucket.items.get("board-list").body).ids,[id]);
assert.equal((await call("/boards/"+"0".repeat(32),"DELETE",{})).status,404);

// A tile runs again with the checks and the numbers of its answer, and no AI.
board=(await call(path)).board;
const find=title=>board.tiles.find(t=>t.title===title), run=t=>call(path+"/run/"+t.id,"GET",undefined,visitor);
const local=await run(find(airlines.title));
assert.equal(local.status,200);
assert.equal(local.results,undefined,"Rows of this dataset are read in the browser");
assert.deepEqual([local.queries[0].sql,local.queries[0].parameters,local.queries[0].warning,local.changed],[airlines.source.queries[0].sql,["JFK",7],undefined,[]]);
assert.ok(local.queries[0].receipt.some(x=>x.text.includes("JFK")));
reads=0;
const cloud=await run(find("Revenue by region")), readsOnce=reads, again=await run(find("Revenue by region"));
assert.deepEqual(cloud.results[0].rows,revenue.results[0].rows);
assert.ok(cloud.results[0].rows.length===5&&readsOnce>0);
assert.deepEqual([reads,again.ran],[readsOnce,cloud.ran],"Readers share one cloud run for ten minutes");
// Readers who arrive together share one run, and a query that fails is not run for each of them.
const forget=async()=>{for(const k of [...bucket.items.keys()])if(k.startsWith("board-runs/"))bucket.items.delete(k)}, prepare=DB.prepare;
await forget();
reads=0;
// The run takes longer than the first wait of the others.
DB.prepare=sql=>{const x=prepare(sql);return {bind:(...a)=>({all:async()=>{await new Promise(r=>setTimeout(r,400));return x.bind(...a).all()}})}};
const together=await Promise.all(Array.from({length:5},()=>run(find("Revenue by region"))));
assert.deepEqual([reads,...together.map(x=>x.results?.[0].rows.length)],[readsOnce,5,5,5,5,5]);
DB.prepare=prepare;
// The rows are kept although the store takes one write a second to one object.
await forget();
const wrote=new Map();
bucket.put=async(k,...x)=>{if(wrote.has(k))throw Error("put: Reduce your concurrent request rate for the same object. (10058)");wrote.set(k,1);return put(k,...x)};
reads=0;
for(let i=0;i<2;i++)assert.equal((await run(find("Revenue by region"))).results[0].rows.length,5);
assert.equal(reads,readsOnce);
bucket.put=put;
// The same for readers who arrive together at a store that takes its time.
await forget();
const taken=new Map(), slowGet=bucket.get, later40=()=>new Promise(r=>setTimeout(r,40));
bucket.get=async k=>{const x=await slowGet(k);await later40();return x};
bucket.put=async(k,...x)=>{
  const last=taken.get(k);
  taken.set(k,Date.now());
  await later40();
  if(last>Date.now()-1000)throw Error("put: Reduce your concurrent request rate for the same object. (10058)");
  return put(k,...x);
};
reads=0;
assert.deepEqual((await Promise.all([0,10,20].map(async ms=>{await new Promise(r=>setTimeout(r,ms));return run(find("Revenue by region"))}))).map(x=>x.results?.[0].rows.length),[5,5,5]);
assert.equal(reads,readsOnce);
Object.assign(bucket,{get:slowGet,put});
// A run that fails late does not replace the rows of another reader.
await forget();
DB.prepare=()=>({bind:()=>({all:async()=>{
  const [key]=[...bucket.items.keys()].filter(k=>k.startsWith("board-runs/"));
  await put(key.replace("-busy",""),JSON.stringify({ran:Date.now(),results:revenue.results}));
  throw Error("D1_ERROR: D1 DB is overloaded. Requests queued for too long.");
}})});
assert.equal((await run(find("Revenue by region"))).results?.[0].rows.length,5);
await forget();
let tries=0;
DB.prepare=()=>({bind:()=>({all:async()=>{tries++;throw Error("D1_ERROR: D1 DB is overloaded. Requests queued for too long.")}})});
let once;
for(let i=0;i<3;i++){const x=await run(find("Revenue by region"));assert.deepEqual([x.status,x.detail],[503,"This query exceeded the cloud database time limit."]);once??=tries}
assert.ok(once>0);
assert.equal(tries,once);
// A minute later the next reader tries again at once.
const clock=Date.now;
Date.now=()=>clock()+61000;
await run(find("Revenue by region"));
assert.ok(tries>once);
Date.now=clock;
DB.prepare=prepare;
await forget();
assert.equal((await run(find("Delay rate by month"))).status,404,"The page runs a catalog question itself");

// A board holds what to run. No row of an answer is stored in it.
const kept=[...bucket.items].filter(([k])=>k==="board-list"||k.startsWith("boards/")).map(([,v])=>v.body).join();
for(const word of ["rows","results","receipt",String(revenue.results[0].rows[0].revenue)])assert.ok(!kept.includes(word),word);

// A new release: the tile that uses the changed measure names both definitions, and the others stay as they are.
const models=JSON.parse((await import("node:fs")).readFileSync("hosted/_models.json","utf8")), release=x=>bucket.put("models/active",JSON.stringify(x));
const metric=Object.keys(find("Revenue by region").definitions)[0], changed=structuredClone(models);
assert.equal(metric,"revenue");
const text=changed.models.commerce.metrics.revenue.description;
changed.models.commerce.metrics.revenue.description="Sales after discounts and tax.";
await release({...changed,revision:"next"});
const stale=await run(find("Revenue by region"));
assert.deepEqual(stale.changed.map(x=>[x.metric,x.was.description,x.now.description]),[["revenue",text,"Sales after discounts and tax."]]);
assert.match(stale.results[0].warning.join(),/The definition of revenue changed after this answer was saved\./);
assert.deepEqual(stale.results[0].rows,revenue.results[0].rows,"The saved query is not rewritten");
assert.deepEqual((await call(path)).board.tiles.filter(t=>t.stale).map(t=>t.title),["Revenue by region"]);
// Asked again, the same query takes the new definition at the same place, size and form.
const older=(await call(path)).board.tiles.find(t=>t.stale), asIs=await order();
// The answer from before the release would take the new definition without following it.
for(const body of [{op:"replace",id:older.id,tile:revenue.tile},{op:"add",tile:revenue.tile}]){
  const x=await call(path,"PATCH",body);
  assert.deepEqual([x.status,x.revision],[409,"next"]);
  assert.match(x.detail,/Ask again, then add it\./);
}
assert.equal((await call("/boards","POST",{title:"Early",tile:revenue.tile})).status,409);
const newer=await call(path,"PATCH",{op:"replace",id:older.id,tile:{...revenue.tile,revision:"next"}}), renewed=newer.board.tiles.find(t=>t.id===older.id);
assert.deepEqual([newer.added,renewed.stale,renewed.w,renewed.form,renewed.definitions.revenue.description],[older.id,undefined,older.w,older.form,"Sales after discounts and tax."]);
assert.deepEqual(await order(),asIs);
assert.deepEqual((await run(renewed)).changed,[]);
await release(models);
await call(path,"PATCH",{op:"replace",id:older.id,tile:revenue.tile});
await release({...changed,revision:"next"});
assert.deepEqual((await run(find(airlines.title))).changed,[]);
// So does a changed formula with the same words.
const formula=structuredClone(models), before97=formula.models.commerce.metrics.revenue.sql;
formula.models.commerce.metrics.revenue.sql="sum(lineitem.l_extendedprice)";
assert.notEqual(before97,"sum(lineitem.l_extendedprice)");
await release({...formula,revision:"formula"});
const reworked=await run(find("Revenue by region"));
assert.deepEqual(reworked.changed.map(x=>[x.metric,x.was.sql,x.now.sql,x.shown]),[["revenue",before97,"sum(lineitem.l_extendedprice)",true]]);
assert.match(reworked.results[0].warning.join(),/The definition of revenue changed after/);
// And a measure that is gone.
const withdrawn=structuredClone(models);
delete withdrawn.models.commerce.metrics.revenue;
await release({...withdrawn,revision:"withdrawn"});
const orphan=await run(find("Revenue by region"));
assert.deepEqual(orphan.changed.map(x=>[x.metric,x.now,x.shown]),[["revenue",null,true]]);
assert.match(orphan.results[0].warning.join(),/The definition of revenue was withdrawn after/);
await release(models);
const restored=await run(find("Revenue by region"));
assert.deepEqual([restored.changed,restored.results[0].warning],[[],undefined],"The first definition is back");

// The full answer of a tile names the change of a query that the tile does not show.
const both=(await answer("flights",several)).tile, one=structuredClone(models);
const pairOf=(await call(path,"PATCH",{op:"add",tile:{...both,source:{...both.source,show:1,metric:both.source.queries[1].measures[0]}}})).added;
one.models.flights.metrics.delay_rate.description="Changed.";
await release({...one,revision:"one"});
const partly=await call(path+"/run/"+pairOf);
assert.deepEqual(partly.changed.map(x=>[x.metric,x.shown]),[["delay_rate",false]]);
assert.match(partly.queries[0].warning.join(),/The definition of delay rate changed/);
assert.equal(partly.queries[1].warning,undefined);
await call(path,"PATCH",{op:"remove",id:pairOf});
await release(models);

// A saved query that no longer passes the checks is not run.
const without=structuredClone(models);
for(const [k,v] of Object.entries(without.models.flights))if(k==="tables"||k==="schema")without.models.flights[k]=Array.isArray(v)?v.filter(x=>(x.name||x)!=="airlines"):Object.fromEntries(Object.entries(v).filter(([t])=>t!=="airlines"));
await release({...without,revision:"without"});
const refused=await run(find(airlines.title));
assert.equal(refused.status,422);
assert.match(refused.detail,/no longer passes the checks/);
await release(models);

// What cannot be on a board: an answer that differs from its question, a write, a credential, or a made up field.
assert.equal(asked.length,calls,"No board has asked the AI");
const {decision:jfk,revision}=await call("/plan","POST",{dataset:"flights",question:"How many flights left JFK each month?",model:"deepseek"});
assert.ok(jfk.queries[0].warning.length);
// That question was asked twice, because its first answer did not fit it.
const later=asked.length;
const bad=(change,tile=airlines)=>{const x=structuredClone(tile);change(x);return x};
const sizes=(await call(path)).board.version;
for(const [tile,why] of [
  [{revision,dataset:"flights",title:"Flights",source:{kind:"sql",question:"How many flights left JFK each month?",show:0,queries:jfk.queries}},/Resolve the check/],
  [bad(x=>x.source.queries[0].sql="delete from flights"),/no longer passes/],
  [bad(x=>x.source.queries[0].sql="select name from sqlite_master"),/no longer passes/],
  [bad(x=>x.title="glpat-abcdef"),/credentials/],
  [bad(x=>x.source.previous={question:"sk-or-v1-"+"abcdef12".repeat(3)}),/credentials/],
  [bad(x=>x.source.show=4),/Choose an answer/],
  [bad(x=>x.w=5),/listed size/],
  [bad(x=>x.dataset="__proto__"),/Choose an answer/],
  [bad(x=>x.source.plan.sql="select 1",plan()),/cannot be saved/],
  [bad(x=>x.definitions={},plan()),/no definition/],
  [{dataset:"flights",title:"Rows",source:{kind:"records",question:"Rows",show:0,queries:[{title:"Rows",fields:["origin"],generated:{sql:"select 1"}}]}},/cannot be saved/],
]){
  const r=await call(path,"PATCH",{op:"add",tile});
  assert.equal(r.status,400,String(why));
  assert.match(r.detail,why);
}
assert.equal((await call(path)).board.version,sizes);
// A long earlier turn is dropped whole, after its receipts are gone. That is what the AI saw.
const turn=(sql,more)=>({question:"Before",queries:[{title:"Before",sql,...more}]});
const long=await call(path,"PATCH",{op:"add",tile:bad(x=>x.source.previous=turn("select 1",{receipt:"x".repeat(7000)}))});
assert.deepEqual(long.board.tiles.at(-1).source.previous,turn("select 1"));
assert.equal((await call(path,"PATCH",{op:"add",tile:bad(x=>x.source.previous=turn("s".repeat(7000)))})).board.tiles.at(-1).source.previous,null);

// Only the parts of that turn that the checks read are kept, so rows cannot come with it.
const odd=await call(path,"PATCH",{op:"add",tile:bad(x=>x.source.previous={question:{rows:[42]},metric:"delay_rate",results:[{rows:[42]}],queries:[{sql:"select 1",rows:[42]}]})});
assert.deepEqual(odd.board.tiles.at(-1).source.previous,{metric:"delay_rate",queries:[{sql:"select 1"}]});
for(const body of [{op:"rename",title:"glpat-abcdef"},{op:["add"]},{op:["rename"],title:"x"}])assert.equal((await call(path,"PATCH",body)).status,400);
assert.equal((await call("/boards","POST",{title:"sk-or-v1-"+"abcdef12".repeat(3)})).status,400);
assert.ok((await call(path)).board.tiles.every(t=>t?.id));

// The owner can take over the new definition of a catalog question only.
const now={delay_rate:{...definitions.delay_rate,description:"New"}}, monthly=(await call(path)).board.tiles.find(t=>t.source.kind==="plan");
assert.equal((await call(path,"PATCH",{op:"accept",id:monthly.id,definitions:now})).board.tiles.find(t=>t.id===monthly.id).definitions.delay_rate.description,"New");
assert.equal((await call(path,"PATCH",{op:"accept",id:first,definitions:now})).status,400);

// Limits, and a deleted board that a late edit cannot bring back.
const full=await call("/boards","POST",{title:"Full"}), at="/boards/"+full.board.id;
const many=await Promise.all(Array.from({length:26},()=>call(at,"PATCH",{op:"add",tile:plan()})));
assert.deepEqual([many.filter(x=>x.status===200).length,many.filter(x=>x.status===400).length],[24,2]);
const [gone,late]=await Promise.all([call(at,"DELETE",{}),call(at,"PATCH",{op:"rename",title:"Late"})]);
assert.equal(gone.status,200);
assert.ok([200,404].includes(late.status));
for(const [method,body] of [["GET"],["PATCH",{op:"rename",title:"Back"}],["PATCH",{op:"add",tile:plan()}]])assert.equal((await call(at,method,body)).status,404);
assert.deepEqual((await call("/boards")).boards.map(b=>b.id),[id]);
for(let i=1;i<30;i++)assert.equal((await call("/boards","POST",{title:"Board "+i})).status,200);
assert.equal((await call("/boards","POST",{title:"One more"})).status,400);
for(const body of ["{",{op:"constructor"},{op:"add"},{op:"rename",title:" "},{op:"rename",title:"x".repeat(81)}])assert.equal((await call(path,"PATCH",body)).status,400);

assert.equal(asked.length,later,"No board has asked the AI");
console.log("Boards passed: owner only, "+added.length+" edits at once, undo, order, checks, changed definitions, limits and no AI");
process.exit(0);
