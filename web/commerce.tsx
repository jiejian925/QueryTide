import { useState,useEffect,useRef } from "react";
import { Database, History, Plus, Sparkles, CalendarRange, Waves, X } from "lucide-react";
import { Answer, Results } from "./answer";

export function Commerce(){
  const [history,H]=useState<any[]>([]),[answer,A]=useState<any>(),[account,C]=useState<any>(),
    [open,O]=useState(false),[sql,S]=useState(false),[busy,B]=useState(false),
    [question,Q]=useState(""),[asked,T]=useState(""),[message,M]=useState("");
  const clarification=useRef<any>(null);
  const area=useRef<HTMLTextAreaElement>(null);
  const refresh=()=>fetch("/account",{cache:"no-store"}).then(r=>r.json()).then(C).catch(()=>M("Could not load account status. Refresh to retry."));
  useEffect(()=>{void refresh()},[]);
  function show(a?:any){clarification.current=null;A(a);S(false);O(false);M("");Q("");T(a?.question||"");area.current?.focus()}
  async function ask(again?:any){
    const text=again?again.question:question.trim();
    if(!text||busy)return;
    B(true);M("");T(text);S(false);O(false);
    const previous=again?again.previous:clarification.current||answer?.plan;
    try{
      const response=await fetch("/plan",{method:"POST",headers:{"X-QueryTide":"studio","Content-Type":"application/json"},
        body:JSON.stringify({dataset:"commerce",question:text,previous,fresh:!!again})});
      const {decision,results,revision,detail,cached}=await response.json();
      if(decision?.action==="clarify"){
        clarification.current={question:text,clarification:decision.message};
        Q("");
      }
      if(!response.ok||!results?.length)throw Error(detail||decision?.message||"The query could not run.");
      const item={id:crypto.randomUUID(),dataset:"commerce",question:text,results,revision,cached,previous,
        plan:{question:text,queries:decision.queries},assumptions:decision.assumptions};
      show(item);H(h=>[item,...h].slice(0,15));
    }catch(e:any){M(e.message)}
    finally{B(false);void refresh()}
  }
  return <div className="research">
    <style>{`
    .research{min-height:100vh;background:#f3f7f6;color:#143638;padding-bottom:64px}
    .research main,.research nav{width:min(1100px,92%);margin:auto}
    .research nav,.research .between{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px}
    .research nav{height:auto;padding:16px 0}
    .research .brandName{font-size:23px;letter-spacing:-.8px;font-weight:800}
    .research .brandName svg{color:#008577;width:29px;height:29px}
    .research select,.research button{font-size:15px;border:1px solid #d9e6e3;border-radius:10px;padding:10px 14px;background:white;color:#174c49}
    .research .hero{display:block;background:linear-gradient(110deg,#073433,#0c6960);margin:34px 0 24px;border-radius:24px;padding:clamp(20px,4vw,46px);position:relative;overflow:hidden;color:white}
    .research .hero h1{font-size:clamp(32px,5vw,52px);letter-spacing:-1.7px;color:white;margin:8px 0 10px}
    .research .hero .kicker,.research .hero p{color:#c4eee5}
    .research .hero p{margin:0 0 22px;font-size:16px}
    .research .contour{position:absolute;inset:0 0 auto auto;pointer-events:none;width:55%;height:185px;opacity:.45}
    .research form{background:white;padding:18px;border-radius:17px;position:relative;margin:0;box-shadow:0 8px 25px #001d1d22;display:block}
    .research textarea{font:inherit;font-size:18px;line-height:1.5;min-height:82px;color:#173c3c}
    .research .go{background:#007d71;color:white;border:0;min-height:44px;font-weight:700}
    .research small{font-size:14px;color:#536f6e}
    .research .meta{display:flex;flex-wrap:wrap;gap:10px 24px;align-items:center;padding:0 4px 22px}
    .research .meta span{display:flex;align-items:center;gap:8px;color:#436360;font-size:15px}
    .research .meta svg{color:#008577}
    .research .paper{background:#fff;padding:24px;border:1px solid #dce7e4;border-radius:18px;margin-bottom:20px}
    .research .paper p{line-height:1.55;color:#496563}
    .research .paper button{display:flex;margin:8px 0;text-align:left}
    .research pre{white-space:pre-wrap;overflow-wrap:anywhere;padding:14px;background:#eef6f4}
    .research .responseCard{margin-bottom:18px}
    @media(max-width:650px){.research .hero{margin-top:18px}.research nav .row{flex-wrap:wrap}.research .contour{display:none}.research select{width:100%}.research .paper{padding:16px}.research .go{width:100%;justify-content:center}}
    `}</style>
    <header><nav><div className="row brandName"><Waves/>QueryTide</div>
      <div className="row"><select aria-label="Database" value="commerce" onChange={e=>location.href="?dataset="+e.target.value}>
        <option value="commerce">Global Commerce</option><option value="delivery">Delivery orders</option>
        <option value="flights">NYC flights</option><option value="racing">Formula 1</option></select>
        {account?.admin && <><a href="#studio">Developer</a><a href="#admin">Admin</a></>}
        <button onClick={()=>O(!open)}><History/> History</button>
        <button disabled={busy} onClick={()=>show()}><Plus/> New analysis</button></div>
    </nav></header>
    <main>
      {open&&<section className="paper"><h2>This session</h2>{!history.length&&<p>Your completed analyses will appear here.</p>}
       {history.map(a=><button key={a.id} disabled={busy} onClick={()=>show(a)}>{a.question}</button>)}</section>}
      <section className="hero">
        <svg className="sky contour" viewBox="0 0 550 175" preserveAspectRatio="none" aria-hidden="true">
        {Array.from({length:25},(_,i)=><path key={i} d={`M0 ${155+i*3} Q180 ${-50+i*6} 310 ${80+i*2} T590 ${-65+i*7}`} fill="none" stroke="#94ebce" strokeWidth="1"/>)}</svg>
        <div className="kicker">Cloud analytics · Synthetic TPC-H data</div>
        <h1>Global Commerce</h1><p>Explore sales, deliveries, suppliers and margins across 25 countries.</p>
        <form onSubmit={e=>{e.preventDefault();void ask()}}>
          <textarea ref={area} aria-label="Commerce question" maxLength={800} value={question} onChange={e=>Q(e.target.value)}
            onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void ask()}}}
            placeholder={clarification.current?"Clarify the scope or choose another period…":answer?"Ask a follow-up about this result…":"What would you like to understand about this business?"}/>
          <div className="between"><small>{account?.live?(account.quota?.remaining??10)+" / 10 AI questions left · 6-hour window":account?"AI unavailable":"Checking connection…"}</small>
          <button className="go" disabled={busy||!question.trim()||!account?.live}><Sparkles/>{busy?"Analyzing…":"Ask QueryTide"}</button></div>
        </form>
      </section>
      <div className="meta"><span><CalendarRange/> Orders · Jan 1992 – Aug 1998</span><span>Receipts · Jan 1992 – Dec 1998</span><span><Database/> 2,699,249 line items</span></div>
      {(answer||busy||message)&&<Answer a={answer} busy={busy} msg={message} question={asked} inspect={()=>S(!sql)} retry={()=>{Q(asked);area.current?.focus()}} again={()=>void ask(answer)}/>}
      {answer&&!busy&&!message&&<><Results key={answer.id} a={answer} inspect={()=>S(!sql)}/>
        {sql&&<section className="paper"><div className="between"><h2>Executed SQL</h2><button onClick={()=>S(false)} aria-label="Close SQL"><X/></button></div>
          {answer.results.map((r:any,i:number)=><div key={i}><h3>{r.title}</h3><pre>{r.sql}{"\n"}{JSON.stringify(r.parameters)}</pre></div>)}</section>}</>}
      {!answer&&!busy&&!message&&<section className="paper"><h2>What the numbers mean</h2>
        <p>Revenue is sales after discounts, before tax. Estimated gross profit subtracts the supplier’s cost for the quantity sold.</p>
        <p>Each delivery is one order line, dated when it arrived. Country refers to the customer unless you specify the supplier. The last complete year is 1997.</p>
      </section>}
    </main>
  </div>
}
