/*
 * The answer receipt on its way through the Worker and onto the page. accuracy/run.mjs owns which mismatches are found.
 * Source of each rule: the approved answer receipt. Ask the AI once more on a mismatch, then show the answer with the mismatch
 * named. A failed check never looks like a passed one. Older releases keep working. No table rows go to the AI.
 */
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {buildSync} from "../web/node_modules/esbuild/lib/main.js";
import worker from "../dist/server/index.js";
import {pairs} from "../accuracy/pairs.mjs";
import {validateFiles} from "../web/gitlab.mjs";

const origin="https://test.invalid", admin="admin@example.test", built=JSON.parse(readFileSync("hosted/_models.json"));
const pair=pairs.find(p=>p.kind==="missing"&&p.dataset==="flights");
const query=(sql,more={})=>({title:"Result",sql,parameters:[],fields:[],measures:[pair.measure],...more});
const right=query(pair.right), broken=query(pair.broken);
/** Ask one question. The AI is scripted: each reply is a list of queries, a decision, an HTTP status or an error. */
async function ask(replies,{question=pair.question,release,previous,store=new Map(),dataset=pair.dataset}={}){
  const sent=[];
  globalThis.fetch=async(url,{body})=>{
    sent.push(JSON.parse(body).messages);
    const reply=replies[sent.length-1];
    if(reply===undefined)throw Error("Unexpected AI call "+sent.length);
    if(reply instanceof Error)throw reply;
    if(typeof reply==="number")return new Response("{}",{status:reply});
    return Response.json({choices:[{message:{content:JSON.stringify(Array.isArray(reply)?{action:"query",queries:reply}:reply)}}]});
  };
  const env={ADMIN_EMAIL:admin,TOK_API_KEY:"mock",DB:{prepare:()=>({bind:()=>({all:async()=>({results:[]})})})},BUCKET:{
    get:async key=>key==="models/active"?release&&{etag:"1",json:async()=>release}:store.has(key)?{etag:"1",json:async()=>JSON.parse(store.get(key))}:null,
    put:async(key,body)=>{store.set(key,body);return {}}}};
  const response=await worker.fetch(new Request(origin+"/plan",{method:"POST",headers:{Origin:origin,"X-QueryTide":"studio","oai-authenticated-user-id":"owner","oai-authenticated-user-email":admin},
    body:JSON.stringify({dataset,question,previous,model:"deepseek",twice:false})}),env);
  const body=await response.json();
  assert.equal(response.status,200,body.detail);
  return {body,sent,first:body.decision.queries?.[0],asked:sent.map(m=>JSON.parse(m[1].content))};
}

// The answer that fits needs one call and carries a receipt without a warning.
const plain=await ask([[right]]);
assert.equal(plain.sent.length,1);
assert.equal(plain.first.warning,undefined);
for(const label of ["Measure","Date","Period","Tables"])assert(plain.first.receipt.some(x=>x.label===label&&x.text),label+" is on the receipt");
assert(plain.first.receipt.every(x=>["code","ai"].includes(x.by)));
// The AI reads the tables, keys and metrics, and not the word lists of the checks.
const guidance=JSON.parse(plain.sent[0][0].content.split("\n").at(-1))["schema.yml"];
assert(built.models.flights.yaml.includes("\nscope:")&&!guidance.includes("scope:")&&guidance.includes("\nmetrics:"));

// How to draw the answer is no part of the data, so those words never send a right query back.
for(const words of ["bar chart of the","stacked bar chart of the","100% stacked column chart of the","side-by-side bar chart of the","bar and line chart of the","Pie Chart of the","BAR CHART of the","area graph of the","scatter plot of the","heat map of the","bar, line and area charts of the","bar/line chart of the","stacked bar or line chart of the","3D bar chart of the","dual-axis chart of the","multi-line chart of the","combination chart of the","box and whisker plot of the","heatmap of the","horizontal diagram of the","visualization of the"]){
  const drawn=await ask([[right]],{question:"Create a "+words+" "+pair.question.replace(/^What was the /,"")});
  assert.deepEqual([drawn.sent.length,drawn.first.warning],[1,undefined],words);
}
for(const words of ["as bars","as a bar chart","as a stacked bar","as a pie with percentages","as bars sorted by rate","as bars please","with stacked bars","in horizontal bars","as a stacked area","as a scatter",", bar chart","in a bar and line chart","in bar and line charts","on the bar and line chart"])
  assert.equal((await ask([[right]],{question:pair.question.replace("?","")+" "+words+"?"})).first.warning,undefined,words);
