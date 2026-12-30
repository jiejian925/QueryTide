/*
 * What the hosted server does for a question, inside the page. The planner itself is cloud/intelligence.mjs, unchanged,
 * so the join check, the receipt, the comparison with the question and the second try are the ones of the live site.
 */
const loaded={};
const json=(body,status=200)=>Response.json(body,{status});
const fail=(detail,status)=>json({detail},status);
const decode=path=>loaded[path];
const read=async(bucket,key)=>({value:bucket.get(key)??null});
const admin=()=>false;
const quota=async()=>({});
