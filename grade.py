"""Independent reference using source rows and Python lookups, no planner or compiler."""
from collections import Counter,defaultdict
from datetime import date
from math import isclose
from pathlib import Path
import json
import sqlite3

import duckdb
from benchmark import tasks,OUT,D,F,R


def raw(name):
    if name==D:
        with duckdb.connect("seeded.duckdb",read_only=True) as db:
            for day,state,late in db.execute("select purchase_date,state,late from delivery").fetchall():
                yield str(day),state,late,dict(state=state,purchase_month=str(day.replace(day=1)))
    elif name==F:
        db=sqlite3.connect("file:datasets/flights.sqlite?mode=ro",uri=True)
        weather={(o,h):p for o,h,p in db.execute("select origin,time_hour,precip from weather")}
        engines=dict(db.execute("select tailnum,engine from planes"))
        zones=dict(db.execute("select faa,tzone from airports"))
        for m,d,o,delay,carrier,h,tail,dest in db.execute(
                "select month,day,origin,arr_delay,carrier,time_hour,tailnum,dest from flights"):
            if delay is None:
                continue
            rain=weather.get((o,h))
            yield str(date(2013,m,d)),o,delay>=15,dict(month=str(date(2013,m,1)),origin=o,carrier=carrier,
                    aircraft=engines.get(tail) or "Unknown",destination_zone=zones.get(dest) or "Unknown",
                    weather="Unknown" if rain is None else "Wet" if rain>0 else "Dry")
        db.close()
    else:
        with duckdb.connect("datasets/racing.duckdb",read_only=True) as db:
            race={k:(d,c) for k,d,c in db.execute("select id,date,circuitType from races").fetchall()}
            teams=dict(db.execute("select id,name from constructors").fetchall())
            origins=dict(db.execute("select id,nationalityCountryId from drivers").fetchall())
            stops=Counter(db.execute("select raceId,driverId from races_pit_stops").fetchall())
            for rid,driver,team,pos in db.execute("select raceId,driverId,constructorId,positionNumber from races_race_results").fetchall():
                day,kind=race[rid]
                band=["No record","1 stop","2 stops","3+ stops"][min(3,stops[rid,driver])]
                yield day,kind,pos in {"1","2","3"},dict(season=day[:4],constructor=teams[team],circuit_type=kind,
                        driver_origin=origins[driver],pit_band=band)


def iso(s):
    return f"{s[:4]}-{s[4:6]}-{s[6:] or '01'}"


def spec(case):
    q,m,g,start,end,*rest=case
    flt,op,limit,minimum=rest+[None,"series",None,0][len(rest):]
    return dict(metric=m,group_by=g,start=iso(start),end_exclusive=iso(end),filter=flt,
                operation=op,limit=limit,minimum=minimum)


def reference(name):
    specs={k:spec(c) for k,n,c in tasks() if n==name}
    counts={k:defaultdict(lambda:[0,0]) for k in specs}
    for day,category,event,dimensions in raw(name):
        for k,p in specs.items():
            if p["start"]<=day<p["end_exclusive"] and p["filter"] in (None,category):
                a=counts[k][dimensions[p["group_by"]]]
                a[0]+=int(event)
                a[1]+=1
    output={}
    for k,p in specs.items():
        m=p["metric"]
        op=p["operation"]
        rows=[]
        for label,(events,total) in sorted(counts[k].items()):
            if total>=p["minimum"]:
                value=events/total if m.endswith("_rate") else events if m in ("late_orders","delayed","podiums") else total
                rows.append([label,value])
        if op=="change":
            rows=[[b[0],round((b[1]-a[1])*100,6)] for a,b in zip(rows,rows[1:])]
        if op in ("highest","lowest"):
            rows.sort(key=lambda r:r[1],reverse=op=="highest")
            rows=rows[:p["limit"]]
        assert rows,k
        output[k]=rows
    return output


def grade():
    refs={k:v for name in (D,F,R) for k,v in reference(name).items()}
    report=[]
    for key,name,case in tasks():
        data=json.loads((OUT/(key+".json")).read_text())
        p=spec(case)
        actual=data.get("plan",{}).copy()
        actual["filter"]=actual.pop("state",actual.pop("filter_value",None))
        options=data.get("analysis",{}).copy()
        chart=options.pop("chart",None)
        actual.update(options)
        measure="change_pp" if p["operation"]=="change" else p["metric"]
        rows=[[r["bucket"],r.get(measure)] for r in data.get("rows",[])]
        expected=refs[key]
        match=len(rows)==len(expected) and all(x==y and a is not None and isclose(a,b,abs_tol=1e-7)
                for (x,a),(y,b) in zip(rows,expected))
        charts=["diverging"] if p["operation"]=="change" else ["horizontal","bar"] if p["operation"]!="series" or p["group_by"] not in ("purchase_month","month","season") else ["line","bar"]
        passed=match and p==actual
        original=OUT/"first"/(key+".json")
        first_error=json.loads(original.read_text()).get("detail") if original.exists() else None
        item=dict(first_pass=passed and not first_error,first_error=first_error,key=key,dataset=name,difficulty="Medium" if int(key[-2:])<=5 else "Hard",question=case[0],
                  expected=expected,reference=p,actual=rows,answer=data,correct=passed,chart_ok=bool(rows) and chart in charts)
        report.append(item)
        print(key,passed,chart,item["chart_ok"],"" if passed else (actual,p,data.get("detail")))
    Path("static/benchmark.json").write_text(json.dumps(report,ensure_ascii=False,indent=1))


if __name__=="__main__":
    grade()
