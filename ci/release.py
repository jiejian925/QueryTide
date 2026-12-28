"""Publish from protected main only. The token is a short-lived GitLab job identity."""
import json, os, sys, urllib.request, urllib.error
mode=sys.argv[1]
url="https://querytide.vibrantgoldfish3.chatgpt.site/model-"
headers={"Content-Type":"application/json","User-Agent":"QueryTide-GitLab-CI/1.0"}
if mode=="probe":
    # No identity is issued to this MR job. Only the worker's specific denial is a pass.
    req=urllib.request.Request(url+"sync",data=b"{}",headers=headers)
    try:
        urllib.request.urlopen(req,timeout=15)
    except urllib.error.HTTPError as error:
        if error.code==403 and b"Protected GitLab release required" in error.read(512):
            print("Reached the Studio worker. Anonymous update refused.")
            raise SystemExit(0)
        print("Gateway returned",error.code)
    raise SystemExit(1)
if mode not in ('sync','release'):raise ValueError(mode)
payload=json.load(open('studio.json'))
payload['identity']=os.environ['MODEL_TOKEN']
url+=mode
req=urllib.request.Request(url,data=json.dumps(payload).encode(),headers=headers)
try:
    result=json.load(urllib.request.urlopen(req,timeout=45))
    if result.get('revision')!=payload['revision']:raise ValueError('Deployment revision mismatch')
    print('Confirmed',mode,result['revision'])
except urllib.error.HTTPError as error:
    print('Release status',error.code)
    raise SystemExit(1)
