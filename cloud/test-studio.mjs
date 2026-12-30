import {guidance,validateFiles} from "../web/gitlab.mjs";
import {comparable,schemaText} from "../web/pieces.mjs";
import {generateKeyPair,exportJWK,SignJWT} from "../web/node_modules/jose/dist/webapi/index.js";
const {privateKey,publicKey}=await generateKeyPair("RS256");
const jwk=await exportJWK(publicKey);
const keyServer=globalThis.fetch=async url=>{assert.equal(String(url),"https://gitlab.com/oauth/discovery/keys");return Response.json({keys:[{...jwk,kid:"test"}]})};
const {default:worker}=await import("../dist/server/index.js");
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {parse} from "../web/node_modules/yaml/dist/index.js";
const bundle=JSON.parse(fs.readFileSync("hosted/_studio.json"));
const records=new Map(),token=crypto.randomUUID();
const env={STUDIO_KEY:btoa(crypto.randomUUID().slice(0,32)),ADMIN_EMAIL:"owner@example.test",BUCKET:{
 async get(k){const old=records.get(k);return old?{etag:old.tag,json:async()=>JSON.parse(old.raw)}:null},
 async put(k,raw,{onlyIf:c}){if(c.etagMatches!==records.get(k)?.tag)return null;records.set(k,{raw,tag:crypto.randomUUID()});return true}
}};
const origin="https://example.test";
function call(action,extra={},owner=true,site=origin){
 return worker.fetch(new Request(origin+"/admin/gitlab",{method:"POST",headers:{Origin:site,"X-QueryTide":"studio",
 ...(owner?{"oai-authenticated-user-id":"123","oai-authenticated-user-email":env.ADMIN_EMAIL}:{})},body:JSON.stringify({action,db:"commerce",...extra})}),env);
}
assert.equal((await call("open",{},false)).status,403);
assert.equal((await call("connect",{token},true,"https://elsewhere.test")).status,403);
assert.equal((await worker.fetch(new Request(origin+"/_studio.json"),env)).status,404);
for(const [db,files] of Object.entries(bundle.files)){
 const data=await (await call("open",{db})).json();
 assert.deepEqual(data.files,files);
 assert.equal((await call("validate",{db,files})).status,200,db);
 if(files["model.yml"])continue;
 assert.equal((await call("validate",{db,files:{...files,"schema.yml":"broken"}})).status,400);
 const schema=files["schema.yml"],swap=(a,b)=>{assert(schema.includes(a));return call("validate",{db,files:{...files,"schema.yml":schema.replace(a,b)}})};
 assert.equal((await swap("keys:\n","keys:\n  missing_table: [[id]]\n")).status,400);
 assert.equal((await swap("    sql: ","    sql: missing_column + ")).status,400);
 // A scope that names an unknown column or date would leave a check of every answer blind.
 assert.equal((await swap("  words:\n","  words:\n    missing_table.name: [nothing]\n")).status,400);
 assert.equal((await call("validate",{db,files:{...files,"schema.yml":schema.replace(/default_date: .*/,"default_date: lunar date")}})).status,400);
 // Shapes that the checks cannot read would end every answer in "could not compare".
 const day=schema.match(/(?:day|year): \[[^\]]*\]/)[0], trial=(from,through)=>[/^  dates:\n/m,`  dates:\n    trial date: {${day}, from: '${from}', through: '${through}'}\n`];
 for(const [want,part,other] of [[400,/^  words:\n(?:    .*\n)+/m,"  words: 5\n"],[400,/^  words:\n/m,"  words:\n    any: 5\n"],[400,/^  dates:\n(?:    .*\n)+/m,"  dates: {}\n"],
  [200,...trial("2018-01-01","2018-12-31")],[400,...trial("2018-12-31","2018-01-01")],[400,...trial("2018-02-30","2018-12-31")]]){
  assert(part.test(schema),db);
  assert.equal((await call("validate",{db,files:{...files,"schema.yml":schema.replace(part,other)}})).status,want,db+" "+other);
 }
 assert.equal((await call("validate",{db,files:{...files,"schema.yml":schema.replace(/\nscope:\n(?:  .*\n)+/,"\n")}})).status,200,"Files without a scope stay valid");
 assert.equal((await call("validate",{db,files:{...files,"schema.yml":schema.replace(/keys:\n(?:  .*\n)+/,"")}})).status,200,"Older files stay valid");
}
// Commerce has a model.yml and one file for each table.
{
 const db="commerce", files=bundle.files[db], shipped=bundle.models[db], orders="tables/orders.yml", lines="tables/lineitem.yml", expected=["model.yml",...Object.keys(shipped.tables).map(t=>"tables/"+t+".yml"),"checks.json","skills.md"];
 assert.deepEqual(Object.keys(files).sort(),expected.sort());
 // GitLab joins the files in Python and the site in JavaScript. A model with every kind of value must come out the same.
 assert.equal(schemaText(files),shipped.yaml);
 assert.deepEqual(JSON.parse(JSON.stringify(validateFiles(db,files,bundle))),shipped);
 const odd={...files,[lines]:files[lines].replace("  l_linenumber:\n",`  l_linenumber:\n    numbers: {}\n    sides: ["it's", "a: b", "# c", "yes", "é", "x, y", " z ", "line\\nbreak", 7, 2.5, "7", true, null, "ﷺ", "😀"]\n`)
  .replace("  revenue:\n","  odd one: {description: x, sql: count(lineitem.l_orderkey)}\n  revenue:\n").replace(/Net sales.*/,JSON.stringify("Net sales, before: tax 'as is'."))};
 const mistakes=[
  [orders,"keys: [[o_orderkey]]","keys:",/unique key is missing/],[orders,"keys: [[o_orderkey]]","keys: []",/unique key is missing/],
  [orders,/^words: .*$/m,"words:",/date, role or word/],[orders,/^words: .*$/m,"words: []",/date, role or word/],
  [orders,/^dates:\n.*\n/m,"dates:\n",/Check the shape of tables.orders.yml/],[orders,"  o_orderdate:\n","  o_orderdate: []\n",/Check the shape of tables.orders.yml/],
  [lines,/^metrics:\n[^]*/m,"metrics:\n",/Check the shape of tables.lineitem.yml/],[lines,"    date: receipt date","    dates: receipt date",/lineitem.yml: dates is not a part/],
  [lines,"    description: Net","    descr: Net",/lineitem.yml: descr is not a part/],[lines,/^    description: Net.*\n/m,"",/revenue needs a description/],
  ["model.yml","  words:\n","  filters:\n  words:\n",/date, role or word/],["model.yml",/^  roles:\n.*\n/m,"  roles:\n",/date, role or word/],
  ["model.yml","    lacks:","    '*.l_suppkey': [banana]\n    lacks:",/not a part/],["model.yml",/^    lacks:.*\n/m,"",/Check the shape of model.yml/]];
 const at=fs.mkdtempSync(path.join(os.tmpdir(),"querytide-"));
 try{
  fs.writeFileSync(path.join(at,"files.json"),JSON.stringify(odd));
  const joined=execFileSync("python",["-c","import json,sys; sys.path.insert(0,'ci'); import pieces; sys.stdout.buffer.write(pieces.schema_text(json.load(open(sys.argv[1],encoding='utf-8'))).encode())",path.join(at,"files.json")],{encoding:"utf8"});
  // Both refuse the same mistakes, so that GitLab passes nothing the site then turns down.
  const trials=mistakes.map(([name,from,to])=>({...files,[name]:files[name].replace(from,to)}));
  fs.writeFileSync(path.join(at,"trials.json"),JSON.stringify([files,...trials]));
  assert.deepEqual(JSON.parse(execFileSync("python",["-c",`import json,os,pathlib,subprocess,sys
from concurrent.futures import ThreadPoolExecutor
def passes(item):
    i,files=item; at=pathlib.Path(sys.argv[2],str(i)); at.mkdir()
    for db in ['delivery','flights','racing']:
        for f in ['schema.yml','skills.md','checks.json']:
            (at/'models'/db).mkdir(parents=True,exist_ok=True); (at/'models'/db/f).write_bytes(pathlib.Path('querytide',db,f).read_bytes())
    for f,text in files.items():
        p=at/'models/commerce'/f; p.parent.mkdir(parents=True,exist_ok=True); p.write_text(text,encoding='utf-8')
    return subprocess.run([sys.executable,os.path.abspath('ci/contracts.py'),'models'],cwd=at,capture_output=True).returncode==0
with ThreadPoolExecutor(4) as pool: print(json.dumps(list(pool.map(passes,enumerate(json.load(open(sys.argv[1],encoding='utf-8')))))))`,path.join(at,"trials.json"),at],{encoding:"utf8"})),[true,...trials.map(()=>false)]);
  assert.equal(schemaText(odd),joined);
  assert.deepEqual(parse(joined).scope.sides["lineitem.l_linenumber"],["it's","a: b","# c","yes","é","x, y"," z ","line\nbreak",7,2.5,"7",true,null,"ﷺ","😀"]);
 }finally{fs.rmSync(at,{recursive:true})}
 const refused=async(name,from,to,reason)=>{
  assert.notEqual(files[name].replace(from,to),files[name],String(from));
  const r=await call("validate",{db,files:{...files,[name]:files[name].replace(from,to)}});
  assert.equal(r.status,400,to);assert.match((await r.json()).detail,reason,to);
 };
 for(const x of mistakes)await refused(...x);
 await refused("model.yml","- region\n","",/tables must name each file/);
 await refused("model.yml","relationships:","relationship:",/model.yml: relationship is not a part/);
 await refused("model.yml","c_custkey\n","c_id\n",/join key is missing/);
 await refused("model.yml","default_date: order date","default_date: lunar date",/date, role or word/);
 await refused(orders,"table: orders","table: order",/table must be orders/);
 await refused(orders,"    words:","    word:",/orders.yml: word is not a part/);
 await refused(orders,"  o_custkey:\n","  o_customer:\n",/Physical columns/);
 await refused(orders,"keys: [[o_orderkey]]","keys: [[id]]",/unique key is missing/);
 await refused(orders,"day: [o_orderdate]","day: [o_date]",/date, role or word/);
 await refused(orders,"  order date:","  receipt date:",/is defined twice/);
 await refused(orders,"columns:","columns: [",/orders.yml: it is not valid YAML/);
 await refused(lines,"    sql: ","    sql: missing_column + ",/metric formula/);
 assert.equal((await call("validate",{db,files:{...files,[lines]:files[lines].replace("before tax.","before all taxes.")}})).status,200);
 // Compare live reads a release from before the split, with other places for the same words, as the same model.
 const old=parse(shipped.yaml), {"lineitem.l_suppkey":moved,...words}=old.scope.words;
 old.scope.words={"*.l_suppkey":moved,...words};
 assert.equal(comparable(JSON.stringify(old)),comparable(shipped.yaml));
 old.metrics.revenue.description="Changed.";
 assert.notEqual(comparable(JSON.stringify(old)),comparable(shipped.yaml));
}
// Made up. An OpenRouter key has this shape, with a dash that the older pattern stopped at.
const pasted="sk-or-"+"v1-"+"0a1b2c3d".repeat(8);
for(const [db,files] of Object.entries(bundle.files))for(const name of Object.keys(files)){
 const refused=await call("validate",{db,files:{...files,[name]:files[name]+"\n# "+pasted+"\n"}});
 assert.equal(refused.status,400);
 assert.match((await refused.json()).detail,/free of credentials/,db+" "+name);
}
// The word lists of the checks stay out of what the AI reads, however the file is written.
const tables="tables:\n  orders: [id]\n", metrics="metrics:\n  orders: {sql: count(*)}\n";
assert.equal(guidance(tables+"scope:\n  words:\n\n# a note\n    orders: [private]\n\n"+metrics),tables+metrics);
assert.equal(guidance(tables+"scope: {words: {orders: [private]}}\n"+metrics),tables+metrics);
assert.equal(guidance(tables+metrics+"scope:\n  words:\n    orders: [private]\n"),tables+metrics);
assert(!guidance("{tables: {orders: [id]}, scope: {words: {orders: [private]}}}").includes("private"));
// A workspace saved from the browser. The clean one saves, so the key alone is what stops the other.
const workspace=text=>worker.fetch(new Request(origin+"/state/delivery",{method:"PUT",
 headers:{Origin:origin,"X-QueryTide":"studio","X-Revision":"new","oai-authenticated-user-id":"123","oai-authenticated-user-email":env.ADMIN_EMAIL},
 body:JSON.stringify({refs:{main:"a"},versions:{a:{files:{"delivery.yml":text}}}})}),env);
