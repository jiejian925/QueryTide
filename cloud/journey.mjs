/*
 * Live boards as people use them: the built site in Edge or Chrome, with real clicks, keys and drags.
 * It needs a browser, so it is not part of cloud/test.sh. Set PICTURES to a folder to keep pictures of the pages.
 * The parts flow, faults, sizes, steps and chats do not depend on each other. `node cloud/journey.mjs flow` runs one, so they can run side by side.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {launch,until,wait} from "./browser.mjs";
import {asked,followed,owner,replies,serve,turns} from "./journey-site.mjs";

const part=process.argv[2];
const parts={flow,faults,sizes,steps,chats};
if(part&&!Object.hasOwn(parts,part))throw Error("Use flow, faults, sizes, steps, chats or nothing for all.");
let site=await serve();
const browser=await launch(), pictures=process.env.PICTURES;
let bucket=site.env.BUCKET;
const picture=async(page,name)=>{if(pictures)await page.picture(path.join(pictures,name+".png"))};
const passed=x=>console.log("passed",x);
const answer=()=>({num:document.querySelector(".says .num")?.textContent||"",head:document.querySelector(".says h1").textContent,body:document.querySelector(".says p")?.textContent||""});
/** Every tile of the open board, once all of them have run. */
const tiles=async page=>{
  await page.see(()=>{const all=[...document.querySelectorAll(".tile")];return all.length&&all.every(t=>t.getAttribute("aria-busy")==="false"&&(t.querySelector(".ran")||t.querySelector(".notice")))});
  return page.evaluate(()=>[...document.querySelectorAll(".tile")].map(t=>({id:t.dataset.tile,title:t.getAttribute("aria-label"),num:t.querySelector(".num")?.textContent||"",
    head:t.querySelector("h2")?.textContent||"",body:t.querySelector("h2+p:not(.ran)")?.textContent||"",draws:!!t.querySelector(".plot,table"),marks:t.querySelectorAll(".plot svg .mk,.plot .bar,.plot circle").length,
    notice:[...t.querySelectorAll(".notice")].map(x=>x.textContent).join(" "),hollow:t.hasAttribute("data-hollow"),span:getComputedStyle(t).gridColumnStart})));
};
const boardOf=()=>JSON.parse([...bucket.items].find(([k,v])=>k.startsWith("boards/")&&!JSON.parse(v.body).deleted)[1].body);
const toast=(page,text)=>page.see(t=>document.querySelector(".toast").textContent.includes(t),text);
async function ask(page,question){
  await page.type("#question",question);
  await page.key("Enter");
  await page.see(q=>document.querySelector(".says h1")&&!document.querySelector(".message")&&document.querySelector(".answer .receipt"),question);
}
async function add(page,form){
  const said=await page.evaluate(answer);
  if(form)await page.click('.target [aria-label="Add as"] button',form);
  await page.click(".tray .add","Add to board");
  await toast(page,"Added to");
  return said;
}
const same=(tile,said,why)=>assert.deepEqual([tile.num,tile.head,tile.body],[said.num,said.head,said.body],why);
const sizesOf=["What was the delay rate for each airline at JFK in July?","What were the delay rate and the number of flights of each airport?","How did the delay rate of each airport compare by month?","What was the revenue of each region in 1997?"];
/** The wait names what is happening, step by step, and leaves when the answer comes. */
async function steps(){
  const me=await browser.visitor({headers:owner}), page=await me.page(site.url+"/?dataset=flights");
  const list=()=>[...document.querySelectorAll(".steps li")].map(x=>x.querySelector("b").textContent+(x.querySelector("p")?" | "+x.querySelector("p").textContent:""));
  const shows=(...want)=>page.see(want=>JSON.stringify([...document.querySelectorAll(".steps li")].map(x=>x.querySelector("b").textContent))===want,JSON.stringify(want));
  const send=async question=>{await page.type("#question",question);await page.key("Enter")};
  await page.see(()=>document.querySelector(".says h1")&&document.querySelector(".tray .add"));
  // The query leaves the airport out, so a second round follows.
  turns.push({wait:1500},{wait:1500},{wait:1500});
  await send("How many flights left JFK each month?");
  await shows("DeepSeek is writing the query");
  assert.match((await page.evaluate(list))[0],/twice at once/);
  await picture(page,"steps-asking");
  await shows("Asked DeepSeek to write the query","DeepSeek is correcting the query");
  await wait(700);
  await picture(page,"steps-correcting");
  await page.see(()=>document.querySelector(".answer .receipt")&&!document.querySelector(".steps"));
  // DeepSeek refuses both calls, so the backup takes over.
  turns.push({wait:600,status:429},{wait:600,status:429},{wait:2000});
  await send("How did the delay rate of each airport compare by month?");
  await shows("Asked DeepSeek to write the query","OpenRouter is writing the query");
  assert.match((await page.evaluate(list))[1],/DeepSeek is busy, so the free backup took over/);
  await wait(700);
  await picture(page,"steps-backup");
  await page.see(()=>document.querySelector(".answer .receipt")&&!document.querySelector(".steps"));
  // A new question starts its own list, on Commerce and on a phone too.
  await page.size(390,844,true);
  await page.goto(site.url+"/?dataset=commerce");
  await page.see(()=>document.querySelector("#question")&&document.querySelector(".tabs"));
  turns.push({wait:1500},{wait:1500});
  await until(()=>page.evaluate(()=>!document.querySelector("#question").disabled),"the box is ready");
  await wait(400);
  await send("What was the revenue of each region in 1997?");
  await shows("DeepSeek is writing the query");
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"The steps fit a phone");
  await wait(500);
  await picture(page,"steps-phone");
  await page.see(()=>document.querySelector(".answer .receipt")&&!document.querySelector(".steps"));
  assert.deepEqual(page.problems,[]);
  passed("working-steps");
}
/** A first question and its follow-ups stay together: on the page, in the history and after a reload. */
async function chats(){
  const me=await browser.visitor({headers:owner}), page=await me.page(site.url+"/?dataset=flights");
  const ready=()=>page.see(()=>document.querySelector(".says h1")&&document.querySelector(".tray .add"));
  const rows=()=>page.evaluate(()=>[...document.querySelectorAll(".chat li")].map(x=>x.querySelector(".said").firstChild.textContent+(x.querySelector("[aria-current]")?" *":"")));
  const history=async()=>{
    await page.click(".more > button");
    await page.click("#more button","History");
    await page.see(()=>document.querySelector("dialog h2")?.textContent==="History");
    await wait(200);
    return page.evaluate(()=>[...document.querySelectorAll(".past")].map(x=>[x.querySelector("b").textContent,...[...x.querySelectorAll("span")].map(y=>y.textContent)]));
  };
  const close=()=>page.click("dialog button","Close");
  const box=()=>page.evaluate(()=>document.querySelector("#question").placeholder);
  const late="avg(flights.arr_delay >= 15) as delay_rate", top=n=>[{title:"Delay rate by destination",sql:`select flights.dest as destination, ${late} from flights group by flights.dest order by delay_rate desc limit ${n}`,parameters:[],fields:["destination"],measures:["delay_rate"],chart:"horizontal"}];
  const first="What is the worst delay rate by destination?", second="Only show the top 10", third="And the top 5", fourth="Now the top 3";
  Object.assign(replies,{[first]:top(100),[second]:top(10),[third]:top(5),[fourth]:top(3)});
  const said=async(question,at)=>{await ask(page,question);await page.see(n=>document.querySelectorAll(".chat li").length===n,at)};
  const before=()=>followed.at(-1)?.queries?.[0].sql.match(/limit (\d+)/)?.[1];

  await ready();
  assert.equal(await box(),"Ask about NYC flights");
  assert.deepEqual(await history(),[],"The answer the page starts with is no question of the reader");
  await close();
  await said(first,0);
  await said(second,2);
  assert.equal(before(),"100","The AI gets the answer that is followed");
  await said(third,3);
  assert.deepEqual(await rows(),[first,second,third+" *"]);
  await picture(page,"chat-desktop");
  // An earlier answer opens in full, and a follow-up then follows that one.
  await page.click(".chat li button");
  await page.see(()=>document.querySelector(".chat li:first-child [aria-current]"));
  assert.equal(await box(),"Ask a follow-up to question 1");
  assert.ok(await page.evaluate(()=>!!document.activeElement.closest(".chat li:first-child")),"The focus stays on the question");
  await said(fourth,4);
  assert.equal(before(),"100");
  assert.equal(await page.evaluate(()=>document.querySelector(".chat li:last-child .said small").textContent),"Follows question 1");
  assert.deepEqual(await history(),[[first,second,third,fourth]],"One entry holds the first question and its follow-ups");
  await picture(page,"chat-history");
  await close();
  // A change to the words of an answer is a step of the same chat, with a way back.
  await page.click(".scope button","Build a question");
  await page.see(()=>document.querySelectorAll(".chat li").length===5&&document.querySelector(".scope .back"));
  await page.click(".scope .back");
  await page.see(()=>document.querySelector(".chat li:nth-child(4) [aria-current]"));

  // A new analysis starts another chat, and so does an example.
  await page.click(".chat button","New analysis");
  await page.see(()=>!document.querySelector(".chat")&&document.querySelector(".says h1"));
  await said(second,0);
  assert.equal(followed.at(-1),undefined,"The first question of a chat follows nothing");
  await page.type("#question","delay");
  await page.click('.asklist [role="option"]');
  await page.see(()=>!document.querySelector(".chat")&&!document.querySelector("#question").value&&document.querySelector(".scope .pick"));
  const all=await history();
  assert.deepEqual([all.length,all[1],all[2].slice(0,2)],[3,[second],[first,second]]);
  await close();

  // The chats outlast a reload, and stay with their dataset, their browser and the page.
  await page.goto(site.url+"/?dataset=flights");
  await ready();
  assert.deepEqual(await history(),all);
  await page.click(".past:nth-of-type(3)");
  await page.see(()=>document.querySelectorAll(".chat li").length===5);
  await page.click(".chat li:nth-child(3) button");
  const calls=asked.length;
  await said(fourth,6);
  assert.deepEqual([before(),asked.length>calls],["5",true],"The chat goes on after a reload");
  assert.ok(![...bucket.items.keys()].some(k=>/chat/.test(k)),"The server keeps no chat");
  const guest=await browser.visitor(), other=await guest.page(site.url+"/?dataset=flights");
  await other.see(()=>document.querySelector(".says h1"));
  await other.click(".more > button");
  await other.click("#more button","History");
  await other.see(()=>document.querySelector("dialog")&&!document.querySelector(".past"));

  // Commerce works the same, also after the AI asked something back.
  await page.goto(site.url+"/?dataset=commerce");
  await page.see(()=>document.querySelector("#question")&&!document.querySelector("#question").disabled&&document.querySelector(".tabs"));
  await wait(400);
  const revenue="What was the revenue of each region in 1997?";
  await page.type("#question","How is business?");
  await page.key("Enter");
  await page.see(()=>document.querySelector(".message p:last-of-type")?.textContent==="Name a measure.");
  await ask(page,revenue);
  replies["Only the first two"]=[{...replies[revenue][0],sql:replies[revenue][0].sql+" limit 2"}];
  await said("Only the first two",2);
  assert.match(await page.evaluate(()=>document.querySelector(".chat li").textContent),/How is business\? Name a measure\./);
  assert.deepEqual(await history(),[["How is business?","Only the first two"]]);
  await page.goto(site.url+"/?dataset=commerce");
  await page.see(()=>document.querySelector(".tabs"));
  assert.equal((await history()).length,1);
  // Two tabs that go on with one chat keep both ways.
  const tab=await me.page(site.url+"/?dataset=commerce");
  await tab.see(()=>!document.querySelector("#question").disabled&&document.querySelector(".tabs"));
  await tab.click(".more > button");
  await tab.click("#more button","History");
  await tab.click(".past");
  await page.click(".past");
  replies["Only the first"]=[{...replies[revenue][0],sql:replies[revenue][0].sql+" limit 1"}];
  await said("Only the first",3);
  await ask(tab,"Only the first two");
  await tab.see(()=>document.querySelectorAll(".chat li").length===3);
  await wait(300);
  assert.deepEqual((await history()).map(x=>x.at(-1)).sort(),["Only the first","Only the first two"]);
  // Clearing takes two presses, also in a hurry, and only this dataset's chats go, in every tab.
  await page.click("dialog button","Clear history");
  await page.see(()=>document.activeElement.textContent==="Keep them");
  await page.key("Enter");
  await page.see(()=>document.activeElement.textContent==="Clear history");
  await page.click("dialog button","Clear history");
  await page.click("dialog button","Delete 2 chats");
  await tab.see(()=>!document.querySelector(".chat")&&document.querySelector(".intro"));
  await page.see(()=>!document.querySelector("dialog"));
  assert.deepEqual(await history(),[]);
  await page.goto(site.url+"/?dataset=commerce");
  await page.see(()=>document.querySelector(".tabs"));
  assert.deepEqual(await history(),[]);
  await page.goto(site.url+"/?dataset=flights");
  await ready();
  assert.equal((await history()).length,3);
  await close();

  // Sizes, in both themes. The list scrolls inside itself.
  await history();
  await page.evaluate(()=>document.querySelector(".past").click());
  await page.see(()=>document.querySelectorAll(".chat li").length===6);
  for(const theme of ["dark","light"])for(const [width,height] of [[1440,900],[800,1024],[390,844],[320,640]]){
    await page.size(width,height,width<700);
    await page.evaluate(theme=>{document.documentElement.dataset.theme=theme},theme);
    await wait(250);
    const found=await page.evaluate(width=>{
      const out=[...document.querySelectorAll(".chat *")].filter(x=>(r=>r.width&&(r.right>width+1||r.left<-1))(x.getBoundingClientRect())).map(x=>x.outerHTML.slice(0,80));
      const low=[...document.querySelectorAll(".chat button")].map(x=>x.getBoundingClientRect().height).filter(h=>h<(width<700?40:32));
      return {out,low,wide:document.documentElement.scrollWidth>width,tall:document.querySelector(".chat").offsetHeight>260};
    },width);
    assert.deepEqual(found,{out:[],low:[],wide:false,tall:false},theme+" "+width);
    await picture(page,["chat",theme,width].join("-"));
  }
  assert.deepEqual(page.problems,[]);

  // A question that overtakes the opening answer leaves a page to come back to. The opening answer is the first of a chat that changes it.
  const hasty=await browser.visitor({headers:owner}), early=await hasty.page();
  await early.call("Page.addScriptToEvaluateOnNewDocument",{source:"{const real=fetch;let held=true;window.fetch=async(u,o)=>{if(held&&String(u).includes('/flights.bin')){held=false;await new Promise(r=>setTimeout(r,2500))}return real(u,o)}}"});
  await early.goto(site.url+"/?dataset=flights");
  await early.see(()=>document.querySelector("#question"));
  await wait(500);
  await ask(early,first);
  await early.click(".answer button","New analysis");
  await early.see(()=>document.querySelector(".scope .pick")&&document.querySelector(".says h1")&&!document.querySelector(".chat"));
  await early.choose("Group by","origin");
  await early.see(()=>document.querySelectorAll(".chat li").length===2&&document.querySelector(".scope .back"));
  await early.click(".scope .back");
  await early.see(()=>document.querySelector(".chat li:first-child [aria-current]"));

  // A browser that refuses to store still keeps the chats of the page, and says so.
  const shut=await browser.visitor({headers:owner}), last=await shut.page();
  await last.call("Page.addScriptToEvaluateOnNewDocument",{source:"indexedDB.open=()=>{throw Error('blocked')}"});
  await last.goto(site.url+"/?dataset=flights");
  await last.see(()=>document.querySelector(".says h1")&&document.querySelector(".tray .add"));
  await ask(last,first);
  await ask(last,second);
  await last.see(()=>document.querySelectorAll(".chat li").length===2);
  await last.click(".more > button");
  await last.click("#more button","History");
  await last.see(()=>document.querySelectorAll(".past").length===1&&document.querySelector("dialog").textContent.includes("This browser does not store new chats"));
  await last.click("dialog button","Clear history");
  await last.click("dialog button","Delete 1 chat");
  await last.see(()=>!document.querySelector("dialog")&&!document.querySelector(".chat"));
  assert.deepEqual(last.problems,[]);
  passed("chats");
}
async function flow(){
  // mixed-board: answers, charts and both, from different questions and datasets, straight from the answer window.
  const me=await browser.visitor({headers:owner}), page=await me.page(site.url+"/?dataset=flights"), said={};
  await page.see(()=>document.querySelector(".says h1")&&document.querySelector(".tray .add"));
  assert.ok(await page.evaluate(()=>!document.querySelector(".board")),"The site opens on the answer");
  said.example=await add(page,"Both");
  await page.see(()=>document.querySelector(".tray .add").textContent==="On your board");
  await ask(page,"What were the delay rate and the number of flights of each airport?");
  said.rate=await add(page,"Chart");
  await page.click(".results button","Flights by airport");
  await page.see(()=>document.querySelector(".says h1").textContent.includes("flights"));
  said.count=await add(page,"Answer");
  await ask(page,"How did the delay rate of each airport compare by month?");
  said.compare=await add(page,"Both");
  await picture(page,"answer-desktop");
  await ask(page,"How many flights left JFK each month?");
  assert.deepEqual(await page.evaluate(()=>{const b=document.querySelector(".tray .add");return [b.textContent,b.disabled]}),["Resolve the check to add",true]);
  await page.goto(site.url+"/?dataset=racing");
  await page.see(()=>document.querySelector(".tray .mini"));
  await ask(page,"How many races did each driver win in 2024?");
  said.wins=await add(page,"Both");
  await page.goto(site.url+"/?dataset=commerce");
  await page.see(()=>!document.querySelector("#question").closest("form").querySelector("[type=submit]")?.title&&document.querySelector(".tabs"));
  await ask(page,"What was the revenue of each region in 1997?");
  said.revenue=await add(page,"Both");
  await page.click(".tray .mini");
  let all=await tiles(page);
  assert.equal(all.length,6);
  same(all[0],said.example);
  assert.deepEqual([all[1].num,all[1].head,all[1].draws],["","",true],"A chart tile has no words");
  same(all[2],said.count);
  assert.ok(!all[2].draws,"An answer tile has no chart");
  same(all[3],said.compare);
  same(all[4],said.wins);
  same(all[5],said.revenue);
  assert.equal(await page.evaluate(id=>[...document.querySelectorAll(`[data-tile="${id}"] svg text[text-anchor=middle]`)].map(x=>x.textContent).join(),all[3].id),"1,2,3,4,5,6,7,8,9,10,11,12","Months are in order");
  assert.ok([0,1,3,4,5].every(i=>all[i].marks>1),"Every chart has marks");
  assert.deepEqual(page.problems,[]);
  await picture(page,"board-desktop");
  passed("mixed-board");

  // arrange, by pointer and by keyboard.
  await page.click(".board button","Arrange");
  const ids=()=>page.evaluate(()=>[...document.querySelectorAll(".tile")].map(t=>t.dataset.tile));
  const kept=want=>until(()=>JSON.stringify(boardOf().tiles.map(t=>t.id))===JSON.stringify(want),"the server keeps the order");
  const start=await ids(), [a,b,c,d,e,f]=start, on=(id,label)=>`[data-tile="${id}"] [aria-label="${label}"]`;
  await page.drag(`[data-tile="${a}"]`,`[data-tile="${c}"]`);
  assert.deepEqual(await ids(),[b,c,a,d,e,f]);
  await kept([b,c,a,d,e,f]);
  await page.click(on(b,"Move later"));
  await wait(80);
  await page.key("Enter");
  assert.deepEqual(await ids(),[c,a,b,d,e,f],"The next press moves the same tile again");
  await kept([c,a,b,d,e,f]);
  await page.click(on(d,"Width: half. Change to two thirds"));
  await page.click(`[data-tile="${e}"] [aria-label="Show as"] button`,"Chart");
  await until(()=>{const t=boardOf().tiles;return t.find(x=>x.id===d).w===4&&t.find(x=>x.id===e).form==="chart"},"the size and form are kept");
  assert.equal(boardOf().tiles.filter(t=>t.w!==3||t.id===e).length,2,"Only the chosen tiles changed");
  await page.click(on(b,"Remove"));
  assert.deepEqual(await ids(),[c,a,d,e,f],"The other tile of the same answer stays");
  await wait(80);
  assert.equal(await page.evaluate(()=>document.activeElement.closest(".tile")?.dataset.tile),d,"The next tile has the focus");
  await toast(page,"Removed from");
  await page.click(".toast button","Undo");
  await until(async()=>JSON.stringify(await ids())===JSON.stringify([c,a,b,d,e,f]),"undo puts it back where it was");
  await picture(page,"arrange-desktop");
  await page.click(".board button","Done");
  const address=await page.evaluate(()=>location.href);
  await page.goto(address);
  all=await tiles(page);
  assert.deepEqual(all.map(t=>t.id),[c,a,b,d,e,f]);
  assert.deepEqual([all[3].span,all[4].head],["span 4",""]);
  passed("arrange");

  // share: a new browser without a sign-in sees the same board and no way to change it.
  await page.evaluate(()=>{navigator.clipboard.writeText=async t=>{window.copied=t}});
  await page.click(".board button","Copy link");
  await toast(page,"Link copied");
  const link=await page.evaluate(()=>window.copied);
  assert.match(link,/\?board=[a-f0-9]{32}$/);
  const guest=await browser.visitor(), view=await guest.page(link), seen=await tiles(view);
  assert.deepEqual(seen,all,"The same tiles, order and numbers");
  assert.deepEqual(await view.evaluate(()=>[...document.querySelectorAll(".board .row button,.edit,.board select")].map(x=>x.textContent)),["Refresh","Copy link"]);
  assert.equal(await view.evaluate(async id=>(await fetch("/boards/"+id,{method:"PATCH",headers:{"X-QueryTide":"studio"},body:JSON.stringify({op:"rename",title:"Mine"})})).status,boardOf().id),403);
  assert.equal(boardOf().title,"Board 1");
  // A tile opens in full on the page of its own dataset, with the same words.
  await view.click(`[data-tile="${f}"] .q`);
  await view.see(()=>location.search.includes("dataset=commerce")&&document.querySelector(".says h1"));
  assert.deepEqual(await view.evaluate(answer),said.revenue);
  assert.ok(await view.evaluate(()=>!document.querySelector(".tray")),"A visitor is not offered a board to add to");
  passed("share");

  // refresh-no-ai: every tile runs again when asked, when reopened and after ten minutes, and the AI hears nothing.
  const calls=asked.length, runs=()=>page.requests.filter(r=>r.url.includes("/run/")).length;
  const generated=boardOf().tiles.filter(t=>t.source.kind==="sql").length;
  let count=runs();
  await page.click(".board button","Refresh");
  await until(()=>runs()===count+generated,"each saved query runs again");
  await tiles(page);
  await page.evaluate(()=>{const real=Date.now;Date.now=()=>real()+11*60*1000;document.dispatchEvent(new Event("visibilitychange"))});
  await until(()=>runs()===count+2*generated,"an open board refreshes itself");
  await tiles(page);
  await page.goto(address);
  assert.deepEqual((await tiles(page)).map(t=>[t.num,t.head]),all.map(t=>[t.num,t.head]));
  assert.equal(asked.length,calls);
  assert.equal(view.requests.filter(r=>r.url.endsWith("/plan")).length,0);
  passed("refresh-no-ai, "+(asked.length-calls)+" AI requests");

  // stale: a release changes one measure of the AI's model, and the catalog changes one of the builder.
  const models=JSON.parse(fs.readFileSync("hosted/_models.json","utf8")), next=structuredClone(models);
  next.revision="next";
  next.models.commerce.metrics.revenue.description="Sales after discounts and tax.";
  await bucket.put("models/active",JSON.stringify(next));
  await page.click(".board button","Refresh");
  await page.see(id=>document.querySelector(`[data-tile="${id}"]`).hasAttribute("data-hollow"),f);
  all=await tiles(page);
  const changed=all.find(t=>t.id===f);
  assert.match(changed.notice,/The definition of revenue changed after this answer was saved\. The number still uses the earlier one\./);
  assert.equal(changed.notice.split("after this answer was saved").length,2,"The change is said once: "+changed.notice);
  assert.ok(changed.notice.includes(models.models.commerce.metrics.revenue.description)&&changed.notice.includes("Sales after discounts and tax."),"Both definitions are shown");
  assert.deepEqual(all.filter(t=>t.hollow).map(t=>t.id),[f],"The other tiles stay as they are");
  await picture(page,"changed-desktop");
  const earlier=boardOf();
  // Asked again, the same query brings the tile up to date where it is.
  await page.click(`[data-tile="${f}"] .notice button`,"Open to ask again");
  await page.see(()=>location.search.includes("dataset=commerce")&&document.querySelector(".tray .add")?.textContent==="Resolve the check to add");
  await page.click(".answer button","Ask again");
  await page.click(".tray .add","Update on board");
  await toast(page,"Updated on Board 1");
  assert.deepEqual([boardOf().tiles.map(t=>t.id),boardOf().tiles.find(t=>t.id===f).definitions.revenue.description],[[c,a,b,d,e,f],"Sales after discounts and tax."]);
  await page.see(()=>document.querySelector(".tray .add").textContent==="On your board");
  assert.equal(asked.length,calls+2,"Only Ask again asks the AI");
  // The browser's Back and Forward move between the answer and the board.
  await page.click(".tray .mini");
  assert.deepEqual((await tiles(page)).filter(t=>t.hollow),[]);
  await page.evaluate(()=>history.back());
  await page.see(()=>document.querySelector(".says h1")&&!document.querySelector(".board"));
  await page.evaluate(()=>history.forward());
  await page.see(()=>document.querySelector(".board .tile"));
  // The next steps go on with the board as it was.
  await bucket.put("boards/"+earlier.id,JSON.stringify({...earlier,version:boardOf().version+1}));
  await page.goto(address);
  await tiles(page);
  await page.click(`[data-tile="${a}"] .q`);
  await page.see(()=>document.querySelector(".says h1")&&!document.querySelector(".board"));
  await page.evaluate(()=>history.back());
  await page.see(()=>document.querySelector(".board .tile")&&location.hash==="#board");
  await bucket.put("models/active",JSON.stringify(models));
  const {files}=JSON.parse(fs.readFileSync("hosted/flights.json","utf8")), text=files["flights.yml"], edited=text.replace(/(delay_rate: .*?description: )[^}]*/,"$1Changed for this test.");
  assert.notEqual(edited,text);
  await bucket.put("studio/flights",JSON.stringify({refs:{main:"x"},versions:{x:{files:{...files,"flights.yml":edited},date:"2026-12-29",message:"Change"}},tracked:{}}));
  await wait(5100);
  await page.click(".board button","Refresh");
  await page.see((id,f)=>document.querySelector(`[data-tile="${id}"]`).hasAttribute("data-hollow")&&!document.querySelector(`[data-tile="${f}"]`).hasAttribute("data-hollow"),a,f);
  await page.click(`[data-tile="${a}"] .notice button`,"Accept the new definition");
  await page.see(id=>!document.querySelector(`[data-tile="${id}"]`).hasAttribute("data-hollow"),a);
  passed("stale");

  // persist: another server on the same store, and another browser.
  const wanted=JSON.stringify(boardOf());
  await site.close();
  site=await serve(bucket);
  const later=await browser.visitor(), again=await later.page(site.url+new URL(link).search);
  assert.deepEqual((await tiles(again)).map(t=>[t.id,t.num,t.head]),all.map(t=>[t.id,t.num,t.head]));
  assert.equal(JSON.stringify(boardOf()),wanted);
  assert.ok(!/"(rows|results)"/.test(wanted),"No rows are stored");
  passed("persist");

  // concurrent: two pages of the owner. An edit of a removed tile is reported and brings nothing back.
  const [one,two]=await Promise.all([1,2].map(async()=>me.page(site.url+new URL(link).search)));
  for(const p of [one,two]){await tiles(p);await p.click(".board button","Arrange")}
  await one.click(on(e,"Remove"));
  await two.click(on(c,"Move later"));
  await kept([a,c,b,d,f]);
  await until(async()=>(await two.evaluate(()=>document.querySelectorAll(".tile").length))===5,"the other page's removal shows after the next edit");
  await one.click(on(b,"Remove"));
  await kept([a,c,d,f]);
  await two.click(on(b,"Width: half. Change to two thirds"));
  await two.see(()=>document.querySelector(".board [role=alert]")?.textContent.includes("Another page removed this tile."));
  await two.see(()=>document.querySelectorAll(".tile").length===4);
  await kept([a,c,d,f]);
  passed("concurrent");

  // Boards by keyboard: name, rename and delete, with the focus held and returned.
  await two.choose("Board","new");
  await two.see(()=>document.activeElement?.name==="name");
  await two.type("[name=name]","Second");
  await two.key("Enter");
  await two.see(()=>document.querySelector(".board h1 .pick span").textContent==="Second"&&document.querySelector(".board > p"));
  await two.click(".manage button","Rename");
  await two.type("[name=name]","A board with a much longer name than most people would ever give to one");
  await two.key("Enter");
  await until(()=>[...bucket.items].some(([k,v])=>k.startsWith("boards/")&&v.body.includes("much longer name")),"the name is kept");
  await two.see(()=>document.activeElement?.textContent==="Rename");
  await two.click(".manage button","Delete board");
  await two.key("Escape");
  await two.see(()=>!document.querySelector("dialog")&&document.activeElement?.textContent==="Delete board");
  await two.click(".manage button","Delete board");
  await two.click("dialog .primary","Delete board");
  await two.see(()=>document.querySelector(".board h1 .pick span").textContent==="Board 1");
  passed("names and deletion");
  assert.equal(asked.length,calls+2,"No board has asked the AI");
}
async function faults(){
  // Storage and downloads that fail or are slow. Nothing is lost, doubled or stuck.
  const me=await browser.visitor({headers:owner}), page=await me.page(site.url+"/?dataset=flights");
  const [id,other]=await page.evaluate(async question=>{
    const send=async(path,method,body)=>(await fetch(path,{method,headers:{"X-QueryTide":"studio","Content-Type":"application/json"},body:JSON.stringify(body)})).json();
    const {decision:{queries},revision}=await send("/plan","POST",{dataset:"racing",question});
    const tile={revision,dataset:"racing",title:queries[0].title,form:"both",w:3,source:{kind:"sql",question,show:0,metric:queries[0].measures[0],queries}};
    return [(await send("/boards","POST",{title:"First",tile})).board.id,(await send("/boards","POST",{title:"Other"})).board.id];
  },"How many races did each driver win in 2024?");
  const get=bucket.get, saved=id=>JSON.parse(bucket.items.get("boards/"+id).body).tiles.length, boards=()=>JSON.parse(bucket.items.get("board-list").body).ids.length;
  const failing=key=>{bucket.get=async k=>{if(k===key)throw Error("get: Internal error. (10001)");return get(k)}};
  const ready=()=>page.see(()=>performance.getEntriesByName(location.origin+"/benchmark.json").length&&document.querySelector(".board,.tray .add"));

  // An answer added while the boards load goes to the board that opens.
  let release;
  const gate=new Promise(r=>release=r);
  bucket.get=async k=>{if(k==="board-list")await gate;return get(k)};
  await page.goto(site.url+"/?dataset=flights");
  await page.click(".tray .add","Add to board");
  await wait(300);
  release();
  await toast(page,"Added to First");
  bucket.get=get;
  assert.deepEqual([boards(),saved(id),saved(other)],[2,2,0]);
  // Undo takes it from that board, also when another one is open by then.
  await page.choose("Board","Other");
  await page.see(()=>document.querySelector(".target .pick span").textContent==="Other");
  await page.click(".toast button","Undo");
  await until(()=>saved(id)===1,"undo reaches the first board");
  assert.equal(saved(other),0);
  // Boards that did not load are no reason to start one, even when storage is back by then.
  let left=2;
  bucket.get=async k=>{if(k==="board-list"&&left-->0)throw Error("get: Internal error. (10001)");return get(k)};
  await page.goto(site.url+"/?dataset=flights");
  await page.see(()=>document.querySelector(".tray [role=alert]"));
  await page.click(".tray .add","Add to board");
  await toast(page,"This answer was not added.");
  bucket.get=get;
  assert.equal(boards(),2);

  // A link whose board cannot be read keeps its address, so a reload can still open it.
  failing("boards/"+id);
  await page.goto(site.url+"/?dataset=flights&board="+id);
  await page.see(()=>document.querySelector(".board [role=alert]"));
  await ready();
  const address=await page.evaluate(()=>location.href);
  assert.equal(new URL(address).searchParams.get("board"),id);
  bucket.get=get;
  await page.click(".tabs button","Answer");
  await page.click(".tray .add","Add to board");
  await toast(page,"Choose a board, then add this answer.");
  assert.equal(boards(),2);
  await page.goto(address);
  assert.equal((await tiles(page)).length,1);
  // An outage is reported and its message goes when it is over.
  failing("boards/"+id);
  await page.click(".board button","Refresh");
  await page.see(()=>document.querySelector(".board [role=alert]"));
  bucket.get=get;
  await tiles(page);
  await page.click(".board button","Refresh");
  await page.see(()=>!document.querySelector(".board [role=alert]"));

  // A slow read that began before an edit does not bring the older board back.
  await page.click(".board button","Arrange");
  let late;
  const slow=new Promise(r=>late=r), old=await get("boards/"+id);
  let first=true;
  bucket.get=async k=>{if(k==="boards/"+id&&first){first=false;await slow;return old}return get(k)};
  await page.click(".board button","Refresh");
  await until(()=>!first,"the read begins");
  await page.click(".tile .edit button","Width: half. Change to two thirds");
  await until(()=>JSON.parse(bucket.items.get("boards/"+id).body).tiles[0].w===4,"the edit is kept");
  await page.see(()=>document.querySelector('.tile [aria-label^="Width: two thirds"]'));
  late();
  await wait(400);
  bucket.get=get;
  assert.ok(await page.evaluate(()=>!!document.querySelector('.tile [aria-label^="Width: two thirds"]')),"The page keeps the newer width");
  await page.click(".board button","Done");

  // A page that is still open on a board deleted elsewhere lets go of it.
  const gone=await page.evaluate(async()=>{
    const send=(path,method,body)=>fetch(path,{method,headers:{"X-QueryTide":"studio","Content-Type":"application/json"},body:JSON.stringify(body||{})}).then(r=>r.json());
    return (await send("/boards","POST",{title:"Gone"})).board.id;
  });
  await page.goto(site.url+"/?dataset=flights&board="+gone);
  await page.see(()=>document.querySelector(".board h1 .pick span")?.textContent==="Gone");
  await page.evaluate(id=>fetch("/boards/"+id,{method:"DELETE",headers:{"X-QueryTide":"studio","Content-Type":"application/json"},body:"{}"}),gone);
  await page.click(".tabs button","Answer");
  await page.click(".tray .add","Add to board");
  await toast(page,"This answer was not added.");
  await page.see(()=>document.querySelector(".tray [role=alert]").textContent.includes("deleted this board")&&![...document.querySelectorAll('select[aria-label="Board"] option')].some(o=>o.textContent==="Gone")&&document.querySelector(".target .pick span").textContent==="Choose a board");
  await page.choose("Board","First");
  await page.see(()=>document.querySelector(".target .pick span").textContent==="First"&&!document.querySelector(".tray [role=alert]"));

  // A file that failed to load once is loaded again by the next refresh.
  await page.goto(site.url+"/?dataset=flights#dashboard");
  await ready();
  await page.evaluate(()=>{const real=window.fetch;let left=1;window.fetch=(u,o)=>u==="/racing.json"&&left-->0?Promise.reject(new TypeError("Failed to fetch")):real(u,o)});
  await page.see(()=>document.querySelector(".tray .mini"));
  await page.click(".tray .mini");
  assert.match((await tiles(page))[0].notice,/The connection failed/);
  await page.click(".board button","Refresh");
  await page.see(()=>document.querySelector(".tile .num")?.textContent&&!document.querySelector(".tile .notice"));

  // An answer that is still open from before a release is asked again before it goes on a board.
  await page.goto(site.url+"/?dataset=commerce");
  await page.see(()=>document.querySelector(".tabs"));
  await ask(page,"What was the revenue of each region in 1997?");
  await add(page,"Both");
  const next=JSON.parse(fs.readFileSync("hosted/_models.json","utf8"));
  next.models.commerce.metrics.revenue.sql="sum(lineitem.l_extendedprice)";
  await bucket.put("models/active",JSON.stringify({...next,revision:"next"}));
  // The page has not heard of the release yet, so the server refuses the answer and the button then says why.
  await page.click('.target [aria-label="Add as"] button',"Chart");
  await page.click(".tray .add","Add to board");
  await toast(page,"This answer was not added.");
  await page.see(()=>document.querySelector(".tray .add").textContent==="Ask again to update");
  await page.click(".tray .mini");
  const [,sold]=await tiles(page);
  assert.ok(sold.hollow&&/The definition of revenue changed/.test(sold.notice),sold.notice);
  await page.click(".tabs button","Answer");
  // The AI follows the new formula with another query.
  const before=asked.length, sales="What was the revenue of each region in 1997?", reply=replies[sales];
  replies[sales]=[{...reply[0],sql:reply[0].sql.replace(" * (1 - lineitem.l_discount)","")}];
  await page.click(".tray .add","Ask again to update");
  await page.click(".tray .add","Update on board");
  await toast(page,"Updated on First");
  assert.equal(asked.length,before+2);
  assert.equal(saved(id),2);
  replies[sales]=reply;
  await page.click(".tray .mini");
  const [,current]=await tiles(page);
  assert.deepEqual([current.id,current.hollow,current.num],[sold.id,false,"30,000"],"The same tile has the new number");
  // An answer that is newer than what the page knows of the release goes on the board at once.
  await page.goto(site.url+"/?dataset=commerce");
  await page.see(()=>document.querySelector(".target .pick span")?.textContent==="First"||document.querySelector(".tabs"));
  await wait(300);
  await bucket.put("models/active",JSON.stringify({...next,revision:"later"}));
  await ask(page,sales);
  await page.see(()=>document.querySelector(".target .pick span")?.textContent==="First");
  await add(page,"Chart");
  assert.equal(saved(id),3);
  // The same without any board.
  await page.evaluate(ids=>Promise.all(ids.map(x=>fetch("/boards/"+x,{method:"DELETE",headers:{"X-QueryTide":"studio","Content-Type":"application/json"},body:"{}"}))),[id,other]);
  await page.goto(site.url+"/?dataset=commerce");
  await page.see(()=>document.querySelector(".tabs"));
  await ask(page,sales);
  await bucket.put("models/active",JSON.stringify({...next,revision:"third"}));
  await page.click(".tray .add","Add to board");
  await toast(page,"This answer was not added.");
  await page.see(()=>document.querySelector(".tray .add").textContent==="Ask again to add");
  assert.equal(boards(),0);
  // The earlier release comes back. The answer asked again has the name of the refused one and still goes on.
  await bucket.put("models/active",JSON.stringify({...next,revision:"later"}));
  await page.click(".tray .add","Ask again to add");
  await page.click(".tray .add","Add to board");
  await toast(page,"Added to Board 1");
  assert.equal(boards(),1);
  passed("faults");
}
async function sizes(){
  // desktop-phone: sizes, text, touch targets and contrast, for the owner and for a visitor.
  // A phone widens its own window to fit what overflows, so the width asked for is the measure.
  const measure=width=>{
    const seen=x=>{const r=x.getBoundingClientRect(),s=getComputedStyle(x);return r.width>0&&r.height>0&&s.visibility!=="hidden"&&s.opacity!=="0"};
    const box=document.documentElement, out=[...document.querySelectorAll(".board *,.tray *")].filter(x=>seen(x)&&!x.closest(".scroll")&&(r=>r.right>width+1||r.left<-1)(x.getBoundingClientRect())).map(x=>x.outerHTML.slice(0,80));
    const small=[...document.querySelectorAll("main *,.toast *,.tabs *")].filter(x=>seen(x)&&[...x.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())&&parseFloat(getComputedStyle(x).fontSize)<12).map(x=>x.textContent.slice(0,40));
    const targets=[...document.querySelectorAll(".board button,.board .pick,.tray button,.tray .pick,.tabs button")].filter(seen).map(x=>[x.getAttribute("aria-label")||x.textContent,Math.round(Math.min(x.getBoundingClientRect().height,99))]).filter(([,h])=>h<40);
    const rgb=c=>{const m=c.match(/[\d.]+/g).map(Number);return m.length>3&&m[3]===0?null:m.slice(0,3)}, light=c=>{const [r,g,b]=c.map(v=>(v/=255)<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*b};
    const behind=x=>{for(;x;x=x.parentElement){const c=rgb(getComputedStyle(x).backgroundColor);if(c)return c}return [255,255,255]};
    const faint=[...document.querySelectorAll(".board *,.tray *")].filter(x=>seen(x)&&!x.closest(".num,svg,:disabled")&&[...x.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())).map(x=>{
      const a=light(rgb(getComputedStyle(x).color)), b=light(behind(x));return [x.textContent.slice(0,40),+((Math.max(a,b)+.05)/(Math.min(a,b)+.05)).toFixed(2)]}).filter(([,r])=>r<4.5);
    return {wide:Math.max(0,box.scrollWidth-width),out,small,targets,faint};
  };
  const me=await browser.visitor({headers:owner}), guest=await browser.visitor(), setup=await me.page(site.url+"/?dataset=flights");
  // Every kind of tile, with a table of long rows, a long name and one changed definition.
  const id=await setup.evaluate(async questions=>{
    const send=async(path,method,body)=>(await fetch(path,{method,headers:{"X-QueryTide":"studio","Content-Type":"application/json"},body:JSON.stringify(body)})).json();
    const {board}=await send("/boards","POST",{title:"A board with a much longer name than most people would ever give to one"});
    const add=async tile=>{const x=await send("/boards/"+board.id,"PATCH",{op:"add",tile});if(!x.added)throw Error(tile.title+": "+x.detail)};
    for(const [dataset,question,form,w] of questions){
      const {decision:{queries},revision}=await send("/plan","POST",{dataset,question});
      await add({revision,dataset,title:queries[0].title,form,w,source:{kind:"sql",question,show:0,metric:queries[0].measures[0],queries}});
    }
    const {metrics}=(await (await fetch("/flights.json")).json()).catalog, pick=k=>Object.fromEntries(["op","description","numerator","denominator"].filter(f=>metrics[k][f]).map(f=>[f,metrics[k][f]]));
    await add({dataset:"flights",title:"Delay rate by month, 2013",form:"both",w:4,definitions:Object.fromEntries(["delay_rate","delayed","arrivals"].map(k=>[k,pick(k)])),
      source:{kind:"plan",plan:{metric:"delay_rate",group_by:"month",filter_value:null,start:"2013-01-01",end_exclusive:"2014-01-01"}}});
    const {columns}=await (await fetch("/flights.schema.json")).json();
    await add({dataset:"flights",title:"NYC flights records "+"with_a_long_unbroken_name_".repeat(4),form:"both",w:2,source:{kind:"records",question:"NYC flights records",show:0,queries:[{title:"NYC flights records",fields:columns.slice(0,10),limit:50}]}});
    return board.id;
  },[["flights",sizesOf[0],"both",3],["flights",sizesOf[1],"answer",2],["flights",sizesOf[2],"both",6],["commerce",sizesOf[3],"both",2]]);
  const link="/?board="+id, next=JSON.parse(fs.readFileSync("hosted/_models.json","utf8"));
  next.models.commerce.metrics.revenue.description="Sales after discounts and tax.";
  await bucket.put("models/active",JSON.stringify({...next,revision:"next"}));
  await Promise.all([["owner",me],["visitor",guest]].flatMap(([who,visitor])=>["dark","light"].map(async theme=>{
    const p=await visitor.page(site.url+link);
    for(const [width,height] of [[1440,1000],[390,844],[320,640]]){
      await p.size(width,height,width<700);
      const shown=await tiles(p);
      assert.deepEqual(shown.filter(t=>!t.num).map(t=>t.title+": "+t.notice),[],"Every tile has its number. "+p.problems);
      await p.evaluate(theme=>{document.documentElement.dataset.theme=theme},theme);
      if(who==="owner"&&await p.evaluate(()=>!document.querySelector(".edit")))await p.click(".board button","Arrange");
      await wait(400);
      const {targets,...found}=await p.evaluate(measure,width), at=[who,theme,width].join(" ");
      assert.deepEqual(found,{wide:0,out:[],small:[],faint:[]},at);
      if(width<700)assert.deepEqual(targets,[],at+" touch targets");
      await picture(p,["board",who,theme,width].join("-"));
    }
    // Two tabs of one private window can fail in its cache. The page then loads the file again, and the numbers above prove it.
    assert.deepEqual(p.problems.filter(x=>!x.includes("ERR_CACHE_WRITE_FAILURE")),[]);
  })));
  // The way to add an answer is on the screen before anyone scrolls, also on a low window and on a tablet.
  const wide=await me.page(site.url+"/?dataset=flights");
  const inSight=()=>{const b=document.querySelector(".tray .add"),r=b.getBoundingClientRect();return scrollY===0&&r.top>=0&&r.bottom<=innerHeight&&b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))};
  for(const [question,name] of [[sizesOf[1],"open"],["How many flights left JFK each month?","warned"]]){
    await wide.size(1440,1000);
    await ask(wide,question);
    for(const [width,height] of [[1880,850],[1440,700],[1024,768],[961,700],[960,700],[800,1024],[768,600],[390,844]]){
      await wide.size(width,height,width<700);
      await wide.evaluate(()=>scrollTo(0,0));
      await wait(300);
      assert.ok(await wide.evaluate(inSight),name+" "+width+": the button is on the screen");
      const {targets,...found}=await wide.evaluate(measure,width);
      assert.deepEqual(found,{wide:0,out:[],small:[],faint:[]},name+" "+width);
      if(pictures)fs.writeFileSync(path.join(pictures,["add",name,width].join("-")+".png"),Buffer.from((await wide.call("Page.captureScreenshot",{format:"png"})).data,"base64"));
    }
  }
  assert.deepEqual(wide.problems,[]);
  const phone=await me.page(site.url+"/?dataset=flights");
  for(const width of [390,320]){
    await phone.size(width,844,true);
    await phone.see(()=>document.querySelector(".tray .mini, .target .pick span")?.closest(".tray").textContent.includes("much longer name"));
    await wait(300);
    const {targets,...found}=await phone.evaluate(measure,width);
    assert.deepEqual(found,{wide:0,out:[],small:[],faint:[]},"answer "+width);
    assert.deepEqual(targets,[],"answer "+width+" touch targets");
    await picture(phone,"answer-"+width);
  }
  // Every control of the board is reached with Tab.
  const walk=await me.page(site.url+link);
  await tiles(walk);
  await walk.click(".board button","Arrange");
  const reach=new Set();
  for(let i=0;i<120;i++){await walk.key("Tab");reach.add(await walk.evaluate(()=>{const x=document.activeElement;return (x.closest(".tile")?.dataset.tile||"")+(x.getAttribute("aria-label")||x.textContent)}))}
  const controls=await walk.evaluate(()=>[...document.querySelectorAll(".board button:not(:disabled),.board select")].map(x=>(x.closest(".tile")?.dataset.tile||"")+(x.getAttribute("aria-label")||x.textContent)));
  assert.deepEqual(controls.filter(x=>!reach.has(x)),[],"Tab reaches every control");
  passed("desktop-phone");
}
try{
  for(const [name,go] of Object.entries(parts)){
    if(part&&part!==name)continue;
    if(!part&&name!=="flow"){
      await site.close();
      site=await serve();
      bucket=site.env.BUCKET;
    }
    await go();
  }
}finally{
  await browser.close();
  await site.close();
}
process.exit(0);
