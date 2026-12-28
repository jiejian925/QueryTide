import {createRemoteJWKSet,jwtVerify} from 'jose';
const keys=createRemoteJWKSet(new URL("https://gitlab.com/oauth/discovery/keys"));
export async function validateRelease(request,baseline) {
  const {payload:p}=await jwtVerify((request.headers.get("authorization")||"").replace(/^Bearer /,""),keys,{
    issuer:"https://gitlab.com", audience:"https://querytide.vibrantgoldfish3.chatgpt.site",algorithms:["RS256"],maxTokenAge:900});
  if(String(p.project_id)!=="90796439" || p.ref_type!=="branch" || p.ref!=="main" ||
      String(p.ref_protected)!=="true" || p.pipeline_source!=="push")throw Error();
  const data=await request.json();
  if(!p.sha || p.sha!==data.revision || !Number.isSafeInteger(+p.pipeline_id))throw Error();
  const models={};
  for(const [db,m] of Object.entries(baseline.models)){
    const {yaml,skills,tables}=data.models[db];
    if(typeof yaml!=="string"||typeof skills!=="string"||!yaml||!skills||yaml.length+skills.length>32000||
       JSON.stringify(tables)!==JSON.stringify(m.tables)||/glpat-|sk-[a-z0-9]{16}|PRIVATE KEY/i.test(yaml+skills))throw Error();
    models[db]={...m,yaml,skills};
  }
  return {models,revision:p.sha,pipeline:+p.pipeline_id};
}
