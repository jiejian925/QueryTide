// The model writes SQLite. Values and source files never come from an executable client plan.
const blocked=/\b(?:update|insert|delete|replace|create|drop|alter|attach|detach|pragma|vacuum|reindex|analyze|begin|commit|rollback|transaction|savepoint|release|recursive|cross|returning|explain|load_extension|readfile|writefile|fts3_tokenizer|eval|sqlite\w*|pragma_\w*|d1_\w*|_cf\w*|qt_\w*|json_each|json_tree|generate_series|randomblob|zeroblob|printf|format)\b/i;
export function statement(model,q) {
  if(typeof q?.sql!=="string" || q.sql.length>6000) throw Error("Missing or oversized SQL.");
  const sql=q.sql.trim().replace(/;$/,"");
  const clean=sql.replace(/'(?:''|[^'])*'/g,"''");
  if(!/^(?:select|with)\s/i.test(clean) || /;|--|\/\*|\*\/|\x00|[\x60\[\]"@$:]/.test(clean) ||
     clean.replaceAll("''","").includes("'") || blocked.test(clean) ||
     (clean.match(/\bjoin\b/ig)||[]).length>12) throw Error("Only a bounded read-only SELECT is allowed.");
  const tables=new Set(Object.keys(model.tables).map(k=>k.toLowerCase()));
  for(const m of clean.matchAll(/(?:\bwith\s+|,\s*)(\w+)\s+as\s*\(/gi)) tables.add(m[1].toLowerCase());
  if(!/\bfrom\b/i.test(clean)) throw Error("The query must use data.");
  for(const m of clean.matchAll(/\b(?:from|join)\s+([^\s,()]+)/gi)){
    if(!tables.has(m[1].toLowerCase())) throw Error("Use only tables in the selected model.");
  }
  const args=q.parameters??[];
  if(!Array.isArray(args)||args.length>60 || args.length!==(clean.match(/\?/g)||[]).length ||
     args.some(x=>!(typeof x==="string"&&x.length<=180 || typeof x==="number"&&Number.isFinite(x))))
     throw Error("Check SQL parameters.");
  for(const k of ["fields","measures"])
    if(!Array.isArray(q[k])||q[k].some(x=>typeof x!=="string"||!/^[a-z][a-z0-9_]{0,59}$/i.test(x)))throw Error("Check result aliases.");
  const keys=[...q.fields,...q.measures];
  if(keys.length===0||keys.length>18||new Set(keys).size!==keys.length)throw Error("Use unique result aliases.");
  return {sql:"SELECT * FROM (\n"+sql+"\n) AS answer LIMIT 501",args,fields:q.fields,measures:q.measures,n:500,lineage:[]};
}
export function resultShape(query,rows) {
  if(!rows.length)return;
  const names=Object.keys(rows[0]);
  // SQLite returns a name as the SELECT writes it, whatever its capitals.
  for(const k of ["fields","measures"])query[k]=query[k].map(x=>names.find(n=>n.toLowerCase()===x.toLowerCase())??x);
  if(![...query.fields,...query.measures].every(k=>names.includes(k))){
    query.measures=names.filter(k=>typeof rows[0][k]==="number"&&!/^(year|season|month|id)$/i.test(k));
    query.fields=names.filter(k=>!query.measures.includes(k));
  }
}
