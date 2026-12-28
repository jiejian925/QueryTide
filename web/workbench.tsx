import {useState,useRef,useEffect} from "react";
import {createTwoFilesPatch} from "diff";
import {Waves,GitBranch,GitPullRequest,RefreshCw,FileCode2,ShieldCheck} from "lucide-react";
import Studio,{Editor,Patch} from "./studio";

const projects={delivery:"Delivery orders",flights:"NYC flights",racing:"Formula 1",commerce:"Global Commerce"};
const repo="https://gitlab.com/jie-group3/Jie-project";
const short=(s:string)=>s.slice(0,8);
type Files=Record<string,string>;
export function Workbench({db,admin}:{db:string,admin:boolean}){
  const [base,B]=useState<any>(),[files,F]=useState<Files>({}),[file,S]=useState("schema.yml"),
    [busy,W]=useState("open"),[notice,N]=useState(""),[view,V]=useState("Edit"),
    [receipt,R]=useState<any>(),[legacy,L]=useState(false),[version,K]=useState(0);
  const token=useRef<HTMLInputElement>(null);
  const dirty=Object.keys(files).filter(n=>files[n]!==base?.files[n]);
  useEffect(()=>{
    if(!dirty.length)return;
    const guard=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true};
    window.addEventListener("beforeunload",guard);
    return ()=>window.removeEventListener("beforeunload",guard);
  },[dirty.length]);
  async function run(action:string,extra:any={}){
    W(action);N("");
    try{
      const response=await fetch("/admin/gitlab",{method:"POST",headers:{"X-QueryTide":"studio","Content-Type":"application/json"},body:JSON.stringify({db,action,...extra})});
      if(response.status===403){B(null);throw Error("Sign in with the site administrator account.")}
      const data=await response.json();
      if(!response.ok)throw Error(data.detail||"Request failed.");
      if(action==="validate"){N("File structure and join keys passed. GitLab runs the SQL checks after you push.");return}
      if(action==="push"){R(data);N(data.warning||"Merge request created. Review its checks in GitLab.");return}
      if(action==="restore"||action==="promote"){await run("open",{skipPull:true});return}
      B(data);
      if(!dirty.length){F(data.files);K(x=>x+1);R(null)}
      else if(data.revision!==base.revision){B({...base,connection:data.connection});N("Main changed. Copy your draft and discard edits before refreshing.");return}
      if((action==="open"&&!admin&&!extra.skipPull||action==="connect")&&data.connection&&!dirty.length){
        await run("refresh");return
      }
      if(action==="refresh"&&admin)N("Verified protected main at "+short(data.revision)+".");
      if(action==="disconnect")N("Token removed from QueryTide. Revoke it in GitLab to invalidate it.");
    }catch(e:any){N(e.message)}finally{W("")}
  }
  useEffect(()=>{run("open")},[]);
  const connection=base?.connection;
  const patches=(source:Files)=>Object.keys(source).filter(n=>source[n]!==files[n]).map(n=>createTwoFilesPatch(n,n,source[n],files[n])).join("\n");
  return <div className="qtdev">
    <style>{`
.qtdev{max-width:1540px;margin:auto;padding:24px 4%;color:#163337;font:14px/1.55 'DM Sans',sans-serif}
.qtdev .bar,.qtdev .pair,.qtdev button,.qtdev .brand{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.qtdev .bar{justify-content:space-between;padding:12px 0}.qtdev .brand{font-size:21px;font-weight:750}
.qtdev svg{width:17px;height:17px}.qtdev a{color:#007568;font-weight:650;text-decoration:none}
.qtdev a:hover{text-decoration:underline}.qtdev h1{font-size:34px;letter-spacing:-1.2px;margin:0 0 6px}
.qtdev h3{margin:0 0 12px}.qtdev small{display:block;color:#567574;font-size:12px;letter-spacing:.45px}
.qtdev .box,.qtdev input,.qtdev button,.qtdev select{background:white;border:1px solid #d4e2df;border-radius:10px;padding:9px 13px;color:inherit;font:inherit}
.qtdev input{width:100%;margin:5px 0 12px}.qtdev button{font-weight:600;cursor:pointer}
.qtdev button:hover,.qtdev .sel{color:#006758;background:#ddf7ef}.qtdev .strong{color:white;background:#006f65}
.qtdev button:disabled{opacity:.52;cursor:default}.qtdev .box{padding:20px;margin:12px 0;border-radius:16px;min-width:0;overflow-wrap:anywhere}
.qtdev .layout{display:grid;grid-template-columns:210px minmax(0,1fr) 270px;gap:16px;align-items:start}
.qtdev .files button{width:100%;border:0;text-align:left;padding:9px 5px;font-size:13px}
.qtdev .codepad,.qtdev .patch{height:58vh;overflow:auto;background:#10292e;color:#ebfffa;margin:0;border-radius:12px}
.qtdev .patch{padding:15px;white-space:pre-wrap}.qtdev .patch span{display:block}.qtdev .add{color:#8bfcd3}.qtdev .del{color:#ffb5a5}
.qtdev .banner{background:#103e40;color:white;padding:16px 22px;border-radius:15px}.qtdev .banner a{color:#96f4d9}
.qtdev .banner small{color:#bcdbd8}.qtdev .alert{padding:12px;background:#fff1d5;border-radius:10px;margin:12px 0}
.qtdev hr{border:none;border-top:1px solid #d4e2df;margin:18px 0}
@media(max-width:1050px){.qtdev .layout{grid-template-columns:1fr}.qtdev .files button{width:auto;display:inline-flex}.qtdev .box{padding:12px}}
    `}</style>
    <div className="bar"><div className="brand"><Waves/> QueryTide</div>
      <div className="pair"><a href="#dashboard">Dashboard</a> / <a href="#studio" onClick={()=>L(false)}>Model Studio</a> / <a href="#admin">Admin</a></div></div>
    <div className="bar"><h1>{admin?"GitLab connection":"Model Studio"}</h1>
    {!admin&&base&&<select aria-label="Project" value={db} onChange={e=>location.href="?dataset="+e.target.value+"#studio"}>
      {Object.entries(projects).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select>}</div>
    {notice&&<div className="alert" role="status">{notice}</div>}
    {busy&&<p role="status">Working on {busy}…</p>}
    {!busy&&!base&&<a href={"/signin-with-chatgpt?returnTo="+encodeURIComponent(location.pathname+location.search+location.hash)}>Administrator sign-in ↗</a>}
    {base&&(admin?<div className="box" style={{maxWidth:650}}>
      <h3 className="pair"><ShieldCheck/> <a href={repo}>jie-group3 / Jie-project ↗</a></h3>
      <p>{connection?"Connected as "+connection.name+" · Expires "+(connection.expires||"without a date"):"No token connected. Studio can still open the last verified snapshot."}</p>
      <p>Use a project token with Developer access if available. A personal token with <b>api</b> scope can access other projects under your account. QueryTide sends it only to GitLab and stores it encrypted on the server.</p>
      <p><a href="https://gitlab.com/-/user_settings/personal_access_tokens?name=QueryTide&scopes=api" target="_blank" rel="noreferrer">Create a personal token ↗</a> · Choose an expiry within one year.</p>
      <form onSubmit={e=>{e.preventDefault();const input=token.current!;const value=input.value.trim();input.value="";run("connect",{token:value})}}>
        <label>GitLab access token<input autoComplete="off" required ref={token} type="password" placeholder="Paste token once"/></label>
        <div className="pair"><button disabled={!!busy} className="strong">{connection?"Replace token":"Connect GitLab"}</button>
        {connection&&<button type="button" disabled={!!busy} onClick={()=>confirm("Remove the GitLab connection?")&&run("disconnect")}>Disconnect</button>}
        <a href="#studio">Open Model Studio →</a></div>
      </form></div>:<>
      <div className="banner bar">
        <div><small>PROTECTED MAIN</small><a href={repo+"/-/commit/"+base.revision}>{short(base.revision)} ↗</a></div>
        <div><small>VERIFIED SNAPSHOT</small>{base.pipeline?<a href={repo+"/-/pipelines/"+base.pipeline}>Pipeline #{base.pipeline} ↗</a>:"Bundled"}</div>
        <div><small>PRODUCTION</small>{short(base.production)} · {base.production===base.revision?"In sync":"Different revision"}</div>
        {connection?<button className="strong" disabled={!!busy||!!dirty.length} onClick={()=>run("refresh")}><RefreshCw/> Refresh from GitLab</button>:<a href="#admin">Connect GitLab →</a>}
      </div>
      {db!=="commerce"&&<div className="pair" style={{marginTop:14}}><button className={!legacy?"sel":""} onClick={()=>L(false)}>GitLab files</button><button onClick={()=>L(true)} className={legacy?"sel":""}>Dashboard sandbox</button></div>}
      {legacy?<Studio db={db}/>:<div className="layout">
        <div className="box files"><small>QUERYTIDE / {db.toUpperCase()}</small><hr/>
          {Object.keys(files).sort((a,b)=>Number(b==="schema.yml")-Number(a==="schema.yml")).map(n=><button key={n} className={file===n?"sel":""} onClick={()=>{S(n);V("Edit")}}><FileCode2/>{n}{dirty.includes(n)?" •":""}</button>)}
          <hr/><small>RELEASE HISTORY</small>
          <p>Promote a reviewed main revision with the manual release job in <a href={repo+"/-/pipelines"}>GitLab ↗</a>.</p>
          {connection&&base.revision!==base.production&&<button className="strong" disabled={!!busy||!!dirty.length} onClick={()=>confirm("Promote all four verified models at "+base.revision+" to production?")&&run("promote",{revision:base.revision,expected:base.production})}>Promote verified main</button>}
          {base.history.map((h:string)=><button key={h} disabled={!!busy||!!dirty.length} onClick={()=>confirm("Restore all production models to "+h+"?")&&run("restore",{target:h,expected:base.production})}>Restore {short(h)}</button>)}
        </div>
        <div className="box"><div className="pair" style={{marginBottom:12}}>
          {["Edit","Draft diff","Compare live"].map(v=><button key={v} className={v===view?"sel":""} onClick={()=>V(v)}>{v}</button>)}</div>
          {view==="Edit"?<Editor key={file+version} file={file} locked={!!busy} value={files[file]} onChange={value=>{F(prev=>({...prev,[file]:value}));N("");R(null)}}/>:<><p>{view==="Compare live"?"AI schema and skills compared with production":"All draft edits compared with main"}</p><Patch text={patches(view==="Compare live"?base.active:base.files)||"No differences."}/></>}
        </div>
        <div className="box"><h3 className="pair"><GitBranch/> {dirty.length} changed files</h3>
          <small>{dirty.some(n=>["schema.yml","skills.md"].includes(n))?"Affects AI queries after release. ":""}{dirty.includes("checks.json")?"Changes SQL regression checks. ":""}{dirty.some(n=>!["schema.yml","skills.md","checks.json"].includes(n))?"Includes dashboard sandbox changes. ":""}</small>
          <p>Edits stay in this tab until pushed. Validate before requesting review.</p>
          <div className="pair"><button disabled={!!busy} onClick={()=>run("validate",{files})}>Validate</button>
          <button disabled={!!busy||!dirty.length} onClick={()=>{if(confirm("Discard all draft changes?")){F(base.files);K(x=>x+1);N("");R(null)}}}>Discard</button></div>
          <hr/><form onSubmit={e=>{e.preventDefault();run("push",{...Object.fromEntries(new FormData(e.currentTarget)),files,revision:base.revision})}}>
            <label>New branch<input name="branch" required defaultValue={"querytide/"+db+"-"+Date.now().toString(36)}/></label>
            <label>Commit title<input name="title" required maxLength={120} placeholder="Describe your change"/></label>
            <button className="strong" disabled={!!busy||!connection||!dirty.length||!!receipt}><GitPullRequest/> Push & request review</button>
          </form>
          {!connection&&<p><a href="#admin">Connect GitLab to push</a></p>}
          {receipt&&<p><a href={repo+(receipt.merge?"/-/merge_requests/"+receipt.merge:"/-/tree/"+receipt.branch)}>View {receipt.merge?"review !"+receipt.merge:"branch"} ↗</a></p>}
        </div>
      </div>}
    </>)}
  </div>
}
