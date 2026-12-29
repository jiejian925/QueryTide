"""Build normalized cloud SQLite replicas without joining or dropping source tables."""
import gzip,hashlib,json,sqlite3,shutil,sys
from pathlib import Path
import duckdb
from engine.build import generate

# Columns that spell the same thing. A question may say Delta where the query filters DL.
SPELLINGS={
    'flights':{'airlines':'carrier,name','airports':'faa,name'},
    'racing':{'drivers':'id,name,fullName,abbreviation','constructors':'id,name,fullName','circuits':'id,name,fullName,placeName',
              'countries':'id,name,alpha2Code,alpha3Code,demonym','grands_prix':'id,name,fullName,shortName','continents':'id,name,demonym',
              'engine_manufacturers':'id,name','tyre_manufacturers':'id,name'},
}
def names(root):
    """The spellings of each named thing. The hosted app compares them with a question and never sends them to the AI."""
    out={}
    for name,tables in SPELLINGS.items():
        db=sqlite3.connect(root/(name+'.sqlite'))
        out[name]=[list(dict.fromkeys(v for v in row if v)) for t,cols in tables.items() for row in db.execute(f'select {cols} from {t} order by 1')]
        db.close()
    return out

def export(root):
    root.mkdir(exist_ok=True,parents=True)
    meta={}
    for name in ['delivery','flights','racing']:
        path=root/(name+'.sqlite')
        path.unlink(missing_ok=True)
        if name=='flights':
            shutil.copyfile('datasets/flights.sqlite',path)
        out=sqlite3.connect(path)
        if name=='delivery':
            src=duckdb.connect()
            src.execute('create table orders(order_id integer,state varchar,purchase_date date,status varchar,actual timestamp,promised date)')
            generate(src,42)
            out.executescript('create table orders(order_id integer primary key,state text,purchase_date text);create table shipments(order_id integer primary key references orders,status text,actual text,promised text);')
            rows=src.execute("select order_id,state,purchase_date::varchar,status,actual::date::varchar,promised::varchar from orders").fetchall()
            out.executemany('insert into orders values(?,?,?)',[r[:3] for r in rows])
            out.executemany('insert into shipments values(?,?,?,?)',[(r[0],*r[3:]) for r in rows])
            src.close()
        if name=='racing':
            src=duckdb.connect('datasets/racing.duckdb',read_only=True)
            for table, in src.execute('show tables').fetchall():
                cursor=src.execute(f'select * from "{table}"')
                columns=','.join(f'"{c[0]}" TEXT' for c in cursor.description)
                stmt=f'insert into "{table}" values('+','.join('?'*len(cursor.description))+')'
                out.execute(f'create table "{table}"({columns})')
                while chunk:=cursor.fetchmany(5000):
                    out.executemany(stmt,chunk)
            src.close()
            for t in ['drivers','races','constructors','circuits','countries']:
                out.execute(f'create unique index idx_{t} on {t}(id)')
            out.execute('create index result_key on races_race_results(raceId,driverId)')
            out.execute('create index stop_key on races_pit_stops(raceId,driverId)')
        out.commit()
        tables={t:[c[1] for c in out.execute(f'pragma table_info("{t}")')] for t, in out.execute("select name from sqlite_master where type='table' and name not like 'sqlite_%' order by name").fetchall()}
        out.close()
        data=gzip.compress(path.read_bytes(),compresslevel=4,mtime=0)
        (root/(name+'.gz')).write_bytes(data)
        meta[name]=dict(sha=hashlib.sha256(data).hexdigest(),tables=tables,size=len(data))
        print(name,len(tables),len(data),flush=True)
    (root/'sources.json').write_text(json.dumps(meta))
    (root/'names.json').write_text(json.dumps(names(root)))
if __name__=='__main__':export(Path(sys.argv[1]))
