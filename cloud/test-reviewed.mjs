/*
 * A wrong answer on its way to a reviewed one: flag, correction, GitLab change, release, right answer.
 * Source of each rule: the approved "fix once" plan. Anyone may flag, a few times only. The owner corrects and sends it to
 * GitLab with a test that fails without the fix. After release code gives the answer, with its review date and no AI call.
 * A question that is only close does not match. The AI never sees reviewed SQL. A changed metric definition stops reuse.
 */
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {dirname,join} from "node:path";
import {DatabaseSync} from "node:sqlite";
import {parse} from "../web/node_modules/yaml/dist/index.js";
import {generateKeyPair,exportJWK,SignJWT} from "../web/node_modules/jose/dist/webapi/index.js";
import {pairs} from "../accuracy/pairs.mjs";
import {unseen as questions} from "../accuracy/unseen.mjs";
import {composition} from "../accuracy/verify.mjs";
import {buildFixture,spread,used} from "../web/fixture.mjs";
import {inline,wording} from "../web/reviewed.mjs";

const {privateKey,publicKey}=await generateKeyPair("RS256"), jwk=await exportJWK(publicKey);
const {default:worker}=await import("../dist/server/index.js");
const bundle=JSON.parse(readFileSync("hosted/_studio.json")), today=new Date().toISOString().slice(0,10);
const open={};
// The pipeline does not build the large Commerce database, so its parts run only where commerce.py has made it.
const cloudData=existsSync(".querytide/commerce/commerce.sqlite");
if(!cloudData)console.log("The Commerce parts were skipped, because its database is not here");
const database=db=>open[db]??=new DatabaseSync(db==="commerce"?".querytide/commerce/commerce.sqlite":".querytide/replicas/"+db+".sqlite",{readOnly:true});
const rowsOf=(db,sql)=>database(db).prepare(sql).all().map(x=>({...x}));

/* Every sample separates the two queries: the 40 known pairs of a right and a broken query. */
function runner(shape){
  const memory=new DatabaseSync(":memory:"), columns=Object.entries(shape.columns);
  for(const [t,cols] of columns)memory.exec(`create table "${t}"(${cols.map(c=>`"${c}"`).join(",")})`);
  return (sample,sql)=>{
    for(const [t,cols] of columns){
      memory.exec(`delete from "${t}"`);
      const add=memory.prepare(`insert into "${t}" values(${cols.map(()=>"?")})`);
      // The browser and Python keep whole numbers whole, so this must too.
      for(const row of sample[t])add.run(...cols.map(c=>Number.isInteger(row[c])?BigInt(row[c]):row[c]));
    }
    return memory.prepare(sql).all().map(Object.values);
  };
}
function fixture(db,right,wrong,given){
  const model=parse(bundle.models[db].yaml), shape=used(model,right,wrong);
  const real=given||Object.fromEntries(shape.tables.map(t=>[t,rowsOf(db,spread(t,shape.columns[t],rowsOf(db,"select max(rowid) as n from "+t)[0].n))]));
  return buildFixture(model,right,wrong,real,runner(shape));
}
for(const p of pairs.filter(x=>cloudData||x.dataset!=="commerce"))assert(fixture(p.dataset,p.right,p.broken),p.id+" has no sample that tells its two queries apart");

