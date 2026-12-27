import assert from "node:assert/strict";
import worker from "../dist/server/index.js";
import {DatabaseSync} from "node:sqlite";
const db=new DatabaseSync(process.argv[2],{readOnly:true});
const env={DB:{prepare(sql){return {
  first:()=>({ready:1}),bind:(...args)=>({all:()=>({results:db.prepare(sql).all(...args)})})
}}}};
async function check(plan){
 const r=await worker.fetch(new Request("https://qt.invalid/commerce",{method:"POST",headers:{Origin:"https://qt.invalid","X-QueryTide":"studio"},body:JSON.stringify([plan])}),env);
 assert.equal(r.status,200);
 return (await r.json()).results[0];
}
const p={fields:["segment"],measures:["gross_profit","revenue","margin_rate","orders","customers"],order_by:"gross_profit",direction:"desc"};
const a=await check(p);
assert(a.precomputed);
assert.equal(a.rows.length,5);
assert.equal(a.rows[0].gross_profit,12301761803.59);
assert.equal(a.rows[0].segment,"BUILDING");
assert.deepEqual(Object.keys(a.rows[0]),[...p.fields,...p.measures]);
const b=await check({...p,where:[{field:"order_id",value:1}]});
assert(!b.precomputed);
assert(b.rows.length===1 && b.rows[0].orders===1);
assert.deepEqual((await check({...p,limit:2})).rows,a.rows.slice(0,2));
assert.equal((await check({...p,direction:"asc",limit:1})).rows[0].segment,"AUTOMOBILE");
console.log("Multi-measure selection, filter bypass, order-key lookup and ranking passed",b.rows);
