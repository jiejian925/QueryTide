import {parseDocument} from "yaml";
import {expression} from "./sql.mjs";
import {formulas} from "./guard.mjs";
import {statement} from "./analysis.mjs";
import {load,schemaText} from "./pieces.mjs";
import {definition,faultOf,reviewedCases,wording} from "./reviewed.mjs";
import {createRemoteJWKSet,jwtVerify} from "jose";
const project="90796439", enc=encodeURIComponent;
const host="https://gitlab.com/api/v4", base=host+"/projects/"+project;
const keys=createRemoteJWKSet(new URL("https://gitlab.com/oauth/discovery/keys"));
const credential="integration/gitlab", stage="models/stage", production="models/active";
const decodeText=b=>new TextDecoder().decode(b);
const encodeText=s=>new TextEncoder().encode(s);
const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const safe=(ok,msg)=>{if(!ok)throw new Error(msg)};
const read=async(env,key)=>{
  const o=await env.BUCKET.get(key);
  return {data:o?await o.json():null,etag:o?.etag};
};
async function save(env,key,data,etag){
  const ok=await env.BUCKET.put(key,JSON.stringify(data),{onlyIf:etag?{etagMatches:etag}:{etagDoesNotMatch:"*"}});
  safe(ok,"Another release arrived. Refresh before retrying.");
}
const respond=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private,no-store"}});
async function crypt(env,value,encrypt){
  const key=await crypto.subtle.importKey("raw",bytes(env.STUDIO_KEY),"AES-GCM",false,["encrypt","decrypt"]);
  const iv=encrypt?crypto.getRandomValues(new Uint8Array(12)):new Uint8Array(value.iv);
  const params={name:"AES-GCM",iv,additionalData:encodeText("querytide/gitlab/"+project)};
  if(encrypt)return {iv:Array.from(iv),box:Array.from(new Uint8Array(await crypto.subtle.encrypt(params,key,encodeText(value))))};
  return decodeText(await crypto.subtle.decrypt(params,key,new Uint8Array(value.box)));
}
function client(token){
  return async (path,payload)=>{
    const url=path==="/personal_access_tokens/self"?host+path:base+path;
    const r=await fetch(url,{method:payload?"POST":"GET",redirect:"error",signal:AbortSignal.timeout(15000),
      headers:{"PRIVATE-TOKEN":token,"Content-Type":"application/json"},body:payload?JSON.stringify(payload):undefined});
    safe(r.ok,"GitLab returned HTTP "+r.status+". Check membership, scope and token expiry.");
    return r.json();
  };
}
// Each reviewed answer adds its test to checks.json, so that file may grow. bundle.py has the same limit.
const clean=(text,name)=>typeof text==="string"&&text.length<=(name==="checks.json"?500000:65536)&&!!text.trim()&&!/glpat-|github_pat_|sk-(or-v1-)?[a-z0-9]{16}|PRIVATE KEY/i.test(text);
/** The schema as the AI reads it. The scope lists words for the checks after a query, and its dates and roles are in skills.md. */
export function guidance(yaml){
  const doc=parseDocument(yaml), pairs=doc.contents?.items||[], at=pairs.findIndex(p=>String(p.key)==="scope");
  if(at<0)return yaml;
  if(!doc.contents.flow){
    // Cut the text itself, so that the rest keeps its layout.
    const from=pairs[at].key.range[0], to=pairs[at+1]?pairs[at+1].key.range[0]:yaml.length;
    return yaml.slice(0,from)+yaml.slice(to);
  }
  doc.delete("scope");
  return String(doc);
}
/** Files written before metrics had dates use the dates shipped with this build. */
export const dated=(metrics,shipped)=>Object.fromEntries(Object.entries(metrics).map(([k,m])=>[k,m?.sql&&shipped[k]?.date?{date:shipped[k].date,...m}:m]));
const isList=(x,ok)=>Array.isArray(x)&&x.length>0&&x.every(ok);
const isMap=(x,ok)=>!!x&&typeof x==="object"&&!Array.isArray(x)&&Object.values(x).every(ok);
const isWord=x=>typeof x==="string"&&!!x.trim();
const isDay=x=>typeof x==="string"&&/^\d{4}-\d\d-\d\d$/.test(x)&&new Date(x+"T00:00:00Z").toJSON()?.startsWith(x);
/**
 * Every part of the scope has the shape that the checks read, every column in it exists, and every date that is named
 * is declared and has days. A metric without a date uses the default one.
 */
