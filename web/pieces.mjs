import {parse} from "yaml";
/*
 * The model of a dataset is one schema.yml, or a model.yml with one file for each table. This joins the second form into
 * the text and shape of the first, which is what the AI, the checks and a release read. ci/pieces.py does the same.
 */
export const load=text=>parse(text,{maxAliasCount:0,schema:"core"});
const place=table=>"tables/"+table+".yml";
export const isPiece=name=>name==="model.yml"||name.startsWith("tables/");
export const isSchema=name=>name==="schema.yml"||isPiece(name);
/** The file that Studio opens first. */
export const mainFile=names=>names.includes("model.yml")?"model.yml":"schema.yml";
const isMap=x=>!!x&&typeof x==="object"&&!Array.isArray(x);
const modelParts=["dataset","dialect","coverage","grain","tables","relationships","scope"], scopeParts=["default_date","roles","words","filters"];
const tableParts=["table","keys","columns","words","dates","metrics"], columnParts=["words","values","numbers","sides"], dateParts=["day","year","month","monthday"], metricParts=["description","date","sql","same_as"];
/** A misspelled part would otherwise be left out without a word. */
function only(file,x,parts){
  if(!isMap(x))throw Error("Check the shape of "+file+".");
  const odd=Object.keys(x).find(k=>!parts.includes(k));
  if(odd)throw Error("Check the shape of "+file+": "+odd.slice(0,40)+" is not a part that belongs there.");
  return x;
}
/** A part that is left out is empty. One that is there without a value is a mistake, and is kept for the checks to refuse. */
const entries=(file,x,part)=>part in x?Object.entries(only(file,x[part],Object.keys(x[part]||{}))):[];
function read(file,text,parts){
  let x;
  try{x=load(text)}catch{throw Error("Check the shape of "+file+": it is not valid YAML.")}
  return only(file,x,parts);
}
function join(files){
  const model=read("model.yml",files["model.yml"],modelParts), names=model.tables, given=only("model.yml",model.scope,scopeParts);
  const pieces=Object.keys(files).filter(n=>n.startsWith("tables/"));
  if(!Array.isArray(names)||new Set(names).size!==names.length||pieces.length!==names.length||!names.every(t=>Object.hasOwn(files,place(t))))throw Error("Check the shape of model.yml: tables must name each file in the tables folder once.");
  const tables={}, keys={}, metrics={}, scope={default_date:given.default_date,dates:{},roles:given.roles,words:"words" in given?only("model.yml",given.words,["any","lacks"]):{},values:{},numbers:{},sides:{},filters:given.filters};
  const once=(to,name,x,file)=>{
    if(Object.hasOwn(to,name))throw Error("Check the shape of "+file+": "+name.slice(0,40)+" is defined twice.");
    to[name]=x;
  };
  for(const t of names){
    const file=place(t), x=read(file,files[file],tableParts);
    if(x.table!==t)throw Error("Check the shape of "+file+": table must be "+t+".");
    const columns=entries(file,x,"columns");
    tables[t]=columns.map(([c])=>c);
    if("keys" in x)keys[t]=x.keys;
    if("words" in x)once(scope.words,t,x.words,file);
    for(const [c,about] of columns)
      for(const [part,value] of Object.entries(only(file,about??{},columnParts)))once(scope[part],t+"."+c,value,file);
    for(const [name,d] of entries(file,x,"dates")){
      const date=only(file,d,[...dateParts,"from","through","words"]);
      once(scope.dates,name,Object.fromEntries(Object.entries(date).map(([k,v])=>[k,dateParts.includes(k)&&Array.isArray(v)?v.map(c=>t+"."+c):v])),file);
    }
    for(const [name,m] of entries(file,x,"metrics")){
      if(!["description","sql"].every(k=>typeof only(file,m,metricParts)[k]==="string"&&m[k]))throw Error("Check the shape of "+file+": "+name.slice(0,40)+" needs a description and a sql line.");
      once(metrics,name,m,file);
    }
  }
  const {dataset,dialect,coverage,grain,relationships}=model;
  const kept=Object.fromEntries(Object.entries(scope).filter(([,v])=>v!==undefined&&!(isMap(v)&&!Object.keys(v).length)));
  return {dataset,dialect,coverage,grain,tables,relationships,...(Object.keys(keys).length&&{keys}),metrics,scope:kept};
}
const taken=/^(?:y|n|yes|no|on|off|true|false|null)$/i;
function scalar(x,flow){
  if(typeof x!=="string")return JSON.stringify(x??null);
  if(/^[A-Za-z][A-Za-z0-9_ .()*<>=+\/'%,-]*$/.test(x)&&!x.endsWith(" ")&&!taken.test(x)&&!(flow&&x.includes(",")))return x;
  return /^[^\x00-\x1f\x7f-\x9f\u2028\u2029\ufeff]*$/.test(x)?"'"+x.replaceAll("'","''")+"'":JSON.stringify(x);
}
const flow=x=>Array.isArray(x)?"["+x.map(flow).join(", ")+"]":isMap(x)?"{"+Object.entries(x).map(([k,v])=>scalar(k,true)+": "+flow(v)).join(", ")+"}":scalar(x,true);
const line=(name,x)=>scalar(name,true)+": "+(typeof x==="string"?scalar(x):flow(x))+"\n";
const list=(x,pad)=>Array.isArray(x)&&x.length?"\n"+x.map(v=>pad+"- "+(typeof v==="string"?scalar(v):flow(v))+"\n").join(""):" "+flow(x)+"\n";
const block=(x,pad,write)=>isMap(x)&&Object.keys(x).length?"\n"+Object.entries(x).map(([k,v])=>pad+write(k,v)).join(""):" "+flow(x)+"\n";
/** The model as one YAML text, laid out as the schema.yml files are. */
export function written(m){
  return line("dataset",m.dataset)+line("dialect",m.dialect)+"coverage:"+list(m.coverage,"")+line("grain",m.grain)+
    "tables:"+block(m.tables,"  ",(t,cols)=>scalar(t,true)+":"+list(cols,"  "))+
    "relationships:"+list(m.relationships,"")+(m.keys?"keys:"+block(m.keys,"  ",line):"")+
    "metrics:"+block(m.metrics,"  ",(k,x)=>isMap(x)?scalar(k,true)+":"+block(x,"    ",line):line(k,x))+
    (m.scope?"scope:"+block(m.scope,"  ",(k,x)=>isMap(x)?scalar(k,true)+":"+block(x,"    ",line):line(k,x)):"");
}
/** The schema of a dataset as one text, from whichever files it has. */
export const schemaText=files=>Object.hasOwn(files,"model.yml")?written(join(files)):files["schema.yml"];
/** The same model in one fixed order and layout, so that a comparison shows only what differs in meaning. */
export function comparable(yaml){
  const model=load(yaml), scope=model.scope&&Object.fromEntries(Object.entries(model.scope).map(([k,v])=>[k,isMap(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:1)):v]));
  // "*" stands for every table. Where one table has the column, both spellings mean the same.
  const exact=x=>isMap(x)?Object.fromEntries(Object.entries(x).map(([k,v])=>{
    const [t,c]=k.split("."), homes=t==="*"?Object.keys(model.tables).filter(n=>model.tables[n].includes(c)):[];
    return [homes.length===1&&!Object.hasOwn(x,homes[0]+"."+c)?homes[0]+"."+c:k,v];
  }).sort(([a],[b])=>a<b?-1:1)):x;
  if(scope)for(const k of ["words","values","numbers","sides"])if(scope[k])scope[k]=exact(scope[k]);
  const parts=scope&&Object.fromEntries([...scopeParts,"dates","values","numbers","sides"].filter(k=>k in scope).map(k=>[k,scope[k]]));
  return written({...model,...(parts&&{scope:parts})});
}
