// The two models a person can choose. The page sends only a name from this table, never an address, model ID or price.
const providers={
  free:{
    name:"OpenRouter",secret:"OPENROUTER_API_KEY",url:"https://openrouter.ai/api/v1/chat/completions",
    // Free models only, strongest first. OpenRouter moves to the next when one is busy or down. GLM 5.3 ranks highest
    // of those that OpenRouter's benchmarks cover, and is often busy. Particle-1 has answered QueryTide's questions. The free router then picks any free model at random.
    // A paid name in this list would cost money. The zero price cap refuses it too.
    // Most free hosts keep prompts and some train on them, so a rule against that would leave GLM 5.3 almost alone.
    request:{models:["z-ai/glm-5.3:free","particle-ai/particle-1:free","openrouter/free"],temperature:0,response_format:{type:"json_object"},max_tokens:16000,
      reasoning:{effort:"high",exclude:true},
      provider:{max_price:{prompt:0,completion:0},require_parameters:true}},
    // The reply names the model that OpenRouter used. Without a name or a cost of 0 it cannot be trusted to be free.
    accepts:body=>typeof body.model==="string"&&!!body.model&&body.usage?.cost===0
  },
  deepseek:{
    name:"DeepSeek",secret:"TOK_API_KEY",url:"https://tok.my/v1/chat/completions",
    // It ignores temperature while it thinks.
    request:{model:"deepseek-v4.1-flash-1214",response_format:{type:"json_object"},max_tokens:16000,thinking:{type:"enabled"},reasoning_effort:"high"},
    // The same request can take 4 seconds or 11, so a new question is sent twice and the first checked answer is shown.
    // Thinking off (reasoning_effort "none") took about 2 seconds, and gave 3 wrong answers to 20 unseen questions.
    twice:true,
    accepts:()=>true
  }
};
const level="High", firstCall=90000, wholeQuestion=150000;
/** A model that could not answer. `sent` is false when the question never left this server. */
class ModelFailure extends Error{
  constructor(reason,{reset,sent=true}={}){super(reason);Object.assign(this,{reason,reset,sent})}
}
/** A reply without a whole answer in it. The model may try once more. */
class CutOff extends Error{}
const nextDay=()=>new Date(Date.now()).setUTCHours(24,0,0,0);
const timedOut=e=>e?.name==="TimeoutError"||e?.name==="AbortError";
/** What an error status means for the reader. */
function refusal(status,error,headers){
  if(status===429){
    const reset=Number(headers.get("x-ratelimit-reset")||error?.metadata?.headers?.["X-RateLimit-Reset"])||0;
    // The limits per minute and per day share a status. Only the one per day ends more than a minute from now.
    if(reset-Date.now()>120000||/per-day/.test(error?.message))return new ModelFailure("used_up",{reset:reset||nextDay()});
    return new ModelFailure("busy",{reset});
  }
  if([401,402,403].includes(status))return new ModelFailure("key");
  return new ModelFailure(status===408?"slow":"unavailable");
}
/** One request to one model. The planner decides whether the free backup then steps in. */
async function complete(id,env,messages,ms,stop){
  const {url,secret,request,accepts}=providers[id];
  let response,body;
  try{
    response=await fetch(url,{method:"POST",redirect:"error",headers:{Authorization:"Bearer "+env[secret],"Content-Type":"application/json"},
      body:JSON.stringify({...request,messages}),signal:stop?AbortSignal.any([AbortSignal.timeout(ms),stop]):AbortSignal.timeout(ms)});
    body=await response.json().catch(e=>{if(timedOut(e))throw e;return null});
  }catch(e){throw new ModelFailure(timedOut(e)?"slow":"unavailable")}
  // OpenRouter can also put an error in a reply with status 200.
  if(!response.ok||body?.error){
    const failure=refusal(response.ok?Number(body.error.code):response.status,body?.error,response.headers);
    if(id==="free"&&failure.reason==="used_up")freeRequests={at:Date.now(),remaining:0,reset:failure.reset};
    throw failure;
  }
  if(!body)throw new CutOff("No JSON");
  if(!accepts(body)){
    console.warn("Model refused",id,"no model or a cost was reported");
    throw new ModelFailure("unavailable");
  }
  const choice=body.choices?.[0], content=choice?.message?.content;
  if(choice?.finish_reason==="length"||typeof content!=="string"||!content.trim())throw new CutOff("Cut off or empty");
  const usage=body.usage||{}, thought=usage.completion_tokens_details?.reasoning_tokens;
  return {content,...(id==="free"&&{served:body.model.slice(0,100)}),usage:{input_tokens:usage.prompt_tokens,output_tokens:usage.completion_tokens,
    // Whether the model thought at all. The thinking itself is never kept.
    ...(typeof thought==="number"?{thinking:thought>0}:{})}};
}
let freeRequests;
/** The free requests left today for the whole OpenRouter account, read at most once a minute. Unknown when it cannot be read. */
async function freeLeft(env){
  if(freeRequests&&Date.now()-freeRequests.at<60000&&freeRequests.reset>Date.now())return freeRequests;
  const now={at:Date.now(),reset:nextDay()};
  try{
    const r=await fetch("https://openrouter.ai/api/v1/key",{redirect:"error",headers:{Authorization:"Bearer "+env.OPENROUTER_API_KEY},signal:AbortSignal.timeout(3000)});
    if(r.status===401)now.refused=true;
    else if(r.ok){
      const left=(await r.json()).data?.free_model_daily_requests?.remaining;
      if(Number.isFinite(left))now.remaining=left;
    }
  }catch{
    // OpenRouter enforces the limit and the price cap itself, so an unknown count stops nothing.
  }
  return freeRequests=now;
}
/** Why a model cannot be used now, or nothing. */
async function obstacle(id,env){
  if(!env[providers[id].secret])return new ModelFailure("key",{sent:false});
  if(id!=="free")return;
  const {remaining,reset,refused}=await freeLeft(env);
  if(refused)return new ModelFailure("key",{sent:false});
  if(remaining<=0)return new ModelFailure("used_up",{reset,sent:false});
}
// Only the owner can mend a key, so only the owner is told that one needs attention.
const told=(reason,owner)=>reason==="key"&&!owner?"unavailable":reason;
/** Each model, with whether it can be used now. The owner also sees the free requests left. */
async function modelStates(env,owner){
  const states={};
  for(const id of Object.keys(providers)){
    const failure=await obstacle(id,env);
    states[id]=failure?{available:false,reason:told(failure.reason,owner),...(failure.reset&&{reset:failure.reset})}:{available:true};
  }
  // OpenRouter stands in for DeepSeek, so the default stays usable without it.
  if(!states.deepseek.available&&states.free.available)states.deepseek={available:true,backup:true};
  if(owner&&env.OPENROUTER_API_KEY&&Number.isFinite(freeRequests?.remaining))states.free.free_left=freeRequests.remaining;
  return states;
}
const failureWords={
  used_up:name=>name+" has no free requests left today.",
  busy:name=>name+" is busy. Try again in a minute.",
  slow:name=>name+" took too long to answer.",
  key:(name,secret)=>name+" is unavailable. Check "+secret+" and its spending limit.",
  unavailable:name=>name+" is unavailable."
};
/** The reply to the page when a model could not answer. */
function failed(id,failure,owner,allowance){
  const reason=told(failure.reason,owner), {name,secret}=providers[id];
  console.warn("Model failure",id,failure.reason);
  return json({detail:failureWords[reason](name,secret),model:id,reason,sent:failure.sent,...(failure.reset&&{reset:failure.reset}),quota:allowance},
    {used_up:429,busy:429,slow:504}[reason]||(failure.sent?502:503));
}