function scoped({scope,tables,metrics,coverage}){
  const {default_date:first,dates,roles={},words={},values={},numbers={},sides={},filters=[]}=scope;
  const spans=isMap(dates,d=>isMap(d,x=>!!x)&&["day","year","month","monthday"].some(k=>k in d)&&
    ["day","year","month","monthday","words"].every(k=>!(k in d)||isList(d[k],isWord))&&
    isDay(d.from??coverage[0])&&isDay(d.through??coverage[1])&&(d.from??coverage[0])<=(d.through??coverage[1]));
  const text=x=>isWord(x)||typeof x==="number";
  if(!spans||!isMap(roles,r=>isMap(r,x=>isList(x,isWord)))||!isMap(words,x=>isList(x,isWord))||!isMap(sides,x=>isList(x,isWord))||
    !isMap(numbers,x=>isList(x,Number.isFinite)&&x.length<3)||!isMap(values,x=>isList(x,v=>text(v)||isList(v,text)))||!Array.isArray(filters)||!filters.every(isWord))return false;
  try{filters.forEach(expression)}catch{return false}
  const columns=[...Object.values(dates).flatMap(d=>["day","year","month","monthday"].flatMap(k=>d[k]||[])),
    ...Object.keys(roles),...Object.values(roles).flatMap(Object.keys),...Object.keys(values),...Object.keys(sides),...Object.keys(words).filter(k=>!["any","lacks"].includes(k))];
  return [first,...Object.values(metrics).flatMap(m=>m?.date||[])].every(d=>Object.hasOwn(dates,d))&&columns.every(ref=>{
    const [t,c]=ref.split(".");
    return Object.entries(tables).some(([name,list])=>(t==="*"||t===name)&&(!c||list.includes(c)));
  });
}
export function validateFiles(db,files,reference){
  const names=Object.keys(reference.files[db]);
  safe(names.length===Object.keys(files).length && names.every(n=>clean(files[n],n)),"Keep the model files complete and free of credentials.");
  const yaml=schemaText(files);
  safe(yaml.length+files["skills.md"].length<32000,"Keep the model under 32,000 characters.");
  const model=load(yaml),expected=reference.models[db];
  safe(model.dataset===db && model.dialect==="sqlite","Dataset or SQL dialect mismatch.");
  safe(JSON.stringify(model.tables)===JSON.stringify(expected.tables),"Physical columns differ from the deployed database.");
  safe(JSON.stringify(model.coverage)===JSON.stringify(expected.coverage),"Date coverage differs from the warehouse.");
  safe(model.grain && Object.keys(model.metrics||{}).length && model.relationships?.length && files["skills.md"].length>50,"Missing grain, relationships, metrics or analysis guidance.");
  for(const link of model.relationships)for(const pair of link.split(" AND ")){
    const ends=pair.split(" = ");
    safe(ends.length===2&&ends.every(x=>{
      const [t,c,extra]=x.split(".");
      return !extra && Object.hasOwn(model.tables,t)&&model.tables[t].includes(c)
    }),"A join key is missing from the physical schema.");
  }
  for(const [t,sets] of Object.entries(model.keys||{}))
    safe(Object.hasOwn(model.tables,t)&&Array.isArray(sets)&&sets.length&&sets.every(k=>Array.isArray(k)&&k.length&&k.every(c=>model.tables[t].includes(c))),"A unique key is missing from the physical schema.");
  if(model.scope)safe(scoped(model),"A date, role or word of the scope is missing from the physical schema.");
  try{formulas(model)}catch{safe(false,"A metric formula does not match the physical schema.")}
  const tests=JSON.parse(files["checks.json"]);
  safe(Array.isArray(tests)&&tests.length&&tests.every(t=>t.question&&t.reference&&Array.isArray(t.expected)),"Include a reviewed test with expected results.");
  const fault=faultOf(tests), reviewed=reviewedCases(tests);
  safe(!fault,fault);
  // A changed metric is no fault: its reviewed answers wait until they are checked again.
  for(const x of reviewed)statement(model,{...x,parameters:[]});
  for(const n of names.filter(n=>n.endsWith(".yml")&&n!=="schema.yml"))load(files[n]);
  return {...expected,yaml,skills:files["skills.md"],reviewed,
    // Files written before keys existed use the keys and formulas shipped with this build.
    ...(model.keys&&{keys:model.keys,metrics:model.scope?model.metrics:dated(model.metrics,expected.metrics)}),...(model.scope&&{scope:model.scope})};
}
function checked(data,reference){
  const models={};
  for(const db of Object.keys(reference.models)){
    models[db]=validateFiles(db,data.files[db],reference);
  }
  return {revision:data.revision,pipeline:Number(data.pipeline),models,files:data.files};
}
const sameNames=(a,b)=>Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(n=>Object.hasOwn(b,n));
async function snapshot(env,reference){
  const {data,etag}=await read(env,stage);
  // Files stored under another layout, by an earlier or a later build of the site, cannot be edited with this one.
  const fits=data&&Object.entries(reference.files).every(([db,files])=>sameNames(files,data.files[db]||{}));
  return {data:fits&&data.pipeline>=reference.pipeline?data:reference,etag};
}
async function publish(env,bundle,reference,expected){
  const {data,etag}=await read(env,production);
  const live=data||reference;
  safe(!expected||expected===live.revision,"Production changed. Refresh and review.");
  const previous=[{revision:live.revision,models:live.models,pipeline:live.pipeline},...(live.previous||[])]
    .filter(x=>x.revision!==bundle.revision).slice(0,4);
  await save(env,production,{revision:bundle.revision,pipeline:bundle.pipeline,models:bundle.models,previous},etag);
}
/** GitLab through the token that the owner stored, with the head of the protected main branch. */
async function connected(env){
  const {data}=await read(env,credential);
  safe(data?.info,"Connect GitLab for on-demand repository access.");
  const api=client(await crypt(env,data,false));
  const main=await api("/repository/branches/main");
  safe(main.protected,"Protect the main branch first.");
  return {api,head:main.commit.id};
}
async function passing({api,head},snap){
  const [pipe]=await api("/pipelines?ref=main&sha="+enc(head)+"&source=push&per_page=1");
  safe(pipe?.sha===head&&pipe.status==="success","Main has no passing pipeline for this exact revision.");
  const jobs=await api("/pipelines/"+pipe.id+"/jobs?per_page=100");
  safe(["schema_contracts","querytide_model"].every(n=>jobs.some(j=>j.name===n&&j.status==="success")),"Required project checks have not passed.");
  safe(pipe.id>=snap.pipeline,"A newer snapshot is already available.");
  return pipe;
}
/** The model files of the main branch, read from GitLab when the stored ones are older. */
async function refreshed(env,reference,{api,head},pipe,current){
  if(head===current.data.revision&&pipe.id<=current.data.pipeline)return current.data;
  const files={};
  for(const [name,folder] of Object.entries(reference.files)){
    files[name]={};
    await Promise.all(Object.keys(folder).map(async f=>{
      const file=await api("/repository/files/"+enc("querytide/"+name+"/"+f)+"?ref="+enc(head));
      files[name][f]=decodeText(bytes(file.content.replace(/\s/g,"")));
    }));
  }
  const snap=checked({revision:head,pipeline:pipe.id,files},reference);
  await save(env,stage,snap,current.etag);
  return snap;
}
/** Commit files to a new branch and open its merge request. */
async function propose({api,head},db,branch,title,files,description){
  const c=await api("/repository/commits",{branch,start_sha:head,commit_message:title,
    actions:Object.entries(files).map(([n,content])=>({action:"update",file_path:"querytide/"+db+"/"+n,content}))});
  try{
    const mr=await api("/merge_requests",{source_branch:branch,target_branch:"main",title,description});
    return {commit:c.id,merge:mr.iid,branch,url:mr.web_url};
  }catch{return {commit:c.id,branch,warning:"Branch pushed. Open a merge request in GitLab."}}
}
export const joins=yaml=>load(yaml).relationships;
/** The main branch as last read, which is where a corrected answer goes. */
export const mainFiles=async(env,reference)=>(await snapshot(env,reference)).data;
/** checks.json with one line for each part of a reviewed case, so that a merge request shows what changed. */
const written=tests=>"[\n"+tests.map(t=>t.review?"{\n"+Object.entries(t).map(([k,v])=>"  "+JSON.stringify(k)+": "+JSON.stringify(v)).join(",\n")+"\n}":JSON.stringify(t)).join(",\n")+"\n]\n";
/**
 * Send a corrected answer to GitLab: one case for each query, with its test. `earlier` is the question of the reviewed
 * answer that this one replaces, if any. The metric definitions are those of the main branch at this moment.
 */
