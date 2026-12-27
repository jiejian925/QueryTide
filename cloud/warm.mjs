import {DatabaseSync} from 'node:sqlite';
import {compile} from '../web/compiler.mjs';
import fs from 'node:fs';
const db=new DatabaseSync(process.argv[2],{readOnly:true});
const schema=JSON.parse(fs.readFileSync("hosted/commerce.schema.json"));
const warm={};
for(const [fields,measure,trend=false] of [
  ["region","revenue"],["month","revenue",true],["supplier","gross_profit"],
  ["ship_mode","late_rate"],["segment","gross_profit"],["region","gross_profit"],
  ["segment","orders"],["brand","units"],["ship_mode","items"],["country","late_rate"],
  ["year","revenue",true],["country supplier_country","items"],["region","average_order_value"],
  ["region supplier_region","gross_profit"],["country","revenue"]
]){
  const q=compile(schema,{fields:fields.split(" "),measures:[measure],limit:1000});
  const key=q.sql.split("\nORDER BY")[0];
  const rows=db.prepare(key).all();
  if(rows.length>5000)throw Error(fields);
  warm[key]=rows;
  console.log(fields,measure,rows.length);
  fs.writeFileSync("hosted/commerce.warm.json",JSON.stringify(warm));
}
db.close();
