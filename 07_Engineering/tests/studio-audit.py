"""Independently verify browser downloads against the three pinned 10 Hz CAN records."""
import csv
import hashlib
import io
import json
import math
import sys
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parents[2] / '10_Studio' / '验收'
report = root / '本地专题'
source = Path(sys.argv[1])
expected = {
    'TripB01.csv': (32518, '60b25858d9189d51bc55c6eb27067ae81ded1e03aca8a8bd76acffab5c744bb9'),
    'TripB02.csv': (16113, '8534bb87d11d8526a47baa613ba26da1a299ccc7a5354ee4efecb12993b3136c'),
    'TripB03.csv': (15794, 'aee7060d7d4fa949a27cb36ba368955889869b3931563dea603385e26a62d23c')
}


def load(filename):
    count, digest = expected[filename]
    with zipfile.ZipFile(source) as data:
        raw = data.read(filename)
    assert hashlib.sha256(raw).hexdigest() == digest, filename
    rows = []
    for i, r in enumerate(csv.DictReader(io.StringIO(raw.decode('latin-1')), delimiter=';')):
        assert float(r['Time [s]']) == i / 10
        amp = -float(r['Battery Current [A]'])
        volts = float(r['Battery Voltage [V]'])
        rows.append(dict(v=float(r['Velocity [km/h]'])/3.6, amps=amp, U=volts, kW=volts*amp/1000,
                         T=float(r['Battery Temperature [°C]']), env=float(r['Ambient Temperature [°C]']),
                         soc=float(r['SoC [%]'])))
    assert len(rows) == count
    return rows


def close(label, value, ref):
    if not math.isclose(value, ref, rel_tol=1e-10, abs_tol=1e-9):
        raise AssertionError((label, value, ref))


def integrate(values):
    return math.fsum([values[0]/2, values[-1]/2, *values[1:-1]]) / 10


def recovery(rows):
    parts = []
    for a,b in zip(rows,rows[1:]):
        p0, p1 = a['kW'], b['kW']
        if p0*p1 < 0:
            crossing = p0 / (p0-p1)
            fraction = crossing if p0 < 0 else 1-crossing
            parts.append(-min(p0,p1)*fraction/2)
        elif min(p0,p1) < 0:
            parts.append(-(p0+p1)/2)
    return math.fsum(parts)/36000


def voltage(params, rows, part):
    state = 0
    factor = math.exp(-.1/params['tau_s']) if params['tau_s'] else 0
    errors = []
    for r in rows:
        emf = params['offset_v'] + params['slope_v_per_pct']*r['soc']
        errors.append(emf - params['r0_ohm']*r['amps'] - state - r['U'])
        if params['tau_s']:
            state = factor*state + (1-factor)*params['r1_ohm']*r['amps']
    values = dict(rmse_v=math.sqrt(math.fsum(x*x for x in errors)/len(errors)),
                  mae_v=math.fsum(map(abs,errors))/len(errors),bias_v=math.fsum(errors)/len(errors))
    for k,v in values.items():
        close(k, v, params[part][k])
    return values


def check_drive(rows, model):
    with (report/'07_B03误差.csv').open(encoding='utf-8-sig', newline='') as f:
        saved = list(csv.DictReader(f))
    alpha,beta = model['thermal']
    temp = rows[0]['T']
    net, charged, measured, sq, absolute = [], [], [], [], []
    for i,start in enumerate(range(0,len(rows)-1,10),1):
        batch = rows[start:start+11]
        dt = (len(batch)-1)/10
        u,v = batch[0]['v'],batch[-1]['v']
        speed = (u+v)/2
        delta = (v-u)*speed/dt
        b0,b1,b3,up,down = model['coef']
        power = b0 + speed*(b1+speed*speed*b3) + delta*(up if delta>0 else down)
        truth = integrate([p['kW'] for p in batch])/dt
        error = power - truth
        net.append(power*dt/3600)
        charged.append(max(-power,0)*dt/3600)
        measured.append(truth*dt/3600)
        eq = integrate([p['env'] for p in batch])/dt + alpha*power**2/beta
        temp = eq + (temp-eq)*math.exp(-beta*dt)
        soc = rows[0]['soc'] - 100*math.fsum(net)/model['kWh']
        sq.append(dt*error**2)
        absolute.append(dt*abs(error))
        row = saved[i]
        trial = dict(time_s=start/10+dt, speed_kmh=v*3.6, measured_interval_kw=truth,
                     sim_interval_kw=power, error_kw=error, sim_soc_pct=soc, sim_pack_c=temp,
                     measured_kwh=math.fsum(measured), sim_kwh=math.fsum(net))
        for k,value in trial.items():
            close((i,k), value, float(row[k]))
    assert len(saved) == len(net)+1
    duration = (len(rows)-1)/10
    km = integrate([r['v'] for r in rows])/1000
    used = integrate([r['kW'] for r in rows])/3600
    regen = recovery(rows)
    predicted = math.fsum(net)
    return dict(duration_s=duration, km=km, windows=len(net), rmse_kw=math.sqrt(math.fsum(sq)/duration),
                mae_kw=math.fsum(absolute)/duration, measured_kwh=used, sim_kwh=predicted,
                relative_pct=100*(predicted/used-1), measured_kwh100km=100*used/km,
                sim_kwh100km=100*predicted/km, measured_recovered_kwh=regen,
                sim_recovered_kwh=math.fsum(charged), recovery_error_kwh=math.fsum(charged)-regen,
                end_soc_error_pp=soc-rows[-1]['soc'], end_pack_error_c=temp-rows[-1]['T'])

train,volts,drive = [load(k) for k in expected]
cal = json.loads((report/'07_B01标定_B03验证.json').read_text('utf-8-sig'))
models = json.loads((report/'07_B02端电压.json').read_text('utf-8-sig'))
net = integrate([r['kW'] for r in train])/3600
close('train energy',net,cal['model']['trainEnergy'])
close('capacity',100*net/(train[0]['soc']-train[-1]['soc']),cal['model']['kWh'])
assert cal['names'] == ['TripB01','TripB03']
assert models['train'] == 'TripB01.csv' and models['test'] == 'TripB02.csv'
checks = {m['label']:{'train':voltage(m,train,'training'),'test':voltage(m,volts,'holdout')}
          for m in models['models']}
values = check_drive(drive,cal['model'])
assert values.keys() == cal['metrics'].keys()
for k,v in values.items():
    close(k,v,cal['metrics'][k])
result = dict(source=cal['source']['url'], files=expected, training_kwh=net,
              voltage=checks, drive=values, verified_intervals=values['windows'])
(root/'原始行程独立复核.json').write_text(json.dumps(result,indent=2),'utf8')
print('PASS',values)