/* One site with its storage, a scripted AI and a GitLab that remembers what it was sent. */
const origin="https://test.invalid", owner="owner@example.test", token=crypto.randomUUID();
function site(){
  const records=new Map(), sent=[], commits=[];
  let head=bundle.revision, pipelineId=bundle.pipeline+1, replies=[], files=structuredClone(bundle.files), runs=0;
  const env={STUDIO_KEY:btoa(crypto.randomUUID().slice(0,32)),IP_SALT:"salt",ADMIN_EMAIL:owner,TOK_API_KEY:"mock",
    DB:{prepare:sql=>({bind:(...args)=>({all:async()=>{runs++;return {results:database("commerce").prepare(sql).all(...args).map(x=>({...x}))}}})})},
    BUCKET:{
      get:async k=>{const x=records.get(k);return x?{etag:x.tag,json:async()=>JSON.parse(x.raw)}:null},
      put:async(k,raw,o)=>{const c=o?.onlyIf;if(c&&(c.etagMatches||undefined)!==records.get(k)?.tag)return null;records.set(k,{raw,tag:crypto.randomUUID()});return {}},
      delete:async k=>void records.delete(k)}};
  globalThis.fetch=async(url,opts)=>{
    const {pathname}=new URL(url), path=decodeURIComponent(pathname);
    if(String(url)==="https://gitlab.com/oauth/discovery/keys")return Response.json({keys:[{...jwk,kid:"test"}]});
    if(String(url).startsWith("https://tok.my/")){
      const messages=JSON.parse(opts.body).messages, reply=replies.shift();
      sent.push(messages);
      if(!reply)throw Error("Unexpected AI call");
      return Response.json({choices:[{message:{content:JSON.stringify(Array.isArray(reply)?{action:"query",queries:reply}:reply)}}]});
    }
    assert.equal(opts.headers["PRIVATE-TOKEN"],token);
    if(path.endsWith("/self"))return Response.json({name:"studio",active:true,scopes:["api"]});
    if(path.endsWith("/90796439"))return Response.json({id:90796439,default_branch:"main"});
    if(path.endsWith("/branches/main"))return Response.json({protected:true,commit:{id:head}});
    if(path.endsWith("/pipelines"))return Response.json([{sha:head,id:pipelineId,status:"success"}]);
    if(path.endsWith("/jobs"))return Response.json(["schema_contracts","querytide_model"].map(name=>({name,status:"success"})));
    if(path.includes("/repository/files/")){
      const [db,...rest]=path.split("/querytide/")[1].split("/"), f=rest.join("/");
      return Response.json({content:Buffer.from(files[db][f]).toString("base64")});
    }
    if(path.endsWith("/commits")){commits.push(JSON.parse(opts.body));return Response.json({id:"abc"})}
    if(path.endsWith("/merge_requests")){commits.at(-1).request=JSON.parse(opts.body);return Response.json({iid:7,web_url:"https://gitlab.com/x/-/merge_requests/7"})}
    throw Error("Unknown address "+url);
  };
  const call=async(path,body,{as="visitor",ip="203.0.113.7"}={})=>{
    const r=await worker.fetch(new Request(origin+path,{method:"POST",headers:{Origin:origin,"X-QueryTide":"studio",...(ip&&{"cf-connecting-ip":ip}),
      ...(as==="owner"&&{"oai-authenticated-user-id":"1","oai-authenticated-user-email":owner})},body:JSON.stringify(body)}),env);
    return {status:r.status,after:r.headers.get("Retry-After"),...await r.json()};
  };
  return {records,sent,commits,env,call,runs:()=>runs,
    says:(...list)=>void(replies=list),
    ask:(dataset,question,more)=>call("/plan",{dataset,question,model:"deepseek",twice:false,...more}),
    desk:(action,body)=>call("/admin/flags",{action,...body},{as:"owner"}),
    connect:()=>call("/admin/gitlab",{action:"connect",db:"flights",token},{as:"owner"}),
    /** Merge new files into main, build the release as the pipeline does, and publish it with a signed identity. */
    async release(changed){
      files=structuredClone(files);
      for(const {file_path,content} of changed){const [,db,...rest]=file_path.split("/");files[db][rest.join("/")]=content}
      head=crypto.randomUUID().replaceAll("-","").padEnd(40,"0");
      const built={...contracts(files),revision:head,files};
      const identity=await new SignJWT({ref:"main",ref_type:"branch",ref_protected:"true",project_id:"90796439",sha:head,pipeline_source:"push",pipeline_id:String(++pipelineId)})
        .setProtectedHeader({alg:"RS256",kid:"test"}).setIssuedAt().setExpirationTime("2m").setIssuer("https://gitlab.com").setAudience("https://querytide.vibrantgoldfish3.chatgpt.site").sign(privateKey);
      const done=await call("/model-release",{...built,identity});
      assert.equal(done.revision,head);
      return built;
    }};
}
/** Run the project's own release check on these files. It throws when a test in them fails. */
function contracts(files){
  const at=mkdtempSync(join(tmpdir(),"querytide-"));
  try{
    cpSync("ci",join(at,"ci"),{recursive:true});
    for(const [db,list] of Object.entries(files)){
      mkdirSync(join(at,"models",db),{recursive:true});
      for(const [name,text] of Object.entries(list)){
        mkdirSync(dirname(join(at,"models",db,name)),{recursive:true});
        writeFileSync(join(at,"models",db,name),text);
      }
    }
    const run=script=>execFileSync("python",[script,"models"],{cwd:at,encoding:"utf8",stdio:"pipe",env:{...process.env,PYTHONUTF8:"1"}});
    run("ci/contracts.py");run("ci/bundle.py");
    return JSON.parse(readFileSync(join(at,"studio.json"),"utf8"));
  }finally{rmSync(at,{recursive:true,force:true})}
}
const query=(p,sql)=>({title:"Result",sql,parameters:[],fields:[],measures:[p.measure],chart:"horizontal"});
const values=rows=>rows.map(Object.values);
const flagOf=(p,sql,more={})=>({dataset:p.dataset,model:"deepseek",question:p.question,previous:null,sql:[sql],reason:"filter",note:"Too many flights",...more});

