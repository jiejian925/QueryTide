"""Publish build-verified snapshots only, with the temporary token on stdin."""
import hashlib,sys,json,urllib.request,pathlib
root=pathlib.Path(sys.argv[1])
base="https://querytide.vibrantgoldfish3.chatgpt.site/warehouse/"
token=input().strip()
for name,record in json.loads((root/'sources.json').read_text()).items():
    url=base+name
    data=(root/(name+'.gz')).read_bytes()
    req=urllib.request.Request(url,method='PUT',headers={'X-Replica-Token':token,'Content-Type':'application/octet-stream'},data=data)
    print(name,urllib.request.urlopen(req,timeout=100).read(),flush=True)
    assert hashlib.sha256(urllib.request.urlopen(url,timeout=100).read()).hexdigest()==record['sha']