assert.equal((await workspace("# "+pasted)).status,400);
assert(!records.has("studio/delivery"));
assert.equal((await workspace("# a note")).status,200);
let head=bundle.revision,green=false;
globalThis.fetch=async(url,opts)=>{
 assert.equal(opts.headers["PRIVATE-TOKEN"],token);
 assert.equal(new URL(url).origin,"https://gitlab.com");
 const path=decodeURIComponent(new URL(url).pathname);
 if(path.endsWith("/self"))return Response.json({name:"studio",active:true,scopes:["api"]});
 if(path.endsWith("/90796439"))return Response.json({id:90796439,default_branch:"main"});
 if(path.endsWith("/branches/main"))return Response.json({protected:true,commit:{id:head}});
 if(path.endsWith("/pipelines"))return Response.json([{sha:head,id:bundle.pipeline+1,status:green?"success":"failed"}]);
 if(path.endsWith("/jobs"))return Response.json(["schema_contracts","querytide_model"].map(name=>({name,status:"success"})));
 if(path.includes("/repository/files/")){
   const [db,...rest]=path.split("/querytide/")[1].split("/"), f=rest.join("/");
   return Response.json({content:Buffer.from(bundle.files[db][f]).toString("base64")});
 }
 if(path.endsWith("/commits")){
   const body=JSON.parse(opts.body);assert.equal(body.start_sha,head);
   assert.deepEqual(body.actions.map(x=>x.file_path).sort(),["querytide/commerce/skills.md","querytide/commerce/tables/orders.yml"]);return Response.json({id:"abc"});
 }
 if(path.endsWith("/merge_requests"))return Response.json({iid:123});
 throw Error("Unknown endpoint");
};
const result=await call("connect",{token});assert.equal(result.status,200);
assert(!(await result.text()).includes(token)&&!records.get("integration/gitlab").raw.includes(token));
const draft={revision:head,files:{...bundle.files.commerce,"skills.md":bundle.files.commerce["skills.md"]+"\nExtra guidance.","tables/orders.yml":bundle.files.commerce["tables/orders.yml"]+"# A note.\n"},title:"Review guidance",branch:"querytide/test"};
assert.match((await (await call("push",{...draft,title:"Use "+pasted})).json()).detail,/short commit title/);
assert.equal((await (await call("push",draft)).json()).merge,123);
head="a".repeat(40);
assert.equal((await call("push",draft)).status,400);
assert.equal((await call("refresh")).status,400);
green=true;
const refresh=await (await call("refresh")).json();
assert.equal(refresh.revision,head);assert.equal(refresh.production,bundle.revision);
assert.equal((await call("promote",{revision:"stale",expected:bundle.revision})).status,400);
assert.equal((await call("promote",{revision:head,expected:bundle.revision})).status,200);
assert.equal((await (await call("open")).json()).production,head);
assert.equal((await call("disconnect")).status,200);
assert.equal((await call("refresh")).status,400);
console.log("Studio passed for four projects, owner isolation, encrypted token, push, stale drafts and CI gates");
globalThis.fetch=keyServer;
const revision="b".repeat(40);
async function signed(mode,ref="main",id=bundle.pipeline+2){
 const identity=await new SignJWT({ref,ref_type:"branch",ref_protected:"true",project_id:"90796439",sha:revision,pipeline_source:"push",pipeline_id:String(id)})
 .setProtectedHeader({alg:"RS256",kid:"test"}).setIssuedAt().setExpirationTime("2m").setIssuer("https://gitlab.com").setAudience("https://querytide.vibrantgoldfish3.chatgpt.site").sign(privateKey);
 return worker.fetch(new Request(origin+"/model-"+mode,{method:"POST",body:JSON.stringify({...bundle,revision,identity})}),env);
}
assert.equal((await signed("sync")).status,200);
assert.equal((await signed("release","feature")).status,403);
assert.equal((await signed("release","main",bundle.pipeline+1)).status,409);
assert.equal((await signed("release")).status,200);
assert.deepEqual((await (await call("open")).json()).history,[head,bundle.revision]);
assert.equal((await call("restore",{expected:revision,target:bundle.revision})).status,200);
assert.equal((await (await call("open")).json()).production,bundle.revision);
console.log("Signed sync, protected release, stale pipeline and rollback passed with test identity");
// The first site with table files finds a snapshot and releases from before them.
{
 const [stage,active]=["models/stage","models/active"].map(k=>JSON.parse(records.get(k).raw));
 const {commerce}=stage.files, before=parse(bundle.models.commerce.yaml), {"lineitem.l_partkey":moved,...words}=before.scope.words;
 before.scope.words={"*.l_partkey":moved,...words};
 const single={...bundle.models.commerce,yaml:JSON.stringify(before),scope:before.scope}, earlier="e".repeat(40);
 stage.files.commerce={"schema.yml":single.yaml,"skills.md":commerce["skills.md"],"checks.json":commerce["checks.json"]};
 stage.revision=earlier;
 active.previous=[{revision:earlier,models:{...bundle.models,commerce:single},pipeline:1}];
 for(const [k,x] of [["models/stage",stage],["models/active",active]])records.set(k,{raw:JSON.stringify(x),tag:crypto.randomUUID()});
 const opened=await (await call("open")).json();
 assert.deepEqual([opened.files,opened.revision],[bundle.files.commerce,bundle.revision],"Studio opens the files this site was built with");
 assert.equal((await call("restore",{expected:opened.production,target:earlier})).status,200);
 const restored=await (await call("open")).json();
 assert.deepEqual([restored.production,restored.active.yaml],[earlier,single.yaml]);
 assert.equal(comparable(restored.active.yaml),comparable(schemaText(restored.files)));
 assert.equal((await signed("sync","main",bundle.pipeline+3)).status,200,"The next sync replaces the older snapshot");
 assert.equal((await (await call("open")).json()).revision,revision);
}
console.log("One file for each table, and releases from before it, passed");