for(const p of [pairs.find(x=>x.kind==="missing"&&x.dataset==="flights"),pairs.find(x=>x.kind==="missing"&&x.dataset==="commerce")].filter(x=>cloudData||x.dataset!=="commerce")){
  const s=site(), {dataset}=p, truth=values(rowsOf(dataset,p.right));
  // The AI gets it wrong twice, so the wrong answer is shown.
  s.says([query(p,p.broken)],[query(p,p.broken)]);
  const wrong=await s.ask(dataset,p.question);
  assert.equal(wrong.decision.queries[0].sql,p.broken);
  const context=JSON.stringify(s.sent[0][0]);

  // Anyone flags it, with no sign-in. Only the owner sees the queue.
  assert.equal((await s.call("/flag",flagOf(p,p.right))).status,409,"SQL that this site never showed is not kept");
  assert.equal((await s.call("/flag",flagOf(p,p.broken))).flagged,true);
  assert.equal((await s.call("/admin/flags",{action:"list"})).status,403);
  const [item]=(await s.desk("list")).items;
  assert.deepEqual([item.question,item.count,item.state],[p.question,1,"open"]);
  const flagged=await s.desk("open",{id:item.id});
  assert.equal(flagged.queries[0].sql,p.broken);
  assert(flagged.queries[0].receipt.length&&flagged.queries[0].warning.length);
  assert.deepEqual([flagged.reasons[0].reason,flagged.reasons[0].note],["filter","Too many flights"]);
  if(dataset==="commerce")assert.deepEqual(values(flagged.results[0].rows),values(rowsOf(dataset,p.broken)));

  // The owner corrects the query, compares and sends it.
  const correction={dataset,question:p.question,queries:[{title:"Reviewed",sql:p.right,chart:"horizontal"}],wrong:[p.broken]};
  const checked=await s.desk("check",correction);
  assert.equal(checked.status,200,checked.detail);
  if(dataset==="commerce")assert.deepEqual(values(checked.results[0].rows),truth);
  const unsafe=await s.desk("check",{...correction,queries:[{sql:"delete from flights"}]});
  assert.equal(unsafe.status,400);
  const variant="Same thing, "+p.question.toLowerCase(), sample=fixture(dataset,p.right,p.broken,checked.real);
  const sending={...correction,id:item.id,variants:[variant],on:today,queries:[{...correction.queries[0],...sample,full:truth,wrong:p.broken}]};
  assert.match((await s.desk("send",sending)).detail,/^Connect GitLab/);
  assert.equal((await s.connect()).status,200);
  const sent=await s.desk("send",sending);
  assert.equal(sent.merge,7,sent.detail);
  const [commit]=s.commits;
  assert.match(commit.branch,new RegExp("^querytide/answer-"+dataset+"-"));
  assert.equal(commit.request.target_branch,"main");
  assert.deepEqual(commit.actions.map(x=>x.file_path),["querytide/"+dataset+"/checks.json"]);
  const [waits]=(await s.desk("list")).items;
  assert.deepEqual([waits.state,waits.sent.variants],["sent",[variant]],"A sent correction opens again with its wordings");

  // The change carries a test that the flagged query fails.
  const cases=JSON.parse(commit.actions[0].content), added=cases.at(-1);
  assert.deepEqual([added.question,added.reference,added.review.on],[p.question,p.right,today]);
  assert.equal(cases.length,JSON.parse(bundle.files[dataset]["checks.json"]).length+1);
  const withCase=x=>({...bundle.files,[dataset]:{...bundle.files[dataset],"checks.json":JSON.stringify([...cases.slice(0,-1),x])}});
  assert.throws(()=>contracts(withCase({...added,reference:p.broken,wrong:undefined})),/AssertionError/,"The test passes without the fix");
  assert.throws(()=>contracts(withCase({...added,wrong:p.right})),/the flagged query passes too/);

  // Before the release nothing changes. After it, code answers without the AI and with the review date.
  assert.equal((await s.ask(dataset,p.question)).decision.queries[0].sql,p.broken);
  const built=await s.release(commit.actions), before=s.sent.length;
  for(const [question,why] of [[p.question,"the question"],["  "+p.question.toUpperCase().replace("?"," ??"),"capitals, spaces and marks"],[variant,"a listed wording"]]){
    const right=await s.ask(dataset,question,{only:why==="a listed wording"?"reviewed":undefined});
    assert.deepEqual([right.decision?.queries[0].sql,right.review?.on],[p.right,today],why);
    assert(right.decision.queries[0].receipt.length&&!right.decision.queries[0].warning);
    if(dataset==="commerce")assert.deepEqual(values(right.results[0].rows),truth);
  }
  assert.equal(s.sent.length,before,"A reviewed answer calls no AI");
  if(dataset==="commerce"){
    const runs=s.runs();
    await s.ask(dataset,p.question);
    assert.equal(s.runs(),runs,"Repeats of a reviewed answer reach the database once a day");
  }
  assert.deepEqual((await s.desk("list")).items,[],"A released correction leaves the queue");
  assert(!s.records.has("flags/"+item.id),"and the storage");

  // Without the AI and with no allowance left the reviewed answer still comes.
  s.env.TOK_API_KEY="";
  assert.equal((await s.ask(dataset,p.question)).review.on,today);
  s.env.TOK_API_KEY="mock";

  // A question that is only close goes to the AI, and so does the same question when someone wants a new answer.
  for(const [question,more] of [[p.question.replace("?"," by month?")],[p.question+" And in total?"],[p.question,{fresh:true}]]){
    s.says([query(p,p.right)],[query(p,p.right)]);
    const other=await s.ask(dataset,question,more);
    assert.equal(other.review,undefined,question);
    assert.equal((await s.ask(dataset,question+" ",{only:"reviewed",...more})).decision,null);
  }
  assert(s.sent.length>before);
  // The AI reads the same guidance as before, and a follow-up tells it the earlier question without the reviewed SQL.
  for(const [i,sql] of [p.right,"  "+p.right.toUpperCase().replaceAll(" ","\n ")+" ; "].entries()){
    s.says([query(p,p.broken)],[query(p,p.broken)]);
    const from=s.sent.length;
    await s.ask(dataset,"What about "+(i+1)+" years before?",{previous:{question:p.question,queries:[query(p,sql)]}});
    assert.equal(JSON.stringify(s.sent.at(-1)[0]),context,"The AI's guidance changed");
    const told=s.sent.slice(from).map(m=>JSON.parse(m[1].content).previous).filter(Boolean);
    assert(told.length&&told.every(x=>JSON.stringify(x)===JSON.stringify({question:p.question})),"The AI was told the reviewed SQL");
  }

  // A flag on the reviewed answer brings it back to the queue.
  assert.equal((await s.call("/flag",flagOf(p,p.right,{review:true}))).flagged,true);
  assert((await s.desk("open",{id:(await s.desk("list")).items[0].id})).review.on);
  // Asked in another wording, it opens as the same reviewed answer. The correction replaces it and keeps every wording.
  assert.equal((await s.call("/flag",flagOf(p,p.right,{review:true,question:variant}),{ip:"203.0.113.20"})).flagged,true);
  const other=(await s.desk("list")).items.find(x=>x.question===variant), opened=await s.desk("open",{id:other.id});
  assert.deepEqual([opened.asked,opened.question,opened.variants],[variant,p.question,[variant]]);
  const resent=await s.desk("send",{...sending,id:other.id,question:opened.question,variants:opened.variants});
  assert.equal(resent.merge,7,resent.detail);
  const replaced=JSON.parse(s.commits.at(-1).actions[0].content);
  assert.deepEqual([replaced.length,replaced.at(-1).question,replaced.at(-1).review.variants],[cases.length,p.question,[variant]]);

  // Its metric gets a new definition: no reuse until the owner has checked the answer again.
  const metric=added.review.metrics[0], file=dataset==="commerce"?"tables/lineitem.yml":"schema.yml", schema=parse(built.files[dataset][file]), known=Object.keys(schema.metrics);
  schema.metrics[metric||known[0]].description+=" Changed.";
  const later=await s.release([{file_path:"querytide/"+dataset+"/"+file,content:JSON.stringify(schema)}]);
  assert.equal(later.models[dataset].reviewed.length,1);
  assert.equal((await s.ask(dataset,p.question,{only:"reviewed"})).decision,null);
  const {again}=await s.desk("list");
  assert.deepEqual([again.length,again[0].question,again[0].queries[0].sql,again[0].queries[0].wrong],[1,p.question,p.right,p.broken]);
  const renewed=await s.desk("send",{...sending,id:undefined,earlier:p.question});
  assert.equal(renewed.merge,7,renewed.detail);
  assert.equal(JSON.parse(s.commits.at(-1).actions[0].content).length,cases.length,"Checking again replaces the case");
  await s.release(s.commits.at(-1).actions);
  assert.equal((await s.ask(dataset,p.question)).review.on,today);
  assert.deepEqual((await s.desk("list")).again,[]);
  console.log(dataset,"planted wrong answer corrected through flag, GitLab change and release");
}

