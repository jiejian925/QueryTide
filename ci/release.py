"""Publish from protected main only. The token is a short-lived GitLab job identity."""
import json, os, sys, urllib.request, urllib.error
mode=sys.argv[1]
if mode not in ('sync','release'):raise ValueError(mode)
payload=json.load(open('studio.json'))
payload['identity']=os.environ['MODEL_TOKEN']
url='https://querytide.vibrantgoldfish3.chatgpt.site/model-'+mode
req=urllib.request.Request(url,data=json.dumps(payload).encode(),headers={'Content-Type':'application/json'})
try:
    result=json.load(urllib.request.urlopen(req,timeout=45))
    if result.get('revision')!=payload['revision']:raise ValueError('Deployment revision mismatch')
    print('Confirmed',mode,result['revision'])
except urllib.error.HTTPError as error:
    print('Release status',error.code)
    raise SystemExit(1)
