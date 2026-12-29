"""Build a self-contained dashboard with replay and the recorded benchmark."""
import base64
import json
from pathlib import Path
from fastapi.testclient import TestClient
# Never bake a developer's local model into a shareable demo.
from tempfile import TemporaryDirectory
from studio import projects
from app import app

demo_home=TemporaryDirectory()
projects.HOME=Path(demo_home.name)

static = Path("static")
client = TestClient(app)
bundle = dict(report=json.loads((static/"benchmark.json").read_text()),data={})
for dataset in ("delivery","flights","racing"):
    catalog=client.get("/catalog?dataset="+dataset).json()
    catalog["live"]=False
    answers={}
    followups={}
    def replay(q,previous=None):
        response=client.post("/ask",json={"dataset":dataset,"question":q,"mode":"replay","previous":previous})
        response.raise_for_status()
        return response.json()
    for question in catalog["examples"]:
        result=replay(question)
        if dataset=="delivery" and result["action"]=="query":
            followups[question]=dict(replay("Just SP, same months.",result["id"]),followupOf=question)
        answers[question]=result
    bundle["data"][dataset]=dict(catalog=catalog,answers=answers,followups=followups)
html=(static/"index.html").read_text().replace('<link rel="stylesheet" href="/studio.css">','')
font=base64.b64encode((static/"archivo.woff2").read_bytes()).decode()
css=(static/"style.css").read_text().replace("archivo.woff2","data:font/woff2;base64,"+font)
html=html.replace('<link rel="stylesheet" href="/style.css">','<style>'+css+'</style>')
js="window.PACK="+json.dumps(bundle)+";\n"+(static/"app.js").read_text()
html=html.replace('<script src="/app.js"></script>',"<script>"+js.replace("</script","<\\/script")+"</script>")
html+="\n<!--"+(static/"font-license.txt").read_text().replace("--","—")+"-->\n"
Path("Delivery-Lens.html").write_text(html)
