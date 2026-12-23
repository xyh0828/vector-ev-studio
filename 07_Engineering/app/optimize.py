"""Discrete, constraint-domination NSGA-II for the EV 01 design space."""
from collections import Counter
from math import inf
from random import Random

SPACE = {
    'modules': (8, 10, 12), 'energy12': (80, 90, 100, 110),
    'front': (115, 135, 150, 165, 180), 'rear': (170, 195, 220, 240, 260),
    'ratio': (7.8, 9, 10.5), 'flow': (4, 8, 12, 20, 28), 'split': (20, 30, 40, 50, 60)
}
OPTIONS = tuple(SPACE.values())


def design(genes):
    p = dict(zip(SPACE, genes, strict=True))
    p['capacity'] = round(p.pop('energy12') * p['modules'] / 12, 3)
    p['pump'] = True
    return p


def geometry(p):
    small = {7.8: 20, 9: 18, 10.5: 16}[p['ratio']]
    teeth = [small, 72 - small, 18, 54]
    if teeth[1] * teeth[3] / (teeth[0] * teeth[2]) != p['ratio']:
        raise ValueError('一级与二级齿数不匹配')
    gap = round(1000 * (.765 + p['clearance'] - .14 - 2*p['radius']), 3)
    if gap <= 0:
        raise ValueError('轮胎超过轮罩内缘')
    if p['wheelbase']-2*p['radius'] <= 2.078:
        raise ValueError('两轴间无法布置电池')
    if p['modules'] not in (8, 10, 12) or p['layout'] not in ('single', 'dual'):
        raise ValueError('模组或电芯排列超出已建模的托盘布局')
    return dict(teeth=teeth, archGapMm=gap, cells=p['modules']*18, rows=p['modules']//2,
                trayGapMm=round((p['wheelbase']-2*p['radius']-2.078)*1000, 3),
                layout=p['layout'], centerDistanceMm=(small+teeth[1])*2)


def objectives(r):
    return r['kWh100'], r['accel'], -r['rangeKm']


def constraints(r, limits):
    reasons = {}
    if not r['feasible']:
        reasons['车速跟踪'] = 1 + r['maxError']/100
    if r['rangeKm'] is None:
        reasons['无可用续航'] = 1
    for field, label, opt in [('accel', '加速时间', 'accel'), ('mass', '整备质量', 'mass'),
                              ('peakModule', '模组温度', 'temperature')]:
        if r[field] is None:
            reasons[label] = 1
        elif r[field] > limits[opt]:
            reasons[label] = (r[field] - limits[opt])/limits[opt]
    return dict(violation=sum(reasons.values()), rejected=list(reasons), admissible=not reasons)


def dominates(x, y):
    if x['violation'] or y['violation']:
        return x['violation'] < y['violation']
    a, b = objectives(x), objectives(y)
    return a != b and all(u <= v for u, v in zip(a, b))


def fronts(pool):
    # Deb's nondominated sorting. A candidate can share its objectives with another one.
    following = [[] for _ in pool]
    above = [0] * len(pool)
    for i, x in enumerate(pool):
        for j in range(i):
            if dominates(x, pool[j]):
                following[i].append(j)
                above[j] += 1
            elif dominates(pool[j], x):
                following[j].append(i)
                above[i] += 1
    layer = [i for i, n in enumerate(above) if n == 0]
    while layer:
        yield [pool[i] for i in layer]
        next_layer = []
        for i in layer:
            for j in following[i]:
                above[j] -= 1
                if above[j] == 0:
                    next_layer.append(j)
        layer = next_layer


def crowding(layer):
    dist = {x['id']: 0 for x in layer}
    if len(layer) < 3:
        return dict.fromkeys(dist, inf)
    if layer[0]['violation']:
        return dist
    for key in ('kWh100', 'accel', 'rangeKm'):
        order = sorted(layer, key=lambda r: r[key])
        span = order[-1][key] - order[0][key]
        if span == 0:
            continue
        dist[order[0]['id']] = dist[order[-1]['id']] = inf
        for i in range(1, len(order)-1):
            dist[order[i]['id']] += (order[i+1][key] - order[i-1][key]) / span
    return dist


def select(pool, n):
    selected, priority = [], {}
    for rank, layer in enumerate(fronts(pool)):
        spread = crowding(layer)
        for r in sorted(layer, key=lambda r: -spread[r['id']]):
            priority[r['id']] = rank, -spread[r['id']]
            selected.append(r)
            if len(selected) == n:
                return selected, priority
    raise ValueError('种群数量不足')


def offspring(rng, pop, priority):
    def tournament():
        a, b = rng.sample(pop, 2)
        return (a if priority[a['id']] <= priority[b['id']] else b)['genes']
    a, b = tournament(), tournament()
    child = []
    for x, y, options in zip(a, b, OPTIONS):
        z = rng.choice((x, y))
        if rng.random() < 1/len(OPTIONS):
            z = rng.choice([item for item in options if item != z])
        child.append(z)
    return tuple(child)


async def search(req, evaluate, progress):
    cfg = req['search']
    size, count, seeds = cfg['size'], cfg['generations'], cfg['seeds']
    total = size * count * len(seeds)
    pool, history, indexed = [], [], {}
    base = (12, 100, 150, 220, 9, 12, 40)
    done = 0
    for seed in seeds:
        rng = Random(seed)
        seen, pop = set(), []
        for gen in range(1, count + 1):
            children = []
            while len(children) < size:
                if not seen:
                    genes = base
                elif gen == 1:
                    genes = tuple(rng.choice(x) for x in OPTIONS)
                else:
                    genes = offspring(rng, pop, priority)
                if genes in seen:
                    continue
                seen.add(genes)
                if genes not in indexed:
                    d = design(genes)
                    geo = geometry(req['p'] | d)
                    metrics = await evaluate(d)
                    row = dict(id='D%03d' % (len(pool)+1), genes=genes, design=d, geometry=geo,
                               **metrics, **constraints(metrics, cfg), origins=[])
                    indexed[genes] = row
                    pool.append(row)
                row = indexed[genes]
                row['origins'].append([seed, gen])
                children.append(row)
                done += 1
                progress(f'种子 {seed} · 第 {gen}/{count} 代', done, total)
            pop, priority = select(pop + children, size)
            valid = [indexed[k] for k in seen if indexed[k]['admissible']]
            history.append(dict(seed=seed, generation=gen, count=len(seen), valid=len(valid),
                                front=sum(priority[x['id']][0] == 0 and x['admissible'] for x in pop),
                                energy=min((x['kWh100'] for x in valid), default=None),
                                accel=min((x['accel'] for x in valid), default=None),
                                range=max((x['rangeKm'] for x in valid), default=None)))
    # Incrementally drop dominated points in the union. The final front need not fit the population.
    archive = []
    for row in pool:
        if row['admissible'] and not any(dominates(x, row) for x in archive):
            archive = [x for x in archive if not dominates(row, x)] + [row]
    ids = {r['id'] for r in archive}
    excluded = Counter()
    for row in pool:
        row['pareto'] = row['id'] in ids
        del row['genes']
        excluded.update(row['rejected'])
    return dict(rows=pool, trace=history, space=SPACE, excluded=dict(excluded),
                objectives=['min kWh100', 'min accel', 'max rangeKm'], front=len(ids), evaluations=done)