export async function sendReview(env,reference,db,{question,earlier,cases}){
  const lab=await connected(env), current=await snapshot(env,reference);
  const snap=await refreshed(env,reference,lab,await passing(lab,current.data),current);
  const tests=JSON.parse(snap.files[db]["checks.json"]), replaced=[earlier,question].filter(Boolean).map(wording);
  const kept=tests.filter(t=>!t.review||!replaced.includes(wording(t.question)));
  const next=cases.map(({review,...x})=>({question,...x,review:{...review,definition:definition(snap.models[db],review.metrics)}}));
  const text=written([...kept,...next]);
  validateFiles(db,{...snap.files[db],"checks.json":text},reference);
  const short=question.length>60?question.slice(0,59)+"…":question;
  return propose(lab,db,"querytide/answer-"+db+"-"+Date.now().toString(36),"fix("+db+"): review the answer to “"+short+"”",{"checks.json":text},
    "Adds a reviewed answer from QueryTide Studio.\n\nThe question, the accepted SQL and a small test are in `querytide/"+db+"/checks.json`. After release, QueryTide gives this answer to the same question without an AI call.");
}
export async function pipeline(request,env,reference,sync){
  let step="payload";
  try{
    const data=await request.json();
    const token=data.identity||request.headers.get("authorization")?.replace(/^Bearer /,"");
    step=token?"signature":"missing-identity";
    const {payload:p}=await jwtVerify(token,keys,{issuer:"https://gitlab.com",audience:"https://querytide.vibrantgoldfish3.chatgpt.site",algorithms:["RS256"],maxTokenAge:900});
    step="claims";
    safe(String(p.project_id)===project && p.ref_type==="branch" && p.ref==="main" &&
      String(p.ref_protected)==="true" && p.pipeline_source==="push"&&p.sha&&p.sha===data.revision&&Number.isSafeInteger(+p.pipeline_id),"Identity mismatch");
    step="validation";
    // Earlier release artifacts contain only model files. Accept only an exact match to the reviewed snapshot.
    if(!data.files){
      safe(data.revision===reference.revision&&JSON.stringify(data.models)===JSON.stringify(reference.models),"Legacy artifact mismatch");
      data.files=reference.files;
    }
    const bundle=checked({...data,pipeline:p.pipeline_id},reference);
    const current=await snapshot(env,reference);
    if(bundle.pipeline<current.data.pipeline)return respond({detail:"Superseded revision"},409);
    step="save";
    if(sync || bundle.pipeline>current.data.pipeline)await save(env,stage,bundle,current.etag);
    if(!sync)await publish(env,bundle,reference);
    return respond({revision:bundle.revision});
  }catch(e){
    console.error("Studio CI",step,String(e.code||"rejected").slice(0,60));
    return respond({detail:"Protected GitLab release required"},403);
  }
}
export async function studioAPI(request,env,reference){
  try{
    const body=await request.json();
    const {action,db}=body;
    safe(Object.hasOwn(reference.files,db),"Unknown project.");
    const cred=await read(env,credential);
    let info=cred.data?.info;
    const current=await snapshot(env,reference);
    let snap=current.data;
    const live=(await read(env,production)).data||reference;
    const status=()=>respond({revision:snap.revision,pipeline:snap.pipeline,files:snap.files[db],production:live.revision,
      active:{yaml:live.models[db].yaml,skills:live.models[db].skills},
      history:(live.previous||[]).map(x=>x.revision),connection:info||null});
    if(action==="open")return status();
    if(action==="connect"){
      safe(typeof body.token==="string"&&body.token.length>=18&&body.token.length<=300,"Provide a GitLab API token.");
      const api=client(body.token);
      const [repo,self]=await Promise.all([api(""),api("/personal_access_tokens/self")]);
      safe(String(repo.id)===project && repo.default_branch==="main" && self.active && self.scopes?.includes("api"),"A valid api scope token with project access is required.");
      info={name:self.name,expires:self.expires_at};
      await save(env,credential,{info,...await crypt(env,body.token,true)},cred.etag);
      return status();
    }
    if(action==="disconnect"){
      if(cred.etag)await save(env,credential,{},cred.etag);
      info=null;
      return status();
    }
    if(action==="restore"){
      const prior=live.previous?.find(x=>x.revision===body.target);
      safe(prior && body.expected===live.revision,"Select a verified prior release.");
      await publish(env,prior,reference,body.expected);
      return respond({revision:prior.revision});
    }
    if(action==="validate"){
      validateFiles(db,body.files,reference);
      return respond({ok:true});
    }
    const lab=await connected(env), {head}=lab;
    if(action==="push"){
      validateFiles(db,body.files,reference);
      safe(head===body.revision&&head===snap.revision,"Main has changed. Keep your draft and refresh before committing.");
      const branch=body.branch;
      safe(typeof branch==="string"&&/^querytide\/[a-z][a-z0-9_-]{2,56}$/.test(branch),"Use querytide/ followed by a new branch name.");
      const changes=Object.keys(snap.files[db]).filter(n=>snap.files[db][n]!==body.files[n]);
      safe(changes.length,"No changes to commit.");
      const title=String(body.title||"").trim();
      safe(clean(title)&&title.length<=120,"Enter a short commit title.");
      const sent=await propose(lab,db,branch,title,Object.fromEntries(changes.map(n=>[n,body.files[n]])),"QueryTide Studio · "+db+" · "+changes.join(", "));
      return respond(sent);
    }
    safe(action==="refresh"||action==="promote","Unsupported operation.");
    const pipe=await passing(lab,snap);
    if(action==="promote"){
      safe(head===body.revision&&head===snap.revision&&pipe.id===snap.pipeline&&body.expected===live.revision,"Main has changed. Refresh and review before promoting.");
      await publish(env,snap,reference,body.expected);
      return respond({revision:head});
    }
    snap=await refreshed(env,reference,lab,pipe,current);
    return status();
  }catch(e){
    return respond({detail:said(e)},400);
  }
}
/** The reason in words for the owner. Any other error could quote a file or a request. */
export const said=e=>/^(GitLab returned|Connect GitLab|Another release|Main has|Required project|Use querytide|A valid api|No changes|A join|A unique key|A date, role|A metric formula|Physical columns|Date coverage|Dataset or|Include a reviewed|Missing grain|Keep the model|Enter a short|Production changed|Check the (?:wordings|date|shape) of|Two reviewed|Protect the)/.test(e.message)?e.message:"Request failed. Check the model syntax, connection and revision.";
