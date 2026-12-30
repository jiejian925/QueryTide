/*
 * What the page says about an answer, from the real replicas. cloud/verify.mjs owns the rows themselves.
 * Source of each rule: the approved interface. The number, the sentence and the wave agree with the counts, a small sample
 * is named, a next step keeps its month or airport, and an answer that differs from its question is hollow and stays off a board.
 */
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {buildSync} from "../web/node_modules/esbuild/lib/main.js";
import worker from "../dist/server/index.js";

globalThis.fetch=async path=>path==="/account"?Response.json({}):path.startsWith("/state/")?Response.json(null)
  :new Response(readFileSync("hosted"+path),{headers:{"Content-Type":path.endsWith(".wasm")?"application/wasm":"application/octet-stream"}});
const page=buildSync({stdin:{contents:`import {renderToStaticMarkup} from "react-dom/server";import {createElement as h} from "react";
import {Answer} from "./answer";import {Ask,ModelMenu} from "./frame";export {failure,offersDeepSeek} from "./model";export {requestPlan} from "./plan";import {AddToBoard} from "./board";export {asking,identity} from "./boards";export {join,titleOf} from "./chats";export * from "./view";export {cloud,query,days} from "./browser";
const board={list:[],runs:{},has:()=>false,old:()=>false,add(){}};
export const box=(model)=>renderToStaticMarkup(h(Ask,{placeholder:"Ask",examples:[],busy:false,text:"",model}));
export const menu=(value,states)=>renderToStaticMarkup(h(ModelMenu,{value,states,open:true,set(){},toggle(){}}));
export const html=(a,more)=>renderToStaticMarkup(h(Answer,{a,tray:item=>h(AddToBoard,{board,item}),...more}));`,resolveDir:"web",loader:"tsx"},
  bundle:true,write:false,format:"esm",platform:"browser",jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'}}).outputFiles[0].text;
const v=await import("data:text/javascript;base64,"+Buffer.from(page).toString("base64"));
const flights=await v.cloud.catalog("flights"), racing=await v.cloud.catalog("racing");
const year={start:"2013-01-01",end_exclusive:"2014-01-01"}, delay={metric:"delay_rate",group_by:"month",filter_value:null,...year};

// The same words and SQL with other values are another answer, and a withdrawn measure is named.
const saved=parameters=>v.identity("flights",{kind:"sql",question:"And there?",show:0,queries:[{sql:"select ?",parameters}]});
assert.notEqual(saved(["JFK"]),saved(["LGA"]));
assert.equal(saved(["JFK"]),saved(["JFK"]));
// A question asked again is known by its words and the turn before it, whatever its new SQL is.
const turn=(sql,parameters)=>v.asking("flights",{kind:"sql",question:"And there?",show:0,previous:{queries:[{sql:"select ?",parameters}]},queries:[{sql}]});
assert.equal(turn("select 1",["JFK"]),turn("select 2",["JFK"]));
assert.notEqual(turn("select 1",["JFK"]),turn("select 1",["LGA"]));
await assert.rejects(v.cloud.run("",{dataset:"flights",title:"Gone",definitions:{},source:{kind:"plan",plan:{...delay,metric:"old_rate"}}}),/The definition of old rate was withdrawn/);

// The number is the highest month, and the line across the chart is the rate of the whole year from its counts.
const months=await v.query(flights,delay), view=v.catalogView(months);
assert.deepEqual([view.num,view.head,view.body],["33.55%","December had the highest delay rate.","9,064 of 27,020 recorded arrivals were at least 15 minutes late."]);
assert.equal(v.fmt("delay_rate",view.avg),"24.47%");
assert.equal(v.catalogView(await v.query(flights,{...delay,metric:"arrivals"})).avg,undefined,"A count has no average line");

// The daily counts add up to the totals of the year, with and without an airport.
const days=await v.days(flights,delay), wave=v.dailyWave(flights,"delay_rate",days);
assert.deepEqual(v.totals(flights,delay,days),{arrivals:327346,delayed:80100,delay_rate:80100/327346});
assert.equal(wave.unit,"day");
assert.ok(Math.abs(wave.avg-80100/327346)<1e-12);
const jfk={...delay,filter_value:"JFK"}, atJfk=await v.query(flights,{...jfk,metric:"arrivals"});
assert.equal(v.totals(flights,jfk,await v.days(flights,jfk)).arrivals,atJfk.rows.reduce((s,r)=>s+r.arrivals,0));
const races={metric:"podium_rate",group_by:"season",filter_value:null,start:"1950-01-01",end_exclusive:"2027-01-01"};
const seasons=v.dailyWave(racing,"podium_rate",await v.days(racing,races)), entries=(await v.query(racing,races)).rows;
assert.equal(seasons.unit,"season");
assert.deepEqual(seasons.points.map(p=>[p.from.slice(0,4),p.n]),entries.map(r=>[r.bucket,r.entries]));

// Few records, and the answer says what that means.
const few=v.catalogView(await v.query(racing,{...races,group_by:"constructor",start:"2024-01-01",end_exclusive:"2025-01-01"}));
assert.ok(few.rows.find(r=>r.key===few.peak).n<100);
assert.match(few.body,/With so few records, the rate can swing widely\.$/);
assert.doesNotMatch(view.body,/swing/);

// A next step stays inside its month or airport.
const december=v.drills(flights,delay,"2013-12-01");
assert.deepEqual(december[0],{by:"origin",plan:{...delay,group_by:"origin",start:"2013-12-01"}});
assert.ok(december.every(d=>d.by!=="month"));
assert.equal(v.drills(flights,{...delay,start:"2013-12-10"},"2013-12-01")[0].plan.start,"2013-12-10","A part of a month stays a part");
assert.deepEqual(v.drills(flights,{...delay,group_by:"origin"},"JFK")[0].plan,{...jfk,group_by:"month"});

// A generated answer becomes editable only when the builder returns exactly its rows.
const missing="“JFK” is in your question but not in this query.";
const generated=(rows,more={})=>({title:"Delay rate",rows,fields:["month"],measures:["rate"],metric:"rate",reviewed:{rate:"delay_rate"},filters:[],chart:"line",sql:"",parameters:[],
  receipt:[{label:"Measure",text:"delay rate",by:"code"},{label:"Period",text:"all dates",by:"code"}],...more});
const rows=months.rows.map(r=>({month:+r.bucket.slice(5,7),rate:r.delay_rate}));
assert.deepEqual((await v.matching(flights,generated(rows),v.query)).plan,delay);
assert.equal(await v.matching(flights,generated(rows.map((r,i)=>i?r:{...r,rate:r.rate+0.0001})),v.query),undefined);
assert.deepEqual(v.correction(flights,delay,[missing]),{label:"Limit to JFK",plan:jfk});
for(const other of ["Your question names Tuesday. The query covers all dates.","QueryTide could not compare this query with your question."])
  assert.equal(v.correction(flights,delay,[missing,other]),undefined,"Half a correction is not offered");

// The mismatch is named, its number and marks are hollow, and only that result is kept off a board.
const answer=(...results)=>({question:"What was the delay rate by month at JFK?",dataset:"flights",results});
const warned=v.html(answer(generated(rows,{warning:[missing]}))), calm=v.html(answer(generated(rows)));
assert.ok(warned.includes(missing)&&warned.includes("data-hollow")&&warned.includes("Differs from your question"));
assert.match(warned,/<button[^>]*disabled=""[^>]*>Resolve the check to add/);
assert.ok(warned.includes("This answer may not match your question. Reword the question")&&!calm.includes("Reword the question"),"The way out stands with the button");
assert.ok(calm.indexOf("Add to board")<calm.indexOf("Checked by code"),"The button comes before the receipt");
assert.ok(!calm.includes("data-hollow")&&/<button(?![^>]*disabled)[^>]*>(<svg.*?<\/svg>)?Add to board/.test(calm));
const two=v.html(answer(generated(rows),generated(rows,{title:"Number of flights",warning:[missing]})));
assert.ok(two.includes(missing)&&!two.includes("data-hollow"),"The result that fits its question keeps its number");

// The question box: exactly two models, DeepSeek first and chosen, thinking shown at High with nothing to change it.
const text=html=>html.replace(/<[^>]+>/g," ").replace(/\s+/g," ").trim();
const up={available:true}, both={free:up,deepseek:up}, closed=v.box({value:"deepseek",states:both});
assert.match(closed,/<button[^>]*aria-label="Model: DeepSeek, thinking High"[^>]*aria-expanded="false"/);
assert(!v.box(undefined).includes("Model:"),"The local edition has no model button");
const menu=v.menu("deepseek",both);
assert.equal(text(menu),"DeepSeek High DeepSeek Default Uses paid credit. OpenRouter steps in when it cannot answer. OpenRouter Backup The strongest free model that is not busy. Its host may keep the question and train on it. Thinking High");
assert.deepEqual([...menu.matchAll(/<input[^>]*>/g)].map(([x])=>[/type="radio"/.test(x),x.match(/value="(\w+)"/)[1],/checked/.test(x),/disabled/.test(x)]),
  [[true,"deepseek",true,false],[true,"free",false,false]]);
const reset=new Date(2026,11,29,19).getTime(), used={available:false,reason:"used_up",reset};
const spent=v.menu("free",{free:used,deepseek:up});
assert.match(text(spent),/No free requests left today\. It starts again at 7:00.PM\./);
assert.deepEqual([...spent.matchAll(/<input[^>]*>/g)].map(([x])=>/disabled/.test(x)),[false,true]);

// The receipt names the model that answered, and an answer without AI names none.
const by={model:"free",name:"OpenRouter",level:"High"}, named=v.html({...answer(generated(rows)),answered_by:by});
assert.match(text(named),/Answered by OpenRouter, High thinking/);
assert.match(text(v.html({...answer(generated(rows)),answered_by:{...by,served:"a/one:free"}})),/Answered by OpenRouter \(a\/one:free\), High thinking/);
const stood=/DeepSeek could not answer, so a free model did through OpenRouter\. Its host may keep the question and train on it\./;
assert.match(text(v.html({...answer(generated(rows)),answered_by:{...by,backup:true}})),stood);
assert.doesNotMatch(text(named),stood);
assert(!text(calm).includes("Answered by"));
assert.match(text(v.html({...answer(generated(rows)),answered_by:{...by,model:"deepseek",name:"DeepSeek"},cached:reset})),/Ask DeepSeek again/);
// The wait lists the steps that started, the last one with its reason and its seconds. The local edition keeps its own words.
const at=Date.now(), waits=(...steps)=>text(v.html(undefined,{busy:true,asked:"Which month?",waiting:"deepseek",steps})).replace("Which month? Working through your question… ","");
assert.equal(waits(),"Preparing your answer 0 s");
assert.equal(waits({step:"asking",model:"deepseek",twice:true,at}),"DeepSeek is writing the query 0 s It works on your question twice at once. The first answer that passes the checks is used.");
assert.equal(waits({step:"asking",model:"free",at}),"OpenRouter is writing the query 0 s");
assert.equal(waits({step:"asking",model:"deepseek",twice:true,at:at-9500},{step:"correcting",model:"deepseek",at:at-3200},{step:"running",at}),
  "Asked DeepSeek to write the query 6 s Asked DeepSeek to correct the query 3 s Running the query on the data 0 s");
assert.equal(waits({step:"asking",model:"deepseek",at:at-2000},{step:"backup",reason:"busy",at}),"Asked DeepSeek to write the query 2 s OpenRouter is writing the query 0 s DeepSeek is busy, so the free backup took over.");
assert.equal(waits({step:"asking",model:"free",at},{step:"polishing",at}),"Asked OpenRouter to write the query 0 s Preparing your answer 0 s","A step from a newer server does not break an open page");
assert.match(waits({step:"backup",reason:"key",at}),/DeepSeek is unavailable, so the free backup took over/);
assert.equal(waits({step:"running",at},{step:"repairing",model:"deepseek",at}),"The query did not run 0 s DeepSeek is trying again 0 s The last query could not be used.");
assert.match(text(v.html(undefined,{busy:true,asked:"Which month?"})),/Working through your question/);

// The page reads the steps from any cut of the lines, and a reply that stops early is no answer.
{
  const plain=globalThis.fetch, lines=[{step:"asking",model:"deepseek"},{step:"running"},{status:429,body:{detail:"Médor is busy"}}].map(x=>JSON.stringify(x)+"\n").join("");
  const read=async(bytes,size,type="application/x-ndjson")=>{
    const heard=[];
    globalThis.fetch=async()=>new Response(new ReadableStream({start(c){for(let i=0;i<bytes.length;i+=size)c.enqueue(bytes.slice(i,i+size));c.close()}}),{headers:{"Content-Type":type}});
    try{return [heard,await v.requestPlan({},x=>heard.push(x.step))]}catch(e){return [heard,e.message]}finally{globalThis.fetch=plain}
  };
  const all=new TextEncoder().encode(lines), got=[["asking","running"],{ok:false,body:{detail:"Médor is busy"}}];
  for(const size of [1,7,all.length])assert.deepEqual(await read(all,size),got);
  assert.deepEqual(await read(all.slice(0,-9),5),[["asking","running"],"The connection was lost before the answer arrived. Try again."]);
  assert.deepEqual(await read(new TextEncoder().encode('{"a":1}'),3,"application/json"),[[],{ok:true,body:{a:1}}]);
}

// DeepSeek is offered for the free route alone, and only while a press could reach it.
const account={models:both,quota:{remaining:4}};
assert.equal(v.offersDeepSeek("free",account),true);
for(const [from,a] of [["deepseek",account],[undefined,account],["free",undefined],["free",{...account,models:{free:up,deepseek:{available:true,backup:true}}}],["free",{...account,quota:{remaining:0}}],["free",{...account,quota:{unavailable:true}}],["free",{...account,models:{free:up,deepseek:{available:false,reason:"unavailable"}}}]])
  assert.equal(v.offersDeepSeek(from,a),false,JSON.stringify([from,a]));
assert.equal(v.offersDeepSeek("free",{models:both,quota:{admin:true}}),true);
const offer=/<button[^>]*>Ask DeepSeek<\/button>/;
assert.match(v.html({...answer(generated(rows,{warning:[missing]})),answered_by:by},{deeper(){}}),offer);
assert.doesNotMatch(v.html({...answer(generated(rows)),answered_by:by},{deeper(){}}),offer,"An answer that fits needs no second model");

// A failure names the model, what happens next and whether the question counted. It never blames the database.
const failed=(reason,more)=>{const {title,text}=v.failure({model:"free",reason,detail:"OpenRouter is unavailable. Check OPENROUTER_API_KEY and its spending limit.",sent:true,quota:{remaining:3},...more});return title+" | "+text};
const counted="Your question was sent, so it counts toward your 10.";
assert.match(failed("used_up",{sent:false,reset}),/^OpenRouter has no free requests left today \| It starts again at 7:00.PM\. Your question was not sent and did not use your allowance\.$/);
assert.equal(failed("busy"),"OpenRouter is busy | Try again in a minute. "+counted);
assert.equal(failed("slow"),"OpenRouter took too long | Try again, or ask a simpler question. "+counted);
assert.equal(failed("unavailable"),"OpenRouter is unavailable | Try again later. "+counted);
assert.equal(failed("key",{quota:{admin:true}}),"OpenRouter is unavailable | Its key or spending limit needs attention.");
assert.deepEqual(v.failure({detail:"10 questions used."}),{text:"10 questions used."});
const trouble=v.html(undefined,{msg:"Try again in a minute.",title:"OpenRouter is busy",asked:"Which month?",retry(){},deeper(){}});
assert.match(trouble,offer);
assert.equal(text(trouble),"Which month? OpenRouter is busy Try again in a minute. Ask DeepSeek Edit question");

// Commerce months come from the daily totals alone. These are real rows of that table.
const db=new DatabaseSync(":memory:"), sql=readFileSync("cloud/migrations/0002_rollups.sql","utf8");
db.exec(sql.match(/CREATE TABLE qt_rollup.*?;/s)[0]+sql.match(/CREATE TABLE rollup_order_day.*?;/s)[0]+"INSERT INTO qt_rollup VALUES(1,1)");
for(const row of [["1997-01-01","JAPAN","ASIA",1438388.4939,604940.45,1097,53,28,10],["1997-01-02","JAPAN","ASIA",1307100.7753,507915.13,969,38,27,11],
  ["1997-02-01","JAPAN","ASIA",2560210.5707,851461.92,1857,69,41,13],["1997-01-01","FRANCE","EUROPE",2200854.4468,836358.85,1621,66,37,17],
  ["1998-08-01","JAPAN","ASIA",826537.3666,311990.32,592,29,17,9]])db.prepare("INSERT INTO rollup_order_day VALUES("+row.map(()=>"?")+")").run(...row);
const env={BUCKET:{get:async()=>null},DB:{prepare:q=>({bind:(...a)=>({all:async()=>({results:db.prepare(q).all(...a)})})})}};
const get=async (path,more)=>{const r=await worker.fetch(new Request("https://test.invalid"+path),{...env,...more});return [r.status,await r.json()]};
const [,asia]=await get("/months?metric=revenue&field=region&value=ASIA");
assert.deepEqual(asia.points.map(p=>[p.from,p.to,+p.v.toFixed(2),p.n]),[["1997-01-01","1997-02-01",2745489.27,91],["1997-02-01","1997-03-01",2560210.57,69]],"The data ends inside August 1998, so that month is left out");
assert.equal((await get("/months?metric=revenue"))[1].points[0].n,157);
assert.equal((await get("/months?metric=sum(1)"))[0],400);
assert.equal((await get("/months?metric=revenue&field=region&value=x'%20or%201=1"))[0],400);

// A board tile reads its answer the way the answer window does, and a changed definition is named with both texts.
const tile=v.reading({a:{...answer(generated(rows))},c:flights,index:0,metric:"rate",match:await v.matching(flights,generated(rows),v.query)});
assert.deepEqual([tile.num,tile.head,tile.body],[view.num,view.head,view.body]);
const kept=v.definitionsOf(flights,"delay_rate");
assert.deepEqual(Object.keys(kept),["delay_rate","delayed","arrivals"],"A rate depends on both of its counts");
const now={...kept.delay_rate,description:"At least 30 minutes late."}, changed=[{metric:"delay_rate",was:kept.delay_rate,now}];
assert.deepEqual(v.differences(changed[0]),[{label:"Meaning",was:kept.delay_rate.description,now:now.description}]);
const moved=v.html({...months,question:"Delay rate",changed},{c:flights});
assert.ok(moved.includes("data-hollow")&&moved.includes("Definition changed")&&!moved.includes("Differs from your question")&&moved.includes(now.description));
assert.match(moved,/<button[^>]*disabled=""[^>]*>Resolve the check to add/);
{
// A chat keeps its questions in the order they were asked, and each knows the answer it follows.
const said=(question,previous,more)=>({question,previous,results:[],...more}), chatOf=(...steps)=>steps.reduce((open,[a,how,at])=>v.join(open&&at!==undefined?{...open,at}:open,"flights",a,how),undefined), again={again:true}, step={step:true};
const asks=open=>[open.at,...open.chat.turns.map(t=>t.a.question+(t.after??""))].join();
const one=said("One"), two=said("Two",{n:1}), three=said("Three",{n:2});
assert.equal(asks(chatOf([one],[two],[three])),"2,One,Two0,Three1");
assert.equal(asks(chatOf([one],[two],[said("Three",{n:1}),{},0])),"2,One,Two0,Three0","A follow-up of an earlier answer says which");
const renewed=chatOf([one],[two],[{...two,id:"new"},again]);
assert.deepEqual([asks(renewed),renewed.chat.turns[1].a.id],["1,One,Two0","new"],"The last question asked again keeps its place");
assert.equal(asks(chatOf([one],[two],[three],[{...two,id:"new"},again,1])),"3,One,Two0,Three1,Two0","What later turns were built on stays");
assert.equal(asks(chatOf([one],[two],[said("Two",{n:2})])),"2,One,Two0,Two1","The same words after another answer are another question");
assert.equal(asks(chatOf([one],[one],[one])),"2,One,One0,One1","Only asking again replaces, also where an answer names nothing before it");
const built=(q,question=q)=>({question,plan:{q}});
assert.equal(asks(chatOf([built("A"),step],[built("B"),step],[built("C"),step],[built("B"),step])),"1,A,B0,C1","Words changed back return to their turn");
assert.equal(asks(chatOf([built("A","My question")],[built("B"),step],[built("A"),step])),"0,My question,B0","The question stays in the words of the reader");
assert.equal(v.titleOf(chatOf([said("1997",{question:"Revenue?",clarification:"Which year?"})]).chat),"Revenue?");
}
console.log("Answers, waves, next steps, corrections, hollow marks and Commerce months passed");
process.exit(0);
