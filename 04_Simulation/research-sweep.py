"""Reproduce the 96-case EV 01 lab and verify export-level energy accounting."""
import csv, json, math, subprocess, hashlib, sys
from pathlib import Path
from itertools import product

root=Path(__file__).resolve().parents[1]
src=root/'03_Web'/'Source'
baseline=root/'09_Research'
out=root/'10_Studio/验收/96组复算' if '--studio' in sys.argv else baseline
out.mkdir(exist_ok=True,parents=True)
cases=[dict(key=c,ambient=t,soc=x) for c,t,x in product(('WLTC','CLTC'),(-10,25),(80,98))]
script="""
import {readFileSync} from 'node:fs'
import {scan,classify} from './experiments.mjs'
import {defaults} from './sim.mjs'
const runs=JSON.parse(readFileSync(0,'utf8'))
const output=runs.flatMap(({key,ambient,soc})=>classify([...scan({...defaults,ambient,soc},key)]))
console.log(JSON.stringify(output))
"""
job=subprocess.run(['node','--input-type=module','-e',script],input=json.dumps(cases),
    cwd=src,encoding='utf8',stdout=subprocess.PIPE,check=True)
rows=json.loads(job.stdout)
if len(rows)!=96:
    raise ValueError(f'Expected 96 rows, got {len(rows)}')
for r in rows:
    if not r['feasible']:
        raise ValueError('Standard scan cannot follow reference '+str(r))
    energy=r['netKWh100km']*r['km']/100
    budget=math.fsum(r[k] for k in ('driveLossKWh','gearLossKWh','wheelKWh','auxKWh'))
    r['independentResidualKWh']=energy-budget
    if abs(energy-budget)>1e-8:
        raise ValueError('DC battery terminal imbalance '+str(r))
    others=[a for a in rows if all(a[k]==r[k] for k in ('cycle','initialSOC','ambientC'))]
    score=(r['netKWh100km'],r['accelSeconds'])
    front=not any(a['netKWh100km']<=score[0] and a['accelSeconds']<=score[1] and
        (a['netKWh100km'],a['accelSeconds'])!=score for a in others)
    if front!=r['pareto']:
        raise ValueError('Mismatched Pareto status '+str(r))
with (out/'EV01_96组对照.csv').open('w',encoding='utf-8-sig',newline='') as f:
    w=csv.DictWriter(f,fieldnames=rows[0])
    w.writeheader()
    w.writerows(rows)
meta={'cases':cases,'solver_sha256':{n:hashlib.sha256((src/n).read_bytes()).hexdigest()
    for n in ('sim.mjs','motor-map.mjs','mg2-data.mjs','cycles.mjs','cycle-data.mjs','experiments.mjs')},
    'maxAbsBalanceKWh':max(abs(r['independentResidualKWh']) for r in rows)}
if out!=baseline:
    with (baseline/'EV01_96组对照.csv').open(encoding='utf-8-sig',newline='') as f:
        old=list(csv.DictReader(f))
    if len(old)!=len(rows):
        raise ValueError('Original scan size mismatch')
    for a,b in zip(old,rows):
        if any(a[k]!=str(b[k]) for k in ('cycle','strategy','ratio','frontPct','ambientC','initialSOC')):
            raise ValueError('Design mismatch '+str(a))
    meta['baselineDelta']={k:max(abs(float(a[k])-b[k]) for a,b in zip(old,rows)) for k in
        ('netKWh100km','accelSeconds','driveLossKWh','recoveredKWh','km','endSOC')}
    meta['paretoChanged']=sum(a['pareto']!=str(b['pareto']) for a,b in zip(old,rows))
    print('Change vs original',meta['baselineDelta'],'Pareto flags changed',meta['paretoChanged'])
(out/'EV01_复算依据.json').write_text(json.dumps(meta,ensure_ascii=False,indent=2),encoding='utf-8')
print('Verified',len(rows),'cases. Largest absolute terminal residual (kWh)',meta['maxAbsBalanceKWh'])
for r in rows:
    if r['initialSOC']==80 and (r['frontPct']==40 or r['strategy']=='optimal'):
        print(r['cycle'],r['ambientC'],r['ratio'],r['strategy'],round(r['netKWh100km'],5),
            round(r['accelSeconds'],4),round(r['recoveredKWh'],5),r['pareto'])
