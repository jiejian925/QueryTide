import os,urllib.request
request=urllib.request.Request('https://querytide.vibrantgoldfish3.chatgpt.site/model-release',data=open('release.json','rb').read(),headers={'Authorization':'Bearer '+os.environ['MODEL_TOKEN'],'Content-Type':'application/json'})
print(urllib.request.urlopen(request,timeout=30).read().decode())
