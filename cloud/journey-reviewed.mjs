/*
 * A wrong answer as people meet it, in the built site: a visitor flags it, the owner corrects it and sends it to GitLab,
 * and after release everyone gets the reviewed answer. It needs Edge or Chrome, so it is not part of cloud/test.sh.
 * GitLab and the AI are stand-ins. Set PICTURES to a folder to keep pictures of the pages.
 */
import assert from "node:assert/strict";
import {once} from "node:events";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import {reviewedCases} from "../web/reviewed.mjs";
import {launch} from "./browser.mjs";
import {asked,owner,replies,serve} from "./journey-site.mjs";

const bundle=JSON.parse(fs.readFileSync("hosted/_studio.json","utf8")), token=crypto.randomUUID(), commits=[];
const site=await serve(), {env}=site, bucket=env.BUCKET, providers=globalThis.fetch;
env.STUDIO_KEY=btoa(crypto.randomUUID().slice(0,32));
globalThis.fetch=async(url,o)=>{
  const {host,pathname}=new URL(url);
  if(host!=="gitlab.com")return providers(url,o);
  const at=decodeURIComponent(pathname);
  if(at.endsWith("/self"))return Response.json({name:"studio",active:true,scopes:["api"]});
  if(at.endsWith("/90796439"))return Response.json({id:90796439,default_branch:"main"});
  if(at.endsWith("/branches/main"))return Response.json({protected:true,commit:{id:bundle.revision}});
  if(at.endsWith("/pipelines"))return Response.json([{sha:bundle.revision,id:bundle.pipeline,status:"success"}]);
  if(at.endsWith("/jobs"))return Response.json(["schema_contracts","querytide_model"].map(name=>({name,status:"success"})));
  if(at.endsWith("/commits")){commits.push(JSON.parse(o.body));return Response.json({id:"abc"})}
  if(at.endsWith("/merge_requests"))return Response.json({iid:6+commits.length,web_url:"https://gitlab.com/x/-/merge_requests/"+(6+commits.length)});
  throw Error("Unexpected address "+url);
};
// Its own request, because the page's fetch above is the site's way out.
const connect=http.request(site.url+"/admin/gitlab",{method:"POST",headers:{...owner,Origin:site.url,"X-QueryTide":"studio"}});
connect.end(JSON.stringify({action:"connect",db:"flights",token}));
assert.equal((await once(connect,"response"))[0].statusCode,200);

