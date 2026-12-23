"""Reference checks using a full Cartesian enumeration and a deterministic test landscape."""
import itertools
import sys
import unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'app'))
from optimize import fronts, geometry, select, search, constraints

class Sorting(unittest.IsolatedAsyncioTestCase):
    def test_exhaustive(self):
        rows = [dict(id=i, kWh100=x, accel=y, rangeKm=z, violation=0)
                for i, (x,y,z) in enumerate(itertools.product([1,2,3], repeat=3))]
        rows += [dict(rows[2], id=27), dict(rows[2], id=28, violation=.1)]
        layers = list(fronts(rows))
        self.assertEqual(len(layers), 8)
        # On this complete grid each unit of deterioration adds exactly one rank.
        for rank, layer in enumerate(layers[:-1]):
            self.assertTrue(all(r['kWh100']+r['accel']-r['rangeKm']+1 == rank for r in layer))
        self.assertEqual(layers[-1][0]['id'],28)
        self.assertEqual({x['id'] for x in layers[0]}, {2,27})
        self.assertEqual(len(select(rows, 10)[0]), 10)

    def test_geometry_and_constraints(self):
        p = dict(wheelbase=2.89, clearance=.12, modules=12, radius=.36, layout='dual')
        for ratio in (7.8, 9, 10.5):
            g = geometry(dict(p, ratio=ratio))
            a, b, c, d = g['teeth']
            self.assertEqual(b*d/(a*c), ratio)
            self.assertEqual(g['centerDistanceMm'],144)
            self.assertEqual(g['archGapMm'],25)
            self.assertEqual(g['trayGapMm'],92)
        r = dict(feasible=False, maxError=5, rangeKm=None, accel=None, mass=2300, peakModule=48)
        self.assertEqual(len(constraints(r, dict(mass=2150, temperature=45, accel=5))['rejected']),5)

    async def test_seeds(self):
        async def evaluate(d):
            return dict(kWh100=d['capacity']/4+d['ratio']/d['split'], accel=1100/(d['front']+d['rear']),
                        mass=1600+d['capacity']*5, peakModule=50-d['flow']/2, feasible=True,
                        rangeKm=d['capacity']*5)
        req = dict(search=dict(size=10,generations=6,seeds=[7,47],temperature=45,mass=2100,accel=4),
                   p=dict(wheelbase=2.95,clearance=.14,radius=.35,layout='single'))
        a=await search(req,evaluate,lambda *args:None)
        b=await search(req,evaluate,lambda *args:None)
        self.assertEqual(a,b)
        self.assertEqual(len(a['trace']),12)
        self.assertEqual(a['evaluations'],120)
        self.assertNotEqual([r['energy'] for r in a['trace'][:6]], [r['energy'] for r in a['trace'][6:]])
        self.assertEqual({r['id'] for r in next(fronts(a['rows']))}, {r['id'] for r in a['rows'] if r['pareto']})
        for seed in req['search']['seeds']:
            seq=[r['energy'] for r in a['trace'] if r['seed']==seed and r['valid']]
            self.assertEqual(sorted(seq,reverse=True),seq)

if __name__=='__main__':
    unittest.main(verbosity=2)
