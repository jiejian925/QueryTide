/*
 * Boards of saved answers. A board stores what to run and never the numbers, so everyone who opens it sees a new run.
 * Only the owner changes a board. Anyone who can open the site can read one.
 * Each edit is one small operation that is applied to the newest version here, so two open pages cannot undo each other.
 */
const boardLimits={boards:30,tiles:24,undo:10}, reuse=10*60*1000, retry=60*1000, lease=90*1000;
const forms=["answer","chart","both"], widths=[2,3,4,6];
class Refused extends Error{constructor(message,status=400,more){super(message);Object.assign(this,{status,more})}}
const need=(ok,message,status,more)=>{if(!ok)throw new Refused(message,status,more)};
const newId=()=>crypto.randomUUID().replaceAll("-","");
const words=(v,max,label)=>{
  need(typeof v==="string"&&v.trim()&&v.trim().length<=max,"Use 1 to "+max+" characters for the "+label+".");
  return v.trim();
};
const pause=ms=>new Promise(r=>setTimeout(r,ms));
/** The store takes about one write a second to the same object, and refuses the others. */
const tooFast=e=>e.status===429||e.code===10058||/\(10058\)/.test(e.message);
/** Read, change and write one object. A write that lost a race is applied again to what won. */
async function update(env,key,change){
  for(let i=0;i<24;i++){
    const {value,etag}=await read(env.BUCKET,key), next=change(value);
    if(next===value)return value;
    let full=false;
    try{if(await write(env.BUCKET,key,next,etag))return next}
    catch(e){if(!tooFast(e))throw e;full=true}
    await pause(full?300+Math.random()*700:Math.random()*20*Math.min(i+1,10));
  }
  throw new Refused("This board is busy. Try again.",409);
}
/** The earlier turn with what the checks and the AI read of it, and nothing else that a sender may put there. */
function turn(p){
  const plain=Object.fromEntries(Object.entries(pick(p,["question","clarification","metric","group_by","start","end_exclusive","state","filter_value"])).filter(([,v])=>v===null||["string","number","boolean"].includes(typeof v)));
  return {...plain,...(Array.isArray(p.queries)&&{queries:p.queries.map(savedQuery)})};
}
const savedQuery=q=>pick(q||{},["title","sql","parameters","fields","measures","chart"]);
const pick=(o,keys)=>Object.fromEntries(keys.filter(k=>o[k]!==undefined).map(k=>[k,o[k]]));
const only=(o,keys)=>!!o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).every(k=>keys.includes(k));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const released=(rules,metric)=>rules.metrics?.[metric]?.sql?pick(rules.metrics[metric],["description","sql","date"]):null;
const reason=e=>/^(Use |Check |Only |Missing |The query)/.test(e.message||"")?String(e.message).slice(0,300):"The query could not be read.";
/** Every check of a new answer, on a saved one. Nothing is asked of the AI. */
function recheck(pack,{dataset,source}){
  const model=pack.models[dataset], rules=rulesOf(model,dataset), queries=structuredClone(source.queries);
  return {model,rules,queries,...examine(model,rules,dataset,source.question,source.previous,queries)};
}
function layout(x){
  need((x.form===undefined||forms.includes(x.form))&&(x.w===undefined||widths.includes(x.w)),"Choose a listed size and form.");
  return pick(x,["form","w"]);
}
const word=v=>typeof v==="string"&&/^[a-z][a-z0-9_]{0,47}$/.test(v);
/** The page builds a question from its own catalog, so the definitions behind it come from the page too. */
function catalogDefinitions(d,metric){
  need(only(d,Object.keys(d||{}).filter(word))&&Object.hasOwn(d,metric)&&JSON.stringify(d).length<=6000&&
    Object.values(d).every(x=>only(x,["op","description","numerator","denominator"])&&Object.values(x).every(v=>typeof v==="string")),"This question has no definition.");
  return d;
}
/** What a new tile keeps. An answer that carries a warning is refused, whoever sends it. */
function newTile(pack,t){
  need(t&&typeof t==="object"&&Object.hasOwn(pack.models,String(t.dataset)),"Choose an answer to add.");
  const raw=JSON.stringify(t);
  need(raw.length<=60000,"This answer is too large for a board.");
  const {dataset,source:s}=t;
  const tile={id:newId(),dataset,title:words(t.title,200,"title"),form:"both",w:3,...layout(t),saved:new Date().toISOString()};
  if(s?.kind==="plan"){
    const day=v=>/^\d{4}-\d\d-\d\d$/.test(v), value=v=>v==null||typeof v==="string"&&v.length<=80, {plan:p,analysis:a}=s;
    need(dataset!=="commerce"&&only(p,["metric","group_by","start","end_exclusive","state","filter_value"])&&word(p.metric)&&word(p.group_by)&&day(p.start)&&day(p.end_exclusive)&&value(p.state)&&value(p.filter_value)&&
      (a==null||only(a,["operation","limit","minimum","chart"])&&Object.values(a).every(v=>v==null||["string","number"].includes(typeof v))),"This question cannot be saved.");
    return {...tile,source:{kind:"plan",plan:p,...(a&&{analysis:a})},definitions:catalogDefinitions(t.definitions,p.metric)};
  }
  need(["sql","records"].includes(s?.kind)&&Array.isArray(s.queries)&&s.queries.length>0&&s.queries.length<=6&&Number.isInteger(s.show)&&s.queries[s.show],"Choose an answer to add.");
  const source={kind:s.kind,question:words(s.question,800,"question"),show:s.show,...(s.metric&&{metric:words(s.metric,60,"measure")})};
  if(s.kind==="records"){
    // The names are listed so that no statement of the sender's own can reach a reader's database.
    need(dataset!=="commerce"&&s.queries.every(q=>only(q,["title","fields","measures","where","order_by","direction","limit","chart","minimum","change"])),"This answer cannot be saved.");
    return {...tile,source:{...source,queries:s.queries},definitions:{}};
  }
  // A follow-up may take its filters from the answer before it. The same limit decides whether the AI saw that answer.
  const p=only(s.previous,Object.keys(s.previous||{}))?{...s.previous,...(s.previous.queries&&{queries:bare(s.previous.queries)})}:null;
  Object.assign(source,{previous:p&&JSON.stringify(p).length<6000?turn(p):null,queries:s.queries.map(savedQuery),
    ...(s.assumptions&&{assumptions:String(s.assumptions).slice(0,480)})});
  // The definitions stored below are those of today, so an answer from before their release must not get them.
  need(t.revision===pack.revision,"The definitions were released again after this answer. Ask again, then add it.",409,{revision:pack.revision});
  let checked;
  try{checked=recheck(pack,{dataset,source})}catch(e){throw new Refused("This answer no longer passes the query checks. "+reason(e))}
  const shown=checked.queries[s.show];
  need(!shown.warning,"Resolve the check on this answer before you add it. "+(shown.warning||[]).join(" "));
  // Each query keeps the names of its measures. After a new formula, the saved SQL alone no longer tells them.
  const uses=checked.queries.map(q=>[...new Set(Object.values(q.reviewed||{}))].filter(k=>released(checked.rules,k)));
  return {...tile,source,uses,definitions:Object.fromEntries(uses.flat().map(k=>[k,released(checked.rules,k)]))};
}
/** Put a tile before another one, or before the first of several that is still there. */
const place=(tiles,tile,...before)=>{
  const next=before.find(id=>tiles.some(t=>t.id===id)), at=tiles.findIndex(t=>t.id===next);
  return at<0?[...tiles,tile]:[...tiles.slice(0,at),tile,...tiles.slice(at)];
};
/** The tiles with the removed ones back in their places, the last one removed first. */
const whole=b=>(b.removed||[]).reduce((all,r)=>place(all,r.tile,...r.before),b.tiles);
const room=b=>need(b.tiles.length<boardLimits.tiles,"A board holds "+boardLimits.tiles+" tiles. Remove one or start another board.");
const find=(b,id)=>{
  const tile=b.tiles.find(t=>t.id===id);
  need(tile,"Another page removed this tile.",409);
  return tile;
};
/** One edit of a board. The page names tiles by id, so an edit still means the same after someone else's. */
const operations={
  add(b,x){room(b);return {tiles:place(b.tiles,x.made,x.before)}},
  set(b,x){
    const tile=find(b,x.id);
    return {tiles:b.tiles.map(t=>t===tile?{...t,...layout(x)}:t)};
  },
  move(b,x){
    const tile=find(b,x.id);
    return x.before===x.id?{}:{tiles:place(b.tiles.filter(t=>t!==tile),tile,x.before)};
  },
  remove(b,x){
    const at=b.tiles.findIndex(t=>t.id===x.id);
    // Two pages that remove the same tile both got what they asked for.
    if(at<0)return {};
    const all=whole(b).map(t=>t.id);
    return {tiles:b.tiles.filter((_,i)=>i!==at),removed:[{tile:b.tiles[at],before:all.slice(all.indexOf(x.id)+1)},...(b.removed||[])].slice(0,boardLimits.undo)};
  },
  restore(b,x){
    if(b.tiles.some(t=>t.id===x.id))return {};
    const old=(b.removed||[]).find(r=>r.tile.id===x.id);
    need(old,"This tile can no longer be restored.",409);
    room(b);
    return {tiles:place(b.tiles,old.tile,...old.before),removed:b.removed.filter(r=>r!==old)};
  },
  /** The owner asked again. The new answer takes the place, the size and the form of the old one. */
  replace(b,x){
    const {id,w,form}=find(b,x.id);
    return {tiles:b.tiles.map(t=>t.id===id?{...x.made,id,w,form}:t)};
  },
  /** The owner has read the new definition of a question that the page builds, whose number already follows it. */
  accept(b,x){
    const tile=find(b,x.id);
    need(tile.source.kind==="plan","Ask this question again to use the new definition.");
    const definitions=catalogDefinitions(x.definitions,tile.source.plan.metric);
    return {tiles:b.tiles.map(t=>t===tile?{...t,definitions}:t)};
  },
  rename:(b,x)=>({title:words(x.title,80,"board name")}),
};
/** What a reader gets: nothing that was removed, and `stale` on a generated answer that was saved under other definitions. */
async function readable(env,{removed,...b}){
  // A board can be read without the released definitions. Its tiles then report the problem.
  const pack=await activeModels(env).catch(()=>null), rules={};
  const stale=t=>pack?.models[t.dataset]&&t.source.kind==="sql"&&Object.entries(t.definitions).some(([metric,was])=>!same(was,released(rules[t.dataset]??=rulesOf(pack.models[t.dataset],t.dataset),metric)));
  return {...b,tiles:b.tiles.map(t=>stale(t)?{...t,stale:true}:t)};
}
const failure=e=>overLimit(e)?"This query exceeded the cloud database time limit.":e.database?"The cloud database could not run this query.":"The board could not be reached. Try again.";
/** Run on the cloud database, and keep the rows or the failure for the readers after this one. */
async function runOnce(env,key,model,compiled,queries){
  const started=Date.now();
  // A failed save must not lose the run.
  const keep=async x=>{try{await env.BUCKET.put(key,JSON.stringify(x))}catch{}return x};
  try{return await keep({ran:Date.now(),results:await runCloud(env,model,compiled,queries)})}
  catch(e){
    // Another reader's rows that came meanwhile are better than this failure.
    const rows=(await read(env.BUCKET,key).catch(()=>({}))).value;
    if(rows?.ran>=started)return rows;
    await keep({failed:Date.now(),detail:failure(e)});
    throw e;
  }
}
/** Run a tile. The other datasets run in the reader's browser, which gets the checked statements here. */
async function runTile(env,tile){
  const pack=await activeModels(env);
  let checked;
  try{checked=recheck(pack,tile)}
  catch(e){throw new Refused("This saved query no longer passes the checks, so it was not run. "+reason(e),422)}
  const {model,rules,queries,compiled}=checked;
  // `shown` marks what the number of the tile depends on. The full answer has the other queries too.
  const changed=Object.entries(tile.definitions).map(([metric,was])=>({metric,was,now:released(rules,metric),shown:tile.uses[tile.source.show].includes(metric)})).filter(x=>!same(x.was,x.now));
  for(const [i,q] of queries.entries()){
    const own=changed.filter(x=>tile.uses[i].includes(x.metric));
    if(own.length)q.warning=[...(q.warning||[]),...own.map(({metric,now})=>"The definition of "+metric.replaceAll("_"," ")+(now?" changed":" was withdrawn")+" after this answer was saved. The number still uses the earlier one.")];
  }
  const answer={queries,changed,revision:pack.revision,ran:Date.now()};
  if(tile.dataset!=="commerce")return answer;
  // The cloud database is shared and counts every row it reads, so readers cannot make a saved query run there more often.
  const key="board-runs/"+await digest(JSON.stringify([pack.revision,tile.source.queries]));
  let last;
  for(let i=0;;i++){
    // The place in the queue has its own object, because the store refuses two quick writes to the same one.
    const [{value},{value:busy,etag}]=await Promise.all([read(env.BUCKET,key),read(env.BUCKET,key+"-busy")]), now=Date.now();
    if(value?.ran>now-reuse){last=value;break}
    need(!(value?.failed>now-retry),value?.detail,503);
    // One reader runs it, and the others wait for those rows. A run that never ended gives up its place.
    const running=busy?.at>now-lease&&!((value?.ran??value?.failed)>=busy.at);
    if(!running&&await write(env.BUCKET,key+"-busy",{at:now},etag).catch(e=>{if(!tooFast(e))throw e})){last=await runOnce(env,key,model,compiled,queries);break}
    need(i<12,"This answer is still running. Try again in a moment.",503);
    await pause(250*(i+1));
  }
  // The rows may be a few minutes old. What the checks say about them is always new.
  return {...answer,ran:last.ran,results:last.results.map((r,i)=>({...r,receipt:queries[i].receipt,reviewed:queries[i].reviewed,warning:queries[i].warning}))};
}
const unlist=(env,id)=>update(env,"board-list",list=>list?.ids.includes(id)?{ids:list.ids.filter(x=>x!==id)}:list);
async function boardsAPI(r,env,path,isAdmin){
  const [,,id,action,tileId]=path.split("/"), key="boards/"+id;
  const stored=async()=>{
    const {value}=await read(env.BUCKET,key);
    need(value&&!value.deleted,value?"The owner deleted this board.":"This board does not exist. Check the link.",404);
    return value;
  };
  try{
    need(id===undefined||/^[a-f0-9]{32}$/.test(id),"This board does not exist. Check the link.",404);
    if(r.method==="GET"){
      if(id===undefined){
        const {value}=await read(env.BUCKET,"board-list");
        const all=await Promise.all((value?.ids||[]).map(async x=>(await read(env.BUCKET,"boards/"+x)).value));
        return json({boards:all.filter(b=>b&&!b.deleted).map(b=>({id:b.id,title:b.title,tiles:b.tiles.length,updated:b.updated}))});
      }
      const board=await stored();
      if(action===undefined)return json({board:await readable(env,board)});
      const tile=board.tiles.find(t=>t.id===tileId);
      need(action==="run"&&tile?.source.kind==="sql","The owner removed this tile.",404);
      return json(await runTile(env,tile));
    }
    need(isAdmin,"Only the owner can change boards.",403);
    need(action===undefined,"Not found",404);
    const now=new Date().toISOString();
    if(id&&r.method==="DELETE"){
      // What stays marks the board as deleted, so a late edit from another page cannot bring it back.
      // The list comes first here too. If the second write fails, the board is still there to delete again.
      await unlist(env,id);
      const old=await update(env,key,b=>!b||b.deleted?b:{deleted:now});
      need(old,"This board does not exist.",404);
      return json({deleted:true});
    }
    const raw=await r.text();
    need(raw.length<=80000,"This change is too large.");
    let body;
    try{body=JSON.parse(raw)}catch{}
    need(body&&typeof body==="object","Invalid change.");
    need(!secret.test(JSON.stringify(body)),"Remove credentials before saving.");
    const made=body.tile?newTile(await activeModels(env),body.tile):undefined, added=made&&{added:made.id};
    if(!id&&r.method==="POST"){
      const board={id:newId(),title:words(body.title,80,"board name"),version:1,updated:now,tiles:made?[made]:[]};
      // The list comes first. An id without its board is skipped, and a board without its id could never be found.
      await update(env,"board-list",list=>{
        const ids=list?.ids||[];
        need(ids.length<boardLimits.boards,"The site holds "+boardLimits.boards+" boards. Delete one first.");
        return {ids:[...ids,board.id]};
      });
      try{await update(env,"boards/"+board.id,()=>board)}
      // Without its board the id would still count towards the limit.
      catch(e){await unlist(env,board.id).catch(()=>{});throw e}
      return json({board,...added});
    }
    need(id&&r.method==="PATCH","Unsupported request.",405);
    need(typeof body.op==="string"&&Object.hasOwn(operations,body.op)&&["add","replace"].includes(body.op)===!!made,"Unsupported change.");
    const board=await update(env,key,b=>{
      need(b&&!b.deleted,"The owner deleted this board.",404);
      const next=operations[body.op](b,{...body,made});
      return Object.keys(next).length?{...b,...next,version:b.version+1,updated:now}:b;
    });
    return json({board:await readable(env,board),...(body.op==="replace"?{added:body.id}:added)});
  }catch(e){
    if(e instanceof Refused)return json({detail:e.message,...e.more},e.status);
    console.warn("Board failure",r.method,action||"",String(e.message).slice(0,120));
    return fail(failure(e),503);
  }
}
