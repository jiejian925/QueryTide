"""30 pre-specified tasks. Only the question and dataset reach /ask."""
from pathlib import Path
import json
import time
from concurrent.futures import ThreadPoolExecutor

OUT=Path("results")
# Question, measure, dimension, start, exclusive stop, filter, operation, limit, minimum.
D="delivery"
F="flights"
R="racing"
CASES={
D:[
("Show the monthly late delivery rate for the first half of 2018.","late_rate","purchase_month","201801","201807"),
("Compare late orders by state during Q3 2018.","late_orders","state","201807","201810"),
("How many eligible orders did SP have in each month of 2018?","eligible_orders","purchase_month","201801","201901","SP"),
("For December 2018 alone, compare the late share by state.","late_rate","state","201812","201901"),
("Chart monthly late order counts for RJ from March through August 2018.","late_orders","purchase_month","201803","201809","RJ"),
("Rank the three worst months by late rate in SP during 2018, highest first.","late_rate","purchase_month","201801","201901","SP","highest",3),
("For April through September 2018, find the two states with the lowest late rates among those with at least 1,000 eligible orders.","late_rate","state","201804","201810",None,"lowest",2,1000),
("For MG show successive month-to-month changes in late rate in percentage points within July–December 2018. Omit July.","late_rate","purchase_month","201807","201901","MG","change"),
("Between 15 February and 20 November 2018 inclusive, rank the top two states by late order count.","late_orders","state","20180215","20181121",None,"highest",2),
("Which three months in 2018 had the smallest late share in BA among months with at least 190 eligible orders?","late_rate","purchase_month","201801","201901","BA","lowest",3,190)],
F:[
("Plot the monthly arrival delay rate in Q1 2013.","delay_rate","month","201301","201304"),
("Show arrivals at least 15 minutes late by origin airport in August 2013.","delayed","origin","201308","201309"),
("For JFK in 2013 compare arrival delay rates by precipitation category.","delay_rate","weather","201301","201401","JFK"),
("How many recorded arrivals did each airline have from Newark (EWR) in Q2 2013?","arrivals","carrier","201304","201307","EWR"),
("Compare 2013 delayed arrival counts by aircraft engine type.","delayed","aircraft","201301","201401"),
("At LGA in 2013 rank the top three carriers by arrival delay rate, requiring 2,000 or more recorded arrivals per carrier.","delay_rate","carrier","201301","201401","LGA","highest",3,2000),
("Which two months had the lowest arrival delay rates for JFK departures from Memorial Day (May 27) through Labor Day (September 2) 2013 inclusive?","delay_rate","month","20130527","20130903","JFK","lowest",2),
("For EWR departures show percentage-point changes in arrival delay rate between successive months within January through June 2013, omitting the first month.","delay_rate","month","201301","201307","EWR","change"),
("For JFK in the second half of 2013, rank the three destination time zones with the most arrivals at least 15 minutes late.","delayed","destination_zone","201307","201401","JFK","highest",3),
("Rank the two engine types with the highest arrival delay rates for EWR in 2013 among groups with at least 500 recorded arrivals.","delay_rate","aircraft","201301","201401","EWR","highest",2,500)],
R:[
("Show yearly podium rates for 2015 through 2024.","podium_rate","season","201501","202501"),
("Compare podium finish counts by constructor in 2022.","podiums","constructor","202201","202301"),
("Show all race entry counts by circuit type from 2000 through 2009.","entries","circuit_type","200001","201001"),
("Compare podium rates by recorded pit stop band in the 2023 season.","podium_rate","pit_band","202301","202401"),
("How many entries were there per season on street circuits from 2019 to 2025 inclusive?","entries","season","201901","202601","STREET"),
("Rank the top four constructors by podium rate on street circuits over 2015–2025 inclusive, requiring at least 40 entries each.","podium_rate","constructor","201501","202601","STREET","highest",4,40),
("Show successive season-to-season changes in podium rate in percentage points within 2016–2025, excluding the first season from the output.","podium_rate","season","201601","202601",None,"change"),
("Rank the five driver nationalities with the most podium finishes on STREET circuits in the 2010s.","podiums","driver_origin","201001","202001","STREET","highest",5),
("Which two recorded pit stop bands had the lowest podium rate in 2018–2025 inclusive among bands with at least 100 entries?","podium_rate","pit_band","201801","202601",None,"lowest",2,100),
("From 1 July 2021 through 30 June 2024 inclusive, rank the top three teams by podium share among constructors with 60 or more race entries.","podium_rate","constructor","20210701","20240701",None,"highest",3,60)]
}


def tasks():
    for name,cases in CASES.items():
        for i,case in enumerate(cases):
            yield f"{name}-{i+1:02}",name,case


def run(client,first=None):
    OUT.mkdir(exist_ok=True)
    def one(item):
        key,name,case=item
        file=OUT/(key+".json")
        if file.exists():
            return
        response=first if key=="delivery-01" and first is not None else client.post(
            "/ask",json=dict(dataset=name,question=case[0],mode="live"))
        data=response.json()
        data.pop("id",None)
        file.write_text(json.dumps(data,indent=2))
        print(key,response.status_code,data.get("action"),flush=True)
    with ThreadPoolExecutor(3) as pool:
        list(pool.map(one,tasks()))


if __name__=="__main__":
    from run import enable
    enable("tok")
    from fastapi.testclient import TestClient
    from app import app
    run(TestClient(app))
