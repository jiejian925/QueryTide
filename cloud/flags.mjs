/*
 * Flagged answers and the owner's queue. A visitor names a reason and never signs in. The site keeps the question, the SQL
 * and the rows it had itself, not what the visitor's page says they were.
 */
const flagLimit=5, queueSize=200, shownRows=50;
const listOf=async env=>(await read(env.BUCKET,"flags/index")).value?.items||[];
const isWaiting=x=>x.state==="open";
const waiting=async env=>(await listOf(env)).filter(isWaiting).length;
const setIndex=(env,next)=>update(env,"flags/index",x=>{
  return {items:next(x?.items||[])};
});
const sqlOf=queries=>queries.map(q=>q.sql);
const sameList=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

async function flag(r,env){
  const allowance=await quota(r,env,true,Date.now(),"flags/limit/",flagLimit);
  if(allowance.unavailable)return fail("Your answer could not be flagged. Try again later.",503);
  if(allowance.blocked)return json({detail:"You have flagged "+flagLimit+" answers. You can flag more later.",reset:allowance.reset},429,{"Retry-After":String(Math.ceil((allowance.reset-Date.now())/1000))});
  const raw=await r.text();
  if(raw.length>40000)return fail("Check your flag.",400);
  const input=JSON.parse(raw), note=typeof input.note==="string"?input.note.trim():"";
  if(!Object.hasOwn(reasons,input.reason||"")||note.length>300||!Array.isArray(input.sql))return fail("Choose a reason.",400);
  const asked=await asking(env,input);
  if(!asked)return fail("Check your question.",400);
  const answer=input.review?await reviewedAnswer(env,asked):(await savedAnswer(env,asked.key))?.body;
  // The page may show the answer from before a correction, when the corrected query did not run in the browser.
  const shown=answer&&[answer.decision,answer.fallback].find(x=>x&&sameList(sqlOf(x.queries),input.sql));
  if(!shown)return fail("This answer has been replaced since. Ask the question again, then flag the new answer.",409);
  const {db,question}=asked, now=Date.now();
  const id=(await digest(JSON.stringify([db,wording(question),input.sql]))).slice(0,24);
  const reason={reason:input.reason,note,at:now};
  const old=(await listOf(env)).find(x=>x.id===id);
  if(!old&&await waiting(env)>=queueSize)return fail("Too many answers are waiting to be checked. Try again later.",503);
  const record=await update(env,"flags/"+id,x=>({
    ...(x||{id,dataset:db,question,previous:asked.previous,first:now,queries:shown.queries,assumptions:shown.assumptions||"",
      ...(answer.review&&{review:answer.review}),
      ...(db==="commerce"&&{results:answer.results.map(({rows,...x})=>({...x,rows:rows.slice(0,shownRows),cut:rows.length>shownRows}))})}),
    count:(x?.count||0)+1,reasons:[...(x?.reasons||[]),reason].slice(-20)}));
  await setIndex(env,items=>[...items.filter(x=>x.id!==id),
    {...(items.find(x=>x.id===id)||{state:"open"}),id,dataset:db,question,count:record.count,reason:input.reason,last:now}]);
  return json({flagged:true});
}