/* A wording can hide another meaning. SHIP is a way to ship and "ship" is not. */
if(cloudData){
  const s=site(), sql="select count(*) as shipments from lineitem where l_receiptdate>='1997-01-01' and l_receiptdate<'1998-01-01' and l_shipmode='SHIP'";
  const question="How many SHIP line items were received in 1997?", sample=fixture("commerce",sql);
  await s.connect();
  const sent=await s.desk("send",{dataset:"commerce",question,variants:[],on:"1999-01-01",queries:[{title:"Lines",sql,...sample}]});
  assert.equal(sent.merge,7,sent.detail);
  assert.equal(JSON.parse(s.commits[0].actions[0].content).at(-1).review.on,today,"Nobody can choose another review date");
  await s.release(s.commits[0].actions);
  const found=async q=>!!(await s.ask("commerce",q,{only:"reviewed"})).decision;
  assert.equal(await found(question),true);
  assert.equal(await found("how many SHIP line items were received in 1997"),true);
  assert.equal(await found(question.replace("SHIP","ship")),false);
  assert.equal(await found(question.replace("1997","1996")),false);
  // Two answers cannot claim one wording.
  const clash=await s.desk("send",{dataset:"commerce",question:"How many lines went by ship?",variants:[question],on:today,queries:[{title:"Lines",sql,...sample}]});
  assert.match(clash.detail,/^Two reviewed answers share the wording/);
}
/* A reviewed question cannot also be a held-out one. */
{
  const {models}=JSON.parse(readFileSync("hosted/_models.json")), [held]=questions;
  const known=structuredClone(models);
  known[held.dataset].reviewed=[{question:"Something else",variants:[held.question]}];
  assert.deepEqual(composition(questions,models),[]);
  assert.deepEqual(composition(questions,known).map(x=>x.split(" repeats")[0]),[held.id]);
}
assert.equal(wording("Late rate,  by ‘state’?"),wording("late rate by 'state'"));
assert.notEqual(wording("over 1,000 orders"),wording("over 1000 orders"));
assert.notEqual(wording("orders in June"),wording("orders in July"));
assert.equal(inline("select a from t where b=? and c='it''s ?' and d=?",[1,"o'k"]),"select a from t where b=1 and c='it''s ?' and d='o''k'");