// The same words outside such a phrase may name something in the data, and so may capitals.
for(const [words,named] of [["at each bar","bar"],["in this area","area"],["per box","box"],["for BAR chart","BAR"],["as area managers","area managers"],["for a pie shop","pie shop"],["by area, pie chart","area"],["by sales area, bar chart","sales area"],["per box, bar chart","box"],["in each area or bar chart","area"],["for Bar, line chart","Bar"],["for Bar and line chart please","Bar"],["FOR BAR, LINE CHART","BAR"],["as an area","area"],["as Bar","Bar"],["as Bar over time","Bar"],["by origin, area and bar chart","area"]]){
  const lost=await ask([[right],[right]],{question:pair.question.replace("?","")+" "+words+"?"});
  assert.ok(lost.first.warning?.some(x=>x==="“"+named+"” is in your question but not in this query."),words+": "+lost.first.warning);
}

// A mismatch goes back once, with the reason.
const mended=await ask([[broken],[right]]);
assert.equal(mended.sent.length,2);
assert.equal(mended.first.sql,right.sql);
assert.equal(mended.first.warning,undefined);
assert.deepEqual(Object.keys(mended.asked[1]).sort(),["correction","question"]);
assert.match(mended.asked[1].correction.issue,/is in your question but not in this query/);
assert.deepEqual(mended.asked[1].correction.previous,[broken]);
assert.equal(mended.sent[1][0].content,mended.sent[0][0].content);

// The same mismatch twice is shown with its warning, and so is the first answer when the second try is no use.
const twice=await ask([[broken],[broken]]);
assert.equal(twice.sent.length,2);
assert.equal(twice.first.warning.length,1);
const worse=query("select avg(distance) as "+pair.measure+" from flights where month=2 and origin='LGA'");
for(const [name,second] of Object.entries({"provider down":503,"time-out":new DOMException("The operation timed out","TimeoutError"),"SQL on an unknown table":[query("select avg(x) as "+pair.measure+" from bookings")],"a worse query":[worse]})){
  const kept=await ask([[broken],second]);
  assert.equal(kept.first.sql,broken.sql,name);
  assert.deepEqual(kept.first.warning,twice.first.warning,name);
}
assert.equal((await ask([[broken],{action:"clarify",message:"Which airport?"}])).body.decision.action,"clarify");
// One try after an error and one after a mismatch: three calls at the most.
const both=await ask([[query("select nothing from flights")],[broken],[broken]]);
assert.equal(both.sent.length,3);
assert.equal(both.first.warning.length,1);

// A saved answer keeps its warning.
const store=new Map();
await ask([[broken],[broken]],{store});
const saved=await ask([],{store});
assert(saved.body.cached);
assert.deepEqual(saved.first.warning,twice.first.warning);

// SHIP is a way to ship and "ship" is not, so an answer saved for one must not vouch for the other.
const lines=query("select count(*) as shipments from lineitem where l_receiptdate>='1997-01-01' and l_receiptdate<'1998-01-01'",{measures:["shipments"]});
const bySHIP=query(lines.sql+" and l_shipmode='SHIP'",{measures:["shipments"]});
const shelf={store:new Map(),dataset:"commerce"}, about=way=>"How many "+way+" line items were received in 1997?";
assert.equal((await ask([[lines]],{...shelf,question:about("ship")})).first.warning,undefined);
assert((await ask([],{...shelf,question:"How MANY ship line items were RECEIVED in 1997?"})).body.cached,"Other capitals change nothing");
const respelled=await ask([[bySHIP]],{...shelf,question:about("SHIP")});
assert(!respelled.body.cached);
assert.equal(respelled.first.warning,undefined);

