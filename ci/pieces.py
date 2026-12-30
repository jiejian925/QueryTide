"""Joins model.yml and its table files into one schema, as web/pieces.mjs does on the site. The tests compare the two."""
import json, re, yaml
MODEL=['dataset','dialect','coverage','grain','tables','relationships','scope']
SCOPE=['default_date','roles','words','filters']
TABLE=['table','keys','columns','words','dates','metrics']
COLUMN=['words','values','numbers','sides']
PARTS=['day','year','month','monthday']
METRIC=['description','date','sql','same_as']

class Loader(yaml.SafeLoader):
    """Refuses a repeated name, which YAML would otherwise settle by dropping the first one."""
def mapping(loader,node):
    names=[loader.construct_object(k,deep=True) for k,_ in node.value]
    assert len(set(names))==len(names),'A name is repeated'
    return yaml.SafeLoader.construct_mapping(loader,node,deep=True)
Loader.add_constructor('tag:yaml.org,2002:map',mapping)
load=lambda text: yaml.load(text,Loader)

def only(file,x,parts):
    assert isinstance(x,dict),(file,'has the wrong shape')
    odd=[k for k in x if k not in parts]
    assert not odd,(file,odd[0],'is not a part that belongs there')
    return x
def entries(file,x,part):
    """A part that is left out is empty. One that is there without a value is a mistake."""
    return only(file,x[part],x[part] or []).items() if part in x else []
def once(to,name,x,file):
    assert name not in to,(file,name,'is defined twice')
    to[name]=x
def names(folder):
    """The files that hold the schema of a dataset."""
    if not (folder/'model.yml').exists(): return ['schema.yml']
    assert not (folder/'schema.yml').exists(),(folder.name,'has a schema.yml beside its model.yml')
    return ['model.yml',*sorted('tables/'+p.name for p in (folder/'tables').iterdir())]
def join(files):
    model=only('model.yml',load(files['model.yml']),MODEL)
    given=only('model.yml',model.get('scope'),SCOPE)
    listed=['tables/'+t+'.yml' for t in model['tables']]
    assert sorted(listed)==sorted(f for f in files if f.startswith('tables/')),'model.yml must name each file in the tables folder once'
    tables,keys,metrics={},{},{}
    scope={**given,'dates':{},'words':dict(only('model.yml',given.get('words',{}),['any','lacks'])),'values':{},'numbers':{},'sides':{}}
    for t in model['tables']:
        file='tables/'+t+'.yml'
        x=only(file,load(files[file]),TABLE)
        assert x['table']==t,(file,'table must be',t)
        tables[t]=[c for c,_ in entries(file,x,'columns')]
        if 'keys' in x: keys[t]=x['keys']
        if 'words' in x: once(scope['words'],t,x['words'],file)
        for c,about in entries(file,x,'columns'):
            for part,value in only(file,{} if about is None else about,COLUMN).items(): once(scope[part],t+'.'+c,value,file)
        for name,d in entries(file,x,'dates'):
            only(file,d,[*PARTS,'from','through','words'])
            once(scope['dates'],name,{k:[t+'.'+c for c in v] if k in PARTS else v for k,v in d.items()},file)
        for name,m in entries(file,x,'metrics'):
            assert all(isinstance(only(file,m,METRIC).get(k),str) and m[k] for k in ['description','sql']),(file,name,'needs a description and a sql line')
            once(metrics,name,m,file)
    out={k:model[k] for k in ['dataset','dialect','coverage','grain']}
    out.update(tables=tables,relationships=model['relationships'])
    if keys: out['keys']=keys
    out['metrics']=metrics
    out['scope']={k:scope[k] for k in ['default_date','dates','roles','words','values','numbers','sides','filters'] if k in scope and scope[k]!={}}
    return out

def scalar(x,flow=False):
    if not isinstance(x,str): return json.dumps(x)
    if re.fullmatch(r"[A-Za-z][A-Za-z0-9_ .()*<>=+/'%,-]*",x) and not x.endswith(' ') and x.lower() not in ('y','n','yes','no','on','off','true','false','null') and not (flow and ',' in x): return x
    return "'"+x.replace("'","''")+"'" if re.fullmatch('[^\x00-\x1f\x7f-\x9f\u2028\u2029\ufeff]*',x) else json.dumps(x,ensure_ascii=False)
def flow(x):
    if isinstance(x,list): return '['+', '.join(map(flow,x))+']'
    if isinstance(x,dict): return '{'+', '.join(scalar(k,True)+': '+flow(v) for k,v in x.items())+'}'
    return scalar(x,True)
def line(name,x): return scalar(name,True)+': '+(scalar(x) if isinstance(x,str) else flow(x))+'\n'
def rows(x,pad): return '\n'+''.join(pad+'- '+(scalar(v) if isinstance(v,str) else flow(v))+'\n' for v in x) if isinstance(x,list) and x else ' '+flow(x)+'\n'
def block(x,pad,write): return '\n'+''.join(pad+write(k,v) for k,v in x.items()) if isinstance(x,dict) and x else ' '+flow(x)+'\n'
def written(m):
    nested=lambda k,x: scalar(k,True)+':'+block(x,'    ',line) if isinstance(x,dict) else line(k,x)
    return (line('dataset',m['dataset'])+line('dialect',m['dialect'])+'coverage:'+rows(m['coverage'],'')+line('grain',m['grain'])
        +'tables:'+block(m['tables'],'  ',lambda t,cols: scalar(t,True)+':'+rows(cols,'  '))
        +'relationships:'+rows(m['relationships'],'')+('keys:'+block(m['keys'],'  ',line) if 'keys' in m else '')
        +'metrics:'+block(m['metrics'],'  ',nested)+('scope:'+block(m['scope'],'  ',nested) if 'scope' in m else ''))
def schema_text(files): return written(join(files)) if 'model.yml' in files else files['schema.yml']
