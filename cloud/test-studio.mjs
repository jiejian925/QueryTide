import {guidance} from "../web/gitlab.mjs";
import {generateKeyPair,exportJWK,SignJWT} from "../web/node_modules/jose/dist/webapi/index.js";
const {privateKey,publicKey}=await generateKeyPair("RS256");
const jwk=await exportJWK(publicKey);
const keyServer=globalThis.fetch=async url=>{assert.equal(String(url),"https://gitlab.com/oauth/discovery/keys");return Response.json({keys:[{...jwk,kid:"test"}]})};
const {default:worker}=await import("../dist/server/index.js");
import assert from "node:assert/strict";
import fs from "node:fs";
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
   const [db,f]=path.split("/").slice(-2);
   return Response.json({content:Buffer.from(bundle.files[db][f]).toString("base64")});
 }
 if(path.endsWith("/commits")){
   const body=JSON.parse(opts.body);assert.equal(body.start_sha,head);
   assert.equal(body.actions[0].file_path,"querytide/commerce/skills.md");return Response.json({id:"abc"});
 }
 if(path.endsWith("/merge_requests"))return Response.json({iid:123});
 throw Error("Unknown endpoint");
};
const result=await call("connect",{token});assert.equal(result.status,200);
assert(!(await result.text()).includes(token)&&!records.get("integration/gitlab").raw.includes(token));
const draft={revision:head,files:{...bundle.files.commerce,"skills.md":bundle.files.commerce["skills.md"]+"\nExtra guidance."},title:"Review guidance",branch:"querytide/test"};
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
