// Saved answers last until the page closes. Sample keeps its own for five minutes.
const kept=new Map();
const BUCKET={get:k=>kept.get(k),put:async(k,v)=>void kept.set(k,JSON.parse(v))};
let sampling;
const sample=()=>sampling??=(async()=>{try{return await window.claude?.use("sample")}catch{return null}})();
let ready;
const prepare=()=>ready??=Promise.all(["_models","_names"].map(async n=>{
  const r=await native(n.slice(1)+".json");
  if(!r.ok)throw Error();
  loaded["/"+n+".json"]=await r.text();
})).catch(e=>{ready=undefined;throw e});
const native=window.fetch.bind(window);
/** The routes of the live site that this page needs. Every other request goes to the artifact's own files. */
window.fetch=async(input,init)=>{
  const path=typeof input==="string"?input:"";
  if(path==="/account")return json({live:!!window.claude,admin:false,quota:{},models:{claude:{available:true},deep:{available:true}}});
  if(path.startsWith("/state/"))return json(null);
  if(path==="/plan"){
    try{
      await prepare();
      const body={model:"claude",...JSON.parse(init.body)};
      return await plan({json:async()=>body},{BUCKET,sample,fresh:!!body.fresh});
    }catch(e){console.error("Planner failure",e);return fail("The question could not be prepared. Try again.",500)}
  }
  return native(path.startsWith("/")?path.slice(1):input,init);
};
