import {useState,useRef,useEffect} from "react";
import {createTwoFilesPatch} from "diff";
import {CodeXml,Flag,Settings2,GitBranch,GitPullRequest,RefreshCw,FileCode2,ShieldCheck} from "lucide-react";
import Studio,{Editor,Patch} from "./studio";
import {Frame,Seg} from "./frame";
import {comparable,isPiece,isSchema,mainFile,schemaText} from "./pieces.mjs";

const repo="https://gitlab.com/jie-group3/Jie-project";
/** The model first, then its tables, then the rest. */
const rank=(n:string)=>n===mainFile([n])?0:isPiece(n)?1:2;
const short=(s:string)=>s.slice(0,8);
type Files=Record<string,string>;
export function Workbench({db,admin}:{db:string,admin:boolean}){
  const [base,B]=useState<any>(),[files,F]=useState<Files>({}),[file,S]=useState(""),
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
      if(!dirty.length){F(data.files);S(f=>f in data.files?f:mainFile(Object.keys(data.files)));K(x=>x+1);R(null)}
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
  /** What the AI and the checks read. A model in several files is compared as one text, because production keeps it as one. */
  const againstLive=()=>{
    const split=Object.keys(files).some(isPiece), name=split?"model.yml and tables":"schema.yml", {yaml,skills}=base.active;
    try{
      const now=schemaText(files), [from,to]=split?[comparable(yaml),comparable(now)]:[yaml,now];
      return [[name,from,to],["skills.md",skills,files["skills.md"]]].filter(([,a,b])=>a!==b).map(([n,a,b])=>createTwoFilesPatch(n,n,a,b)).join("\n");
    }catch(e:any){return "Cannot compare this draft yet. "+(/^Check the shape/.test(e.message)?e.message:"Check the YAML syntax.")}
  };
  return <Frame db={db} datasets={["delivery","flights","racing","commerce"]} view="page"
    onView={()=>{location.hash="dashboard"}} onDataset={x=>{location.href="?dataset="+x+location.hash}}
    menu={[{text:"Flagged answers",icon:Flag,href:"#review"},{text:"Model Studio",icon:CodeXml,href:"#studio"},{text:"GitLab settings",icon:Settings2,href:"#admin"}]}>
  <main className="qtdev">
    <h1>{admin?"GitLab connection":"Model Studio"}</h1>
    {notice&&<div className="warn" role="status">{notice}</div>}
    {busy&&<p role="status">Working on {busy}…</p>}
    {!busy&&!base&&<a href={"/signin-with-chatgpt?returnTo="+encodeURIComponent(location.pathname+location.search+location.hash)}>Administrator sign-in</a>}
    {base&&(admin?<div className="connect">
      <h3 className="pair"><ShieldCheck/> <a href={repo}>jie-group3 / Jie-project</a></h3>
      <p>{connection?"Connected as "+connection.name+". "+(connection.expires?"Expires "+connection.expires+".":"No expiry date."):"No token connected. Studio can still open the last verified snapshot."}</p>
      <p>Use a project token with Developer access if available. A personal token with <b>api</b> scope can access other projects under your account. QueryTide sends it only to GitLab and stores it encrypted on the server.</p>
      <p><a href="https://gitlab.com/-/user_settings/personal_access_tokens?name=QueryTide&scopes=api" target="_blank" rel="noreferrer">Create a personal token</a> Choose an expiry within one year.</p>
      <form onSubmit={e=>{e.preventDefault();const input=token.current!;const value=input.value.trim();input.value="";run("connect",{token:value})}}>
        <label>GitLab access token<input autoComplete="off" required ref={token} type="password" placeholder="Paste token once"/></label>
        <div className="pair"><button disabled={!!busy} className="primary">{connection?"Replace token":"Connect GitLab"}</button>
        {connection&&<button type="button" className="quiet" disabled={!!busy} onClick={()=>confirm("Remove the GitLab connection?")&&run("disconnect")}>Disconnect</button>}
        <a href="#studio">Open Model Studio</a></div>
      </form></div>:<>
      <div className="bar status">
        <div><small>Protected main</small><a href={repo+"/-/commit/"+base.revision}>{short(base.revision)}</a></div>
        <div><small>Verified snapshot</small>{base.pipeline?<a href={repo+"/-/pipelines/"+base.pipeline}>Pipeline #{base.pipeline}</a>:"Bundled"}</div>
        <div><small>Production</small>{short(base.production)}, {base.production===base.revision?"in sync":"a different revision"}</div>
        {connection?<button className="primary" disabled={!!busy||!!dirty.length} onClick={()=>run("refresh")}><RefreshCw/> Refresh from GitLab</button>:<a href="#admin">Connect GitLab</a>}
      </div>
      {db!=="commerce"&&<div className="pair"><Seg label="Editor" value={legacy?"sandbox":"files"} options={[["files","GitLab files"],["sandbox","Dashboard sandbox"]]} onPick={v=>L(v==="sandbox")}/></div>}
      {legacy?<Studio db={db} inner/>:<div className="layout">
        <div className="files"><h2>Model files</h2>
          {Object.keys(files).sort((a,b)=>rank(a)-rank(b)).map(n=><button key={n} className={file===n?"sel":""} onClick={()=>{S(n);V("Edit")}}><FileCode2/>{n}{dirty.includes(n)&&<small>Edited</small>}</button>)}
          <h2>Releases</h2>
          <p>Promote a reviewed main revision with the manual release job in <a href={repo+"/-/pipelines"}>GitLab</a>.</p>
          {connection&&base.revision!==base.production&&<button className="primary" disabled={!!busy||!!dirty.length} onClick={()=>confirm("Promote all four verified models at "+base.revision+" to production?")&&run("promote",{revision:base.revision,expected:base.production})}>Promote verified main</button>}
          {base.history.map((h:string)=><button key={h} disabled={!!busy||!!dirty.length} onClick={()=>confirm("Restore all production models to "+h+"?")&&run("restore",{target:h,expected:base.production})}>Restore {short(h)}</button>)}
        </div>
        <div><div className="pair"><Seg label="File view" value={view} options={["Edit","Draft diff","Compare live"].map(v=>[v,v])} onPick={V}/></div>
          {view==="Edit"?<Editor key={file+version} file={file} locked={!!busy} value={files[file]} onChange={value=>{F(prev=>({...prev,[file]:value}));N("");R(null)}}/>:<><p>{view==="Compare live"?"AI schema and skills compared with production":"All draft edits compared with main"}</p><Patch text={(view==="Compare live"?againstLive():patches(base.files))||"No differences."}/></>}
        </div>
        <div><h2 className="pair"><GitBranch/> {dirty.length} changed files</h2>
          <small>{dirty.some(n=>isSchema(n)||n==="skills.md")?"Affects AI queries after release. ":""}{dirty.includes("checks.json")?"Changes SQL regression checks. ":""}{dirty.some(n=>!isSchema(n)&&!["skills.md","checks.json"].includes(n))?"Includes dashboard sandbox changes. ":""}</small>
          <p>Edits stay in this tab until pushed. Validate before requesting review.</p>
          <div className="pair"><button className="quiet" disabled={!!busy} onClick={()=>run("validate",{files})}>Validate</button>
          <button className="quiet" disabled={!!busy||!dirty.length} onClick={()=>{if(confirm("Discard all draft changes?")){F(base.files);K(x=>x+1);N("");R(null)}}}>Discard</button></div>
          <form onSubmit={e=>{e.preventDefault();run("push",{...Object.fromEntries(new FormData(e.currentTarget)),files,revision:base.revision})}}>
            <label>New branch<input name="branch" required defaultValue={"querytide/"+db+"-"+Date.now().toString(36)}/></label>
            <label>Commit title<input name="title" required maxLength={120} placeholder="Describe your change"/></label>
            <button className="primary" disabled={!!busy||!connection||!dirty.length||!!receipt}><GitPullRequest/> Push & request review</button>
          </form>
          {!connection&&<p><a href="#admin">Connect GitLab to push</a></p>}
          {receipt&&<p><a href={repo+(receipt.merge?"/-/merge_requests/"+receipt.merge:"/-/tree/"+receipt.branch)}>View {receipt.merge?"review !"+receipt.merge:"branch"}</a></p>}
        </div>
      </div>}
    </>)}
  </main></Frame>
}
