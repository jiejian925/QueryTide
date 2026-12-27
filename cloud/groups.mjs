import {DatabaseSync} from "node:sqlite";
import {compile} from "../web/compiler.mjs";
import fs from "node:fs";
const db=new DatabaseSync(process.argv[2],{readOnly:true});
const schema=JSON.parse(fs.readFileSync("hosted/commerce.schema.json"));
const groups={};
for(const f of ["segment","region","country","supplier_region","year","month"]){
  const plan={fields:[f],measures:Object.keys(schema.measures)};
  const {sql,args}=compile(schema,plan);
  const rows=db.prepare(sql).all(...args);
  if(rows.length>200)throw Error(f);
  groups[f]=rows;
  fs.writeFileSync('hosted/commerce.groups.json',JSON.stringify(groups));
  console.log(f,rows.length);
}