/** Reviewed answers whose metric definition has changed since. They are not given until the owner checks them again. */
function toCheckAgain({models,files}){
  return Object.entries(models).flatMap(([db,model])=>{
    const groups=new Map();
    for(const x of model.reviewed||[])groups.set(x.question,[...(groups.get(x.question)||[]),x]);
    const tests=JSON.parse(files[db]["checks.json"]);
    return [...groups].filter(([,list])=>!list.every(x=>current(model,x))).map(([question,list])=>({dataset:db,question,on:list[0].on,variants:list[0].variants,
      queries:list.map(x=>({title:x.title,sql:x.sql,chart:x.chart,wrong:tests.find(t=>t.review&&t.question===question&&t.reference===x.sql)?.wrong}))}));
  });
}
const isText=(x,most)=>typeof x==="string"&&!!x.trim()&&x.length<=most;
/** Read the owner's queries as the site reads those of the AI, against the main branch. Throws when one is refused. */
function readQueries(model,db,question,list){
  if(!isText(question,800)||!Array.isArray(list)||!list.length||list.length>4||!list.every(x=>isText(x?.sql,6000)))throw Error("Check the question and its queries.");
  const queries=list.map(x=>{
    const sql=x.sql.trim().replace(/;$/,"").trim(), {fields,measures,reviewed}=inspect(model,sql);
    // A measure with a formula of its own may repeat any metric, so then the answer depends on all of them.
    const metrics=measures.length&&measures.every(m=>reviewed[m])?[...new Set(measures.map(m=>reviewed[m]))].sort():[];
    return {title:isText(x.title,120)?x.title.trim():"Result",sql,parameters:[],fields,measures,chart:isText(x.chart,20)?x.chart:undefined,metrics};
  });
  const {compiled}=examine(model,model,db,question,null,queries);
  return {queries,compiled};
}
async function reviewDesk(r,env){
  try{
    const raw=await r.text();
    if(raw.length>400000)return fail("This correction is too long.",400);
    const body=JSON.parse(raw), {action}=body;
    const record=async()=>{
      const value=/^[a-f0-9]{24}$/.test(body.id||"")?(await read(env.BUCKET,"flags/"+body.id)).value:null;
      if(!value)throw Error("This flag is gone.");
      return value;
    };
    const drop=async ids=>{
      if(!ids.length)return;
      await setIndex(env,items=>items.filter(x=>!ids.includes(x.id)));
      await Promise.all(ids.map(id=>env.BUCKET.delete("flags/"+id)));
    };
    if(action==="list"){
      const live=await activeModels(env), items=await listOf(env);
      // A correction leaves the queue once the site gives it.
      const done=items.filter(x=>x.state==="sent"&&sameList((reviewedFor(rulesOf(live.models[x.dataset],x.dataset),x.sent.question)||[]).map(q=>q.sql),x.sent.sql));
      await drop(done.map(x=>x.id));
      const main=await mainFiles(env,studioBase());
      return json({items:items.filter(x=>!done.includes(x)).sort((a,b)=>b.last-a.last),again:toCheckAgain(main)});
    }
    if(action==="open"){
      const x=await record(), main=await mainFiles(env,studioBase()), asked=wording(x.question);
      // A question that already has a reviewed answer opens as that answer, so that a correction replaces it and keeps its wordings.
      const known=main.models[x.dataset].reviewed?.find(q=>wordings(q).some(w=>wording(w)===asked));
      return json({...x,asked:x.question,question:known?.question||x.question,variants:known?.variants||[],queries:x.queries.map(q=>({...q,sql:inline(q.sql,q.parameters),parameters:[]}))});
    }
    if(action==="dismiss"){
      await record();
      await drop([body.id]);
      return json({dismissed:true});
    }
    const main=await mainFiles(env,studioBase()), db=body.dataset;
    if(!Object.hasOwn(main.models,db||""))return fail("Unknown dataset.",400);
    const model=rulesOf(main.models[db],db), {queries,compiled}=readQueries(model,db,body.question,body.queries);
    if(action==="check"){
      const shape={tables:model.tables,keys:model.keys,relationships:joins(main.files[db]["schema.yml"])};
      const answer={queries:queries.map(({metrics,...x})=>x),compiled,shape};
      if(db!=="commerce")return json(answer);
      const wrong=(Array.isArray(body.wrong)?body.wrong:[]).filter(x=>typeof x==="string").slice(0,4);
      const real={}, all=async sql=>(await env.DB.prepare(sql).bind().all()).results;
      const parts=used(shape,...queries.map(x=>x.sql),...wrong);
      for(const t of parts.tables)real[t]=await all(spread(t,parts.columns[t],(await all("select max(rowid) as n from "+t))[0].n));
      return json({...answer,results:await runCloud(env,model,compiled,queries),real});
    }
    if(action==="send"){
      const variants=(Array.isArray(body.variants)?body.variants:[]).filter(x=>isText(x,800)).map(x=>x.trim());
      // The owner's own day, which is never more than one off from this one.
      const on=Math.abs(Date.parse(body.on+"T12:00:00Z")-Date.now())<36*3600000?body.on:new Date().toISOString().slice(0,10);
      const cases=queries.map((q,i)=>{
        const {sample,expected,full,wrong}=body.queries[i];
        if(!sample||typeof sample!=="object"||!Array.isArray(expected))throw Error("Compare the results before you send this answer.");
        return {sample,reference:q.sql,expected,...(Array.isArray(full)&&full.length<=20&&{full}),...(isText(wrong,8000)&&{wrong}),
          review:{on,variants,title:q.title,fields:q.fields,measures:q.measures,...(q.chart&&{chart:q.chart}),metrics:q.metrics}};
      });
      const question=body.question.trim();
      const sent=await sendReview(env,studioBase(),db,{question,earlier:isText(body.earlier,800)?body.earlier:undefined,cases});
      if(body.id)await setIndex(env,items=>items.map(x=>x.id===body.id?{...x,state:"sent",merge:sent.merge,url:sent.url,sent:{question,variants,sql:sqlOf(queries)}}:x));
      return json(sent);
    }
    return fail("Unknown action.",400);
  }catch(e){
    const message=String(e.message||"");
    // What the query checks say is written for a reader. A database error names the column or table that is missing.
    const plain=/^(Use |Check |Only |Missing |The query|This flag|Compare )/.test(message)?message:message.includes("D1_ERROR")?"The query did not run. "+message.replace(/^D1_ERROR:\s*/,"").slice(0,200):said(e);
    return fail(plain,400);
  }
}