/* Floods. Flags are counted by the same digest of the network address as questions, and apart from them. */
{
  const s=site(), p=pairs.find(x=>x.kind==="missing"&&x.dataset==="flights");
  s.says([query(p,p.broken)],[query(p,p.broken)]);
  await s.ask(p.dataset,p.question);
  assert.equal((await s.call("/flag",flagOf(p,p.broken),{ip:""})).status,503,"No address, no flag");
  const first=await Promise.all(Array.from({length:12},()=>s.call("/flag",flagOf(p,p.broken))));
  assert.equal(first.filter(x=>x.flagged).length,5);
  const refused=first.filter(x=>x.status===429);
  assert(refused.length===7&&refused.every(x=>+x.after>0));
  assert.equal((await s.call("/flag",flagOf(p,p.broken),{ip:"203.0.113.8"})).flagged,true,"Another address still can");
  const {items}=await s.desk("list");
  assert.deepEqual([items.length,items[0].count],[1,6],"The same answer is one item");
  assert(![...s.records].some(([k,x])=>(k+x.raw).includes("203.0.113")),"No address is stored");
  assert.equal((await s.ask(p.dataset,p.question)).quota.remaining,9,"Flags use no questions");
  for(const bad of [{reason:"toString"},{note:"x".repeat(301)},{dataset:"other"},{sql:"select"}])
    assert.equal((await s.call("/flag",flagOf(p,p.broken,bad),{ip:"203.0.113.9"})).status,400,JSON.stringify(bad));
  // A full queue takes no new item, so storage stays small whatever arrives.
  s.records.set("flags/index",{tag:"1",raw:JSON.stringify({items:Array.from({length:200},(_,i)=>({id:"x"+i,state:"open"}))})});
  assert.equal((await s.call("/flag",flagOf(p,p.broken),{ip:"203.0.113.10"})).status,503);
}
console.log("Samples that tell each pair apart, wordings, near misses, flood limits and rechecks passed");
