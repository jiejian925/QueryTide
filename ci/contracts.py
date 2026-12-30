import datetime, json, os, re, sqlite3, sys
from pathlib import Path
from pieces import load, names, schema_text
root=Path(sys.argv[1])
PARTS=['day','year','month','monthday']
word=lambda x: isinstance(x,str) and x.strip()
def listed(x,ok=word):
    return isinstance(x,list) and x and all(map(ok,x))
def check_shape(scope,coverage):
    """The site's checks read these lists. One of another shape would switch the receipt of every answer off."""
    for name,d in scope['dates'].items():
        assert any(p in d for p in PARTS) and all(listed(d[p]) for p in [*PARTS,'words'] if p in d),name
        days=[datetime.date.fromisoformat(d.get(k,v)) for k,v in zip(['from','through'],coverage)]
        assert days[0]<=days[1],(name,'has no days')
    for part in ['words','sides']:
        assert all(map(listed,scope.get(part,{}).values())),part
    assert all(listed(x) for roles in scope.get('roles',{}).values() for x in roles.values()),'roles'
    assert all(listed(x,lambda n: type(n) in (int,float)) and len(x)<3 for x in scope.get('numbers',{}).values()),'numbers'
    text=lambda x: word(x) or type(x) in (int,float)
    assert all(listed(x,lambda v: text(v) or listed(v,text)) for x in scope.get('values',{}).values()),'values'
    assert isinstance(scope.get('filters',[]),list),'filters'
def near(a,b):
    """Sums of prices can differ in the last digit between two SQLite versions. The older checks compare whole numbers."""
    if isinstance(a,(int,float)) and isinstance(b,(int,float)): return a==b or abs(a-b)<=1e-9*max(abs(a),abs(b))
    return a==b
def same(a,b):
    return len(a)==len(b) and all(len(x)==len(y) and all(map(near,x,y)) for x,y in zip(a,b))
def check_review(case):
    """The parts that the site reads from a reviewed answer. gitlab.mjs checks the wordings and the names in full."""
    review=case['review']
    datetime.date.fromisoformat(review['on'])
    assert word(review['title']) and all(map(word,review['variants'])),case['question']
    assert all(isinstance(review[k],list) for k in ['variants','fields','measures','metrics']) and review['definition']['metrics'],case['question']
release={'revision':os.getenv('CI_COMMIT_SHA','development'),'models':{}}
for name,count in dict(delivery=2,flights=5,racing=47,commerce=8).items():
    folder=root/name
    files={n:(folder/n).read_text(encoding='utf-8') for n in names(folder)}
    skills=(folder/'skills.md').read_text()
    checks=(folder/'checks.json').read_text()
    # Before anything reads these files, because an error or a listing would repeat the key in the job log.
    assert not re.search(r'(?i)glpat-|github_pat_|sk-(or-v1-)?[a-z0-9]{16}|PRIVATE KEY',''.join(files.values())+skills+checks)
    y=schema_text(files)
    model=load(y)
    tables=model['tables']
    assert model['dataset']==name and len(tables)==count and model['metrics']
    assert len(skills)>50 and len(y)+len(skills)<32000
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
    scope=model.get('scope',{})
    if scope:
        check_shape(scope,model['coverage'])
        dates=scope['dates']
        named=[c for d in dates.values() for part in PARTS for c in d.get(part,[])]
        for part in ['roles','words','values','sides']:
            named+=[ref for ref in scope.get(part,{}) if ref not in ['any','lacks']]
        named+=[ref for roles in scope.get('roles',{}).values() for ref in roles]
        for ref in named:
            table,_,column=ref.partition('.')
            assert any(not column or column in cols for t,cols in tables.items() if table in ['*',t]),ref
        assert all(name in dates for name in [scope['default_date'],*(m['date'] for m in model['metrics'].values() if isinstance(m,dict) and 'date' in m)])
        for rule in scope.get('filters',[]):
            db.execute(f'select 1 from {rule.split(".")[0]} where {rule}')
    tests=json.loads(checks)
    for case in tests:
        db.execute('pragma query_only=off')
        for table in tables: db.execute(f'delete from "{table}"')
        for table,rows in case['sample'].items():
            for row in rows:
                assert set(row)<=set(tables[table])
                db.execute(f'insert into "{table}" ('+','.join(row)+') values ('+','.join('?'*len(row))+')',list(row.values()))
        db.execute('pragma query_only=on')
        result=[list(r) for r in db.execute(case['reference'])]
        if 'review' in case:
            check_review(case)
            assert same(result,case['expected']),(case['question'],result)
            if 'wrong' in case:
                # The sample must tell the accepted query from the one that was flagged, or it proves nothing.
                assert not same([list(r) for r in db.execute(case['wrong'])],case['expected']),(case['question'],'the flagged query passes too')
        else:
            assert result==case['expected'],(case['question'],result)
        print(name,case['question'],result)
    release['models'][name]={'yaml':y,'skills':skills,'reviewed':[{**c['review'],'question':c['question'],'sql':c['reference']} for c in tests if 'review' in c],'tables':tables,'coverage':model['coverage'],
                              **({'keys':model['keys']} if 'keys' in model else {}),'metrics':model['metrics'],**({'scope':scope} if scope else {})}
Path('release.json').write_text(json.dumps(release))
