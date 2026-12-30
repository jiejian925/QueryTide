"""Build Studio source from a single Git revision. Never include test material in the model prompt."""
import json, os, sys, pathlib
root=pathlib.Path(sys.argv[1])
data=json.loads(pathlib.Path("release.json").read_text())
data['files']={}
for db in data['models']:
    allowed={'schema.yml','skills.md','checks.json'}
    if db!='commerce': allowed.update({'preview.yml',db+'.yml'})
    if db=='delivery': allowed.add('compare-delivery.md')
    files={}
    for name in sorted(allowed):
        path=root/db/name
        # Each reviewed answer adds its test to checks.json. gitlab.mjs has the same limit.
        if path.is_symlink() or path.stat().st_size>(500000 if name=='checks.json' else 65536): raise ValueError('Invalid model file')
        files[name]=path.read_text()
    data['files'][db]=files
data['pipeline']=int(os.getenv('CI_PIPELINE_ID','0'))
pathlib.Path('studio.json').write_text(json.dumps(data))
