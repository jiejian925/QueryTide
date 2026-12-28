import json, os, re, sqlite3, sys, yaml
from pathlib import Path
root=Path(sys.argv[1])
release={'revision':os.getenv('CI_COMMIT_SHA','development'),'models':{}}
for name,count in dict(delivery=2,flights=5,racing=47,commerce=8).items():
    folder=root/name
    y=(folder/'schema.yml').read_text()
    skills=(folder/'skills.md').read_text()
    model=yaml.safe_load(y)
    tables=model['tables']
    assert model['dataset']==name and len(tables)==count and model['metrics']
    assert len(skills)>50 and len(y)+len(skills)<32000
    assert not re.search(r'glpat-|sk-[a-z0-9]{16}|PRIVATE KEY',y+skills)
    for link in model['relationships']:
        for pair in link.split(' AND '):
            left,right=pair.split(' = ')
            for ref in [left,right]:
                table,column=ref.split('.')
                assert column in tables[table],ref
    for table,sets in model.get('keys',{}).items():
        assert sets and all(k and set(k)<=set(tables[table]) for k in sets),table
    db=sqlite3.connect(':memory:')
    for t,cols in tables.items():
        assert all(re.fullmatch(r'[a-zA-Z_]\w*',x) for x in [t,*cols])
        db.execute(f'create table "{t}"('+','.join(f'"{x}"' for x in cols)+')')
    for metric,m in model['metrics'].items():
        if isinstance(m,dict):
            assert m['description'],metric
            for formula in [m['sql'],*m.get('same_as',[])]:
                used=[t for t in tables if re.search(rf'\b{t}\.',formula)]
                assert used,(metric,'write each column as table.column')
                db.execute(f'select {formula} from '+','.join(used)).fetchall()
    tests=json.loads((folder/'checks.json').read_text())
    for case in tests:
        for table,rows in case['sample'].items():
            for row in rows:
                assert set(row)<=set(tables[table])
                db.execute(f'insert into "{table}" ('+','.join(row)+') values ('+','.join('?'*len(row))+')',list(row.values()))
        db.execute('pragma query_only=on')
        result=[list(r) for r in db.execute(case['reference'])]
        assert result==case['expected'],(case['question'],result)
        print(name,case['question'],result)
    release['models'][name]={'yaml':y,'skills':skills,'tables':tables,'coverage':model['coverage'],
                              **({'keys':model['keys']} if 'keys' in model else {}),'metrics':model['metrics']}
Path('release.json').write_text(json.dumps(release))
