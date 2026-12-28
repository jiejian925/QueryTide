async function registry(r,env,path){
  if(path==="/model-release" && r.method==="POST"){
    try{
      const release=await validateRelease(r,baseModels());
      const {value,etag}=await read(env.BUCKET,"models/active");
      if(value && release.pipeline<=value.pipeline)return fail("Superseded release",409);
      if(!await write(env.BUCKET,"models/active",release,etag))return fail("Conflicting release",409);
      return json({revision:release.revision});
    }catch{return fail("Protected GitLab release required",403)}
  }
  if(path.startsWith("/warehouse/")){
    const db=path.slice(11),inventory=replicas();
    if(!Object.hasOwn(inventory,db))return fail("Unknown database",404);
    const {sha,size}=inventory[db],key="warehouse/"+sha;
    if(r.method==="PUT" && env.QT_REPLICA_TOKEN && env.QT_REPLICA_TOKEN===r.headers.get("X-Replica-Token")){
      if(Number(r.headers.get("Content-Length"))!==size)return fail("Size mismatch",400);
      const bytes=await r.arrayBuffer();
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),v=>v.toString(16).padStart(2,"0")).join("");
      if(digest!==sha)return fail("Build mismatch",400);
      await env.BUCKET.put(key,bytes);
      return json({size});
    }
    if(r.method!=="GET")return fail("Read only",403);
    const item=await env.BUCKET.get(key);
    if(!item)return fail("Replica unavailable",503);
    return new Response(item.body,{headers:{"Content-Type":"application/octet-stream","Cache-Control":"public,max-age=1800","ETag":'"'+sha+'"'}});
  }
  return fail("Not found",404);
}