// A follow-up sends the earlier query back as the AI wrote it. The receipt stays with the reader.
const follow=await ask([[right]],{question:"And in April?",previous:{question:pair.question,queries:[{...twice.first}]}});
assert.deepEqual(follow.asked[0].previous.queries,[broken]);

// Releases saved before scopes existed are checked with the scope of this build.
const old={revision:"old",models:structuredClone(built.models)};
for(const m of Object.values(old.models))delete m.scope;
assert.deepEqual((await ask([[broken],[broken]],{release:old})).first.warning,twice.first.warning);
for(const m of Object.values(old.models)){delete m.keys;delete m.metrics}
assert.deepEqual((await ask([[broken],[broken]],{release:old})).first.warning,twice.first.warning);

// Files with keys and no scope come from before metrics had dates. Lateness is still dated by the receipt and not by the order.
const studio=JSON.parse(readFileSync("hosted/_studio.json")), files=studio.files.commerce;
const {yaml:text}=built.models.commerce, early={"schema.yml":text.replace(/\nscope:\n(?:  .*\n)+/,"\n").replace(/^    date: .*\n/gm,""),"skills.md":files["skills.md"],"checks.json":files["checks.json"]};
assert(!early["schema.yml"].includes("date: receipt"));
const keyed={revision:"early",models:{...structuredClone(built.models),commerce:validateFiles("commerce",early,{...studio,files:{commerce:early}})}};
const late=(from,day)=>query(`select avg(l.l_receiptdate>l.l_commitdate) as late_rate from ${from} where ${day}>='1997-01-01' and ${day}<'1998-01-01'`,{measures:["late_rate"]});
const lateness={release:keyed,dataset:"commerce",question:"What was the late rate in 1997?"};
assert.equal((await ask([[late("lineitem l","l.l_receiptdate")]],lateness)).first.warning,undefined);
const ordered=late("lineitem l join orders o on o.o_orderkey=l.l_orderkey","o.o_orderdate");
assert.match((await ask([[ordered],[ordered]],lateness)).first.warning.join(" "),/receipt date/);

// When the comparison itself fails, the answer says so.
const unreadable={revision:"new",models:structuredClone(built.models)};
unreadable.models.flights.scope.words={flights:5};
const failure=console.warn;
console.warn=()=>{};
assert.deepEqual((await ask([[right]],{release:unreadable})).first.warning,["QueryTide could not compare this query with your question."]);
console.warn=failure;

// The page names the mismatch, and a reviewed formula alone no longer looks like an approval.
const page=buildSync({stdin:{contents:`import {renderToStaticMarkup as html} from "react-dom/server";import {createElement as h} from "react";import {Answer} from "./answer";
export const show=a=>[html(h(Answer,{a}))].flatMap(x=>[x,x]).map((x,i)=>i%2?x:x.replace(/<svg.*?<\\/svg>/g,"").replace(/<[^>]+>/g," ").replace(/\\s+/g," "))`,resolveDir:"web",loader:"tsx"},
  bundle:true,write:false,format:"esm",platform:"browser",jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'}}).outputFiles[0].text;
const {show}=await import("data:text/javascript;base64,"+Buffer.from(page).toString("base64"));
const answer=x=>({question:pair.question,dataset:"flights",results:[{...x,rows:[{[pair.measure]:0.25}],filters:[],metric:pair.measure,chart:"table",elapsed:1}]});
const [warned,warnedHtml]=show(answer({...twice.first,reviewed:{[pair.measure]:true}})), [calm]=show(answer(plain.first));
assert(warned.includes("Check this answer")&&warned.includes(twice.first.warning[0]));
assert(!calm.includes("Check this answer"));
assert(warned.includes("Checked by code")&&warned.includes("Chosen by the AI"));
// The badge was an icon and a chip over the result. The receipt still says which formula a measure uses.
assert(!/badge-check|· reviewed formula/i.test(warnedHtml));
console.log("Receipt, one retry, warnings, saved answers, follow-ups and older releases passed");
// The page renderer keeps a message port open, which would hold this process.
process.exit(0);