const flights="What was the average departure delay at JFK?", regions="What was the revenue of each region in 1997?";
const average=where=>"select avg(flights.dep_delay) as average_delay from flights"+where;
replies[flights]=[{title:"Average departure delay",sql:average(" where flights.origin='LGA'"),parameters:[],fields:[],measures:["average_delay"],chart:"table"}];
const browser=await launch(), pictures=process.env.PICTURES, passed=x=>console.log("passed",x);
/** The page, and at 320 pixels too. Nothing may be wider than the screen. */
async function look(page,name){
  for(const [width,phone] of [[1440,false],[320,true]]){
    await page.size(width,phone?640:900,phone);
    const wide=await page.evaluate(()=>[...document.querySelectorAll("body *")].filter(x=>!x.closest(".scroll,pre,.models,#more,svg")&&x.getBoundingClientRect().right>document.documentElement.clientWidth+1).map(x=>x.outerHTML.slice(0,80)));
    assert.deepEqual(wide,[],name+" is too wide at "+width);
    if(pictures)await page.picture(path.join(pictures,name+"-"+width+".png"));
  }
  await page.size(1440,900);
}
const ask=async(page,question)=>{
  await page.type("#question",question);
  await page.key("Enter");
  await page.see(q=>document.querySelector(".answer .asked")?.textContent===q||[...document.querySelectorAll(".flag")].length&&!document.querySelector(".message"),question);
};
const number=page=>page.evaluate(()=>document.querySelector(".says .num")?.textContent);
const press=(page,text)=>page.click(".queue button",text);
/** Release what the last merge request would put on main. */
async function release(db){
  const models=JSON.parse(fs.readFileSync("hosted/_models.json","utf8"));
  models.models[db].reviewed=reviewedCases(JSON.parse(commits.at(-1).actions[0].content));
  models.revision=crypto.randomUUID().replaceAll("-","");
  await bucket.put("models/active",JSON.stringify(models));
  // The queue reads the main branch, which has the same change.
  const main=structuredClone(bundle);
  main.models[db].reviewed=models.models[db].reviewed;
  main.files[db]["checks.json"]=commits.at(-1).actions[0].content;
  await bucket.put("models/stage",JSON.stringify(main));
}
try{
  const visitor=await browser.visitor(), me=await browser.visitor({headers:owner});
  const page=await visitor.page(site.url+"/?dataset=flights");
  await page.see(()=>document.querySelector(".says h1"));
  assert.equal(await page.evaluate(()=>!!document.querySelector(".flag")),false,"A saved example cannot be flagged");
  await ask(page,flights);
  const wrong=await number(page);
  await page.click(".flag");
  await page.see(()=>document.querySelector("dialog[open] fieldset"));
  await look(page,"flag");
  await page.click("dialog button","Send");
  assert.equal(await page.evaluate(()=>!!document.querySelector("dialog [role=status]")),false,"A flag needs a reason");
  await page.click("dialog fieldset label","A filter is missing or not wanted");
  await page.type("dialog textarea","This is LaGuardia");
  await page.click("dialog button","Send");
  await page.see(()=>document.querySelector("dialog h2").textContent==="Thank you");
  await page.click("dialog button","Close");
  await page.see(()=>document.querySelector(".flag").disabled&&document.querySelector(".flag").textContent==="Flagged");
  passed("flag");

  assert.equal(await page.evaluate(()=>{location.hash="review";return new Promise(r=>setTimeout(()=>r(document.querySelector(".queue")?.textContent.includes("Only the site owner")),900))}),true,"A visitor cannot see the queue");
  const desk=await me.page(site.url+"/?dataset=flights");
  await desk.see(()=>[...document.querySelectorAll("#more a")].some(x=>x.textContent==="Flagged answers (1)"));
  await desk.click(".more > button");
  await desk.click("#more a","Flagged answers (1)");
  await desk.see(()=>document.querySelector(".queue .option"));
  await look(desk,"queue");
  await desk.click(".queue .option");
  await desk.see(()=>document.querySelector(".queue li")?.textContent.includes("This is LaGuardia"));
  // Unchanged, the test has nothing to catch. Changed, it must fail with the flagged query.
  await press(desk,"Compare results");
  await desk.see(()=>document.querySelector(".queue form [role=status]")?.textContent.includes("You kept the query"));
  await desk.type(".queue textarea.code",average(" where flights.origin='JFK'"));
  await desk.see(()=>!document.querySelector(".queue form [role=status]"));
  await desk.type(".queue textarea:not(.code)","Average delay of departures from JFK");
  await press(desk,"Compare results");
  await desk.see(()=>/1 row differs.*fails with the flagged query/.test(document.querySelector(".queue form [role=status]")?.textContent));
  await look(desk,"correction");
  await press(desk,"Send to GitLab");
  await desk.see(()=>document.querySelector(".queue a[href$='/7']"));
  const added=JSON.parse(commits[0].actions[0].content).at(-1);
  assert.deepEqual([added.question,added.reference,added.wrong,added.review.variants],[flights,average(" where flights.origin='JFK'"),average(" where flights.origin='LGA'"),["Average delay of departures from JFK"]]);
  assert.ok(added.full.length===1&&added.expected.length===1);
  await desk.click(".queue .sent .option");
  await desk.see(()=>document.querySelector(".queue textarea.code")?.value.includes("JFK"));
  passed("correct and send");

  await release("flights");
  const before=asked.length;
  await page.goto(site.url+"/?dataset=flights");
  await page.see(()=>document.querySelector(".says h1"));
  for(const q of [flights.toUpperCase(),"average delay of departures from JFK"]){
    await ask(page,q);
    await page.see(()=>/Reviewed on .*No AI question was used/.test(document.querySelector(".receipt").textContent));
    assert.notEqual(await number(page),wrong);
  }
  await look(page,"reviewed");
  // With the AI off the reviewed answer still comes, and another question says how to go on.
  await page.click(".more > button");
  await page.click("#more button","AI questions");
  await page.click("dialog button","Only explore");
  await ask(page,flights);
  await page.see(()=>/Reviewed on/.test(document.querySelector(".receipt")?.textContent));
  await page.type("#question",flights.replace("JFK","EWR"));
  await page.key("Enter");
  await page.see(()=>document.querySelector(".message p:not(.asked)")?.textContent.startsWith("Choose an example"));
  assert.equal(asked.length,before,"A reviewed answer calls no AI");
  await desk.goto(site.url+"/?dataset=flights#review");
  await desk.see(()=>document.querySelector(".queue")?.textContent.includes("No flagged answers are waiting")&&!document.querySelector(".queue .sent"));
  // Someone who asks again gets a new answer from the AI.
  await page.goto(site.url+"/?dataset=flights");
  await page.see(()=>document.querySelector(".says h1"));
  await ask(page,flights);
  await page.see(()=>/Reviewed on/.test(document.querySelector(".receipt")?.textContent));
  await page.click(".receipt button","Ask again");
  await page.see(()=>/Answered by/.test(document.querySelector(".receipt")?.textContent));
  assert.ok(asked.length>before);
  passed("reviewed answer");

  // Flagged under its other wording, the reviewed answer opens with its own question and wordings, and can be sent.
  const other="Average delay of departures from JFK";
  await page.goto(site.url+"/?dataset=flights");
  await page.see(()=>document.querySelector(".says h1"));
  await ask(page,other);
  await page.see(()=>/Reviewed on/.test(document.querySelector(".receipt")?.textContent));
  await page.click(".flag");
  await page.click("dialog fieldset label","Something else");
  await page.click("dialog button","Send");
  await page.see(()=>document.querySelector("dialog h2").textContent==="Thank you");
  await desk.goto(site.url+"/?dataset=flights#review");
  await desk.click(".queue .option");
  await desk.see(q=>document.querySelector(".queue")?.textContent.includes("Asked as “"+q+"”"),other);
  assert.deepEqual(await desk.evaluate(()=>[document.querySelector(".queue h1").textContent,...[...document.querySelectorAll(".queue form > fieldset > label :is(input,textarea)")].map(x=>x.value)]),[flights,flights,other]);
  await look(desk,"other-wording");
  await desk.type(".queue textarea.code",average(" where flights.origin='JFK' and flights.dep_delay>0"));
  await press(desk,"Compare results");
  await desk.see(()=>/1 row differs/.test(document.querySelector(".queue form [role=status]")?.textContent));
  await press(desk,"Send to GitLab");
  await desk.see(()=>document.querySelector(".queue a[href$='/8']"));
  const [first,second]=commits.map(c=>JSON.parse(c.actions[0].content));
  assert.deepEqual([second.length,second.at(-1).question,second.at(-1).review.variants],[first.length,flights,[other]]);
  passed("another wording");

  // Commerce runs in the cloud, so its rows and samples come from there.
  await page.goto(site.url+"/?dataset=commerce");
  await page.see(()=>document.querySelector(".intro"));
  await ask(page,regions);
  await page.click(".flag");
  await page.click("dialog fieldset label","Something else");
  await page.click("dialog button","Send");
  await page.see(()=>document.querySelector("dialog h2").textContent==="Thank you");
  await desk.goto(site.url+"/?dataset=commerce#review");
  await desk.click(".queue .option");
  const sql=await desk.evaluate(()=>new Promise(r=>setTimeout(()=>r(document.querySelector(".queue textarea.code").value),500)));
  await desk.type(".queue textarea.code",sql.replace("1997-01-01","1996-01-01"));
  await press(desk,"Compare results");
  await desk.see(()=>/rows? differ.*fails with the flagged query/.test(document.querySelector(".queue form [role=status]")?.textContent));
  await press(desk,"Send to GitLab");
  await desk.see(()=>document.querySelector(".queue a[href$='/9']"));
  await release("commerce");
  await page.goto(site.url+"/?dataset=commerce");
  await page.see(()=>document.querySelector(".intro"));
  await ask(page,regions);
  await page.see(()=>/Reviewed on/.test(document.querySelector(".receipt").textContent));
  passed("commerce");
  assert.deepEqual([page.problems,desk.problems],[[],[]]);
}finally{
  await browser.close();
  await site.close();
}
