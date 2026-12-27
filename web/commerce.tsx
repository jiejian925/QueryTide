import {useEffect,useState} from "react";
import {Answer,Results} from "./answer";
import {Database, Network, ArrowUpRight, Sparkles} from "lucide-react";

const label = (key:string) => key.replaceAll("_"," ");
export function Schema({db,active=[]}:{db:string,active?:string[]}) {
  const [schema,set] = useState<any>();
  const [failed,error] = useState(false);
  useEffect(()=>{fetch("/"+db+".schema.json").then(r=>r.json()).then(set).catch(()=>error(true))},[db]);
  if (!schema) return <p>{failed?"Schema unavailable":"Reading schema…"}</p>;
  const graph = schema.relations;
  if (!graph) return <p>One order per row · {schema.columns.join(", ")}</p>;
  function node(alias:string, edge?:any) {
    const table=graph.tables[alias];
    const used=active.includes(alias==="f"?table:table+" "+alias);
    return <div key={alias} style={{borderLeft:"2px solid #aadbd1",paddingLeft:12,marginTop:12}}>
      <details style={{background:used?"#d1f6ea":"#f2f7f6",padding:10,borderRadius:10,overflowWrap:"anywhere"}}>
        <summary style={{cursor:"pointer"}}><b>{table}</b> · {alias} {used?"✓":""}
          {edge && <small style={{display:"block",marginTop:5}}>Many → one · {edge.pairs.map(([l,r]:string[])=>edge.parent+"."+l+" = "+alias+"."+r).join(" and ")}</small>}
        </summary>
        <p>{graph.columns[table].join(" · ")}</p>
        {Object.entries<any>(graph.fields).filter(([,v])=>v.sources.includes(alias)).map(([key,v])=>
          <div key={key}><strong>{label(key)}</strong><br/><code>{v.sql}</code></div>)}
      </details>
      {graph.edges.filter((e:any)=>e.parent===alias).map((e:any)=>node(e.alias,e))}
    </div>;
  }
  return <section><div className="kicker"><Network/> {new Set(Object.values(graph.tables)).size} tables · {graph.edges.length} paths</div>
    <p>{schema.note}</p>{node("f")}
    <details style={{marginTop:16}}><summary>Metric definitions</summary>
      {Object.entries<string>(schema.measures).map(([k,v])=><p key={k}>{label(k)}<br/><code>{v}</code></p>)}
    </details></section>;
}
const examples = [
  ["Revenue by region","region","revenue"],
  ["Monthly sales","month","revenue"],
  ["Top suppliers by gross profit","supplier","gross_profit"],
  ["Late deliveries by ship mode","ship_mode","late_rate"],
];
const post = async(path:string, data:any)=>{
  const r=await fetch(path,{method:"POST",headers:{"Content-Type":"application/json","X-QueryTide":"studio"},body:JSON.stringify(data)});
  const body=await r.json();
  if(!r.ok) throw Error(body.detail||"Request unavailable");
  return body;
};
function Seed(){
  const [status,set]=useState(""), [busy,B]=useState(false);
  async function upload(file:File){
    B(true);
    try{
      const reader=file.stream().pipeThrough(new DecompressionStream("gzip")).pipeThrough(new TextDecoderStream()).getReader();
      let buffer="",batch:any[]=[],count=0;
      async function flush(){
        if(!batch.length)return;
        await post("/commerce/import",batch);
        count+=batch.reduce((n,x)=>n+x.rows.length,0);
        set(count.toLocaleString()+" rows processed");
        batch=[];
      }
      while(true){
        const {done,value}=await reader.read();
        if(done)break;
        const lines=(buffer+value).split("\n");
        buffer=lines.pop()!;
        for(const line of lines){
          const item=JSON.parse(line);
          if(item.complete){
            await flush();
            await post("/commerce/import",[item]);
            location.reload();
            return;
          }
          batch.push(item);
          if(batch.length===20)await flush();
        }
      }
      throw Error("Incomplete file. Select the full export to resume.");
    }catch(e:any){set(e.message)}finally{B(false)}
  }
  return <details className="qtPanel"><summary>Owner · Load Global Commerce</summary>
    <p>Select commerce.ndjson.gz from the verified workflow artifact. Re-select the same file after an interruption.</p>
    <input aria-label="Commerce seed" type="file" accept=".gz" disabled={busy} onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void upload(f)}}/>
    <p role="status">{status}</p></details>
}
export function Commerce(){
  const [a,set]=useState<any>(),[question,Q]=useState(""),[busy,B]=useState(false),
    [msg,M]=useState(""),[schema,S]=useState<any>(),[account,A]=useState<any>(),
    [metric,K]=useState("revenue"),[field,F]=useState("region"),[sql,I]=useState(false),
    [asked,H]=useState("");
  const refresh=()=>fetch("/account").then(r=>r.json()).then(A).catch(()=>A({live:false}));
  async function run(title:string, dimension?:string, measure?:string){
    if(busy) return;
    B(true); M(""); H(title); I(false);
    try {
      const trend=["day","year","month"].includes(dimension||"");
      const plan=dimension?{queries:[{title,fields:[dimension],measures:[measure],
        order_by:trend?dimension:measure,direction:trend?"asc":"desc",limit:trend?1000:15}]}:
        (await post("/plan",{dataset:"commerce",question:title,previous:a?.plan})).decision;
      if (!plan?.queries) throw Error(plan?.message||"Try a different breakdown.");
      const {results}=await post("/commerce",plan.queries);
      set({results,plan,question:title,dataset:"commerce",id:crypto.randomUUID()});
    } catch(e:any){M(e.message); set(undefined)}
    finally {B(false); void refresh()}
  }
  useEffect(()=>{
    fetch("/commerce.schema.json").then(r=>r.json()).then(S).catch(()=>M("Schema unavailable"));
    void run(...examples[0] as [string,string,string]);
  },[]);
  return <main className="qtCommerce">
    <style>{`
    .qtCommerce{max-width:1420px;margin:auto;padding:24px;color:#143b38}
    .qtCommerce .qtHead,.qtCommerce .qtControls{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
    .qtCommerce .qtHead{justify-content:space-between;margin-bottom:24px}
    .qtCommerce .qtLayout{display:grid;grid-template-columns:minmax(0,1fr) minmax(300px,31%);gap:20px;align-items:start}
    .qtCommerce .qtPanel{padding:20px;border:1px solid #dae7e4;border-radius:18px;background:white;min-width:0}
    .qtCommerce .qtHero{background:radial-gradient(ellipse at top right,#17796c,transparent 65%),#103d39;color:white;padding:24px;border-radius:18px;margin-bottom:16px}
    .qtCommerce .qtControls>*{border-radius:10px;background:#eff7f5;color:#13584f;padding:11px;border:1px solid #cce3df;max-width:100%}
    .qtCommerce .qtControls input{flex:1;min-width:160px;background:white}
    .qtCommerce .qtControls button{cursor:pointer}
    .qtCommerce .qtControls button:disabled{opacity:.65}
    .qtCommerce .qtControls .qtGo{background:#70f2cc;color:#103c36;font-weight:700}
    .qtCommerce pre{white-space:pre-wrap;overflow-wrap:anywhere}
    @media(max-width:940px){.qtCommerce .qtLayout{grid-template-columns:100%}.qtCommerce{padding:12px}}
    `}</style>
    <div className="qtHead"><div><div className="kicker"><Database/> Global Commerce · TPC-H derived · Synthetic</div>
      <h1>Global Commerce</h1></div>
      <div className="qtControls"><select aria-label="Database" value="commerce" onChange={e=>location.href="?dataset="+e.target.value}>
        <option value="commerce">Global Commerce</option><option value="delivery">Delivery orders</option>
        <option value="racing">Formula 1</option><option value="flights">NYC flights</option>
      </select></div></div>
    <div className="qtLayout"><div style={{minWidth:0}}>
      <section className="qtHero">
        <div className="row"><Sparkles/> Ask QueryTide · {account?.live?(account.quota?.remaining??10)+" / 10 AI left":"Manual queries available"}</div>
        <form className="qtControls" style={{margin:"18px 0"}} onSubmit={e=>{e.preventDefault();void run(question)}}>
          <input aria-label="Commerce question" value={question} maxLength={800} placeholder="Which regions earn the most on international orders?" onChange={e=>Q(e.target.value)}/>
          <button className="qtGo" disabled={busy||!account?.live||account.quota?.blocked||!question.trim()}>Ask <ArrowUpRight/></button>
        </form>
        <div className="qtControls">{examples.map(([q,f,m])=><button key={q} disabled={busy} onClick={()=>run(q,f,m)}>{q}</button>)}</div>
      </section>
      {schema && <div className="qtControls" style={{marginBottom:16}}>
        <select aria-label="Metric" value={metric} onChange={e=>K(e.target.value)}>{Object.keys(schema.measures).map(k=><option key={k} value={k}>{label(k)}</option>)}</select> by
        <select aria-label="Dimension" value={field} onChange={e=>F(e.target.value)}>{schema.columns.map((k:string)=><option key={k} value={k}>{label(k)}</option>)}</select>
        <button disabled={busy} onClick={()=>run(label(metric)+" by "+label(field),field,metric)}>Run query</button>
        <small>{["day","month","year"].includes(field)?"First 1,000 periods":"Top 15 groups"}</small>
      </div>}
      {(a||busy||msg)&&<Answer a={a} busy={busy} msg={msg} question={asked} inspect={()=>I(!sql)} retry={()=>Q(asked)}/>}
      {a&&!busy&&<><Results key={a.id} a={a} inspect={()=>I(!sql)}/>
        {sql&&<section className="qtPanel">{a.results.map((r:any,i:number)=><div key={i}><h3>{r.title}</h3><p>{r.lineage.join(" · ")}</p><pre>{r.sql}{"\n"}{JSON.stringify(r.parameters)}</pre></div>)}</section>}</>}
    </div>
    <aside className="qtPanel">{account?.admin&&<Seed/>}<h2>Relationships</h2><p>Expand a table for its fields. Highlighted tables contributed to the answer.</p>
      <Schema db="commerce" active={busy?[]:a?.results.flatMap((r:any)=>r.lineage)}/></aside></div>
  </main>
}
