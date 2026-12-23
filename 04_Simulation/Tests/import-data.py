"""Rebuild trace files from pinned upstream records, preserving tabulated tenths."""
import csv
import hashlib
import io
import json
import pathlib
import urllib.request

project=pathlib.Path(__file__).resolve().parents[2]
sources={
    "wltc":("https://raw.githubusercontent.com/JRCSTU/wltp/18650f372044371ed994a161a93473a75e76d2a9/wltp/cycles/V_class3b.txt",
             "3df48abd608c5b01abf5c0d8c64a4e5c030f164b3bd98d4073361b46eb6fef67"),
    "cltc":("https://raw.githubusercontent.com/muziing/CLTC/main/data/CSV/CLTC-P-2019.csv",
             "2940f0e265fdc7575a66c90ba1c7906e37b975f42ee0d94c8d0f03fb393515ce"),
    "check":("https://raw.githubusercontent.com/MOTIVES-LAB/GECR_web/main/data/CLTC_P.js",
             "72d384e29f55ae7cf006e925dba814975af4a37a47967f511bbc180cf66d59a0")
}
def read(key):
    url,digest=sources[key]
    with urllib.request.urlopen(url,timeout=30) as response:
        data=response.read()
    if hashlib.sha256(data).hexdigest()!=digest:
        raise ValueError(f"Source changed, verify data before reimporting {url}")
    return data.decode("utf-8-sig")

wltc=list(map(float,read("wltc").split()))
csv_rows=list(csv.reader(io.StringIO(read("cltc"))))[1:]
assert [int(row[0]) for row in csv_rows]==list(range(1801))
cltc=[float(row[1]) for row in csv_rows]
check=json.loads(read("check").split("=",1)[1])
assert [int(t) for t,v in check]==list(range(1,1801))
assert [float(v) for t,v in check]==cltc[1:]
js="// Normalized 1 Hz reference traces. Source and checks in 04_Simulation/Tests/import-data.py\n"
for name,points,bounds,sums,speed in [
    ("WLTC",wltc,[0,589,1022,1477,1800],[11140.3,17121.2,25782.2,29714.9],131.3),
    ("CLTC",cltc,[0,674,1367,1800],[8825.7,21259.6,22041.8],114)
]:
    assert len(points)==1801 and min(points)==0 and max(points)==speed
    assert [round(sum(points[a:b+1]),1) for a,b in zip(bounds,bounds[1:])]==sums
    out=project/"04_Simulation"/"Parameters"/f"{name}.csv"
    out.write_text("time_s,speed_kmh\n"+"".join(f"{t},{v:.1f}\n" for t,v in enumerate(points)),encoding="utf-8")
    js+=f"export const {name}="+json.dumps(points,separators=(",",":"))+".map((v,t)=>[t,v])\n"
    print(name,len(points),sum(points)/3600,max(points))
(project/"03_Web"/"Source"/"cycle-data.mjs").write_text(js,encoding="utf-8")
