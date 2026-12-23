"""Convert the three IEEE DataPort i3 records to the exact CSV consumed by EV 01."""
import csv
from decimal import Decimal
from hashlib import sha256
from io import BytesIO, StringIO
from pathlib import Path
import sys
from urllib.request import urlopen
from zipfile import ZipFile

source = 'https://www.kaggle.com/api/v1/datasets/download/atechnohazard/battery-and-heating-data-in-real-driving-cycles'
files = [
    ('i3', 'TripB01.csv', 32518, '60b25858d9189d51bc55c6eb27067ae81ded1e03aca8a8bd76acffab5c744bb9'),
    ('i3Holdout', 'TripB02.csv', 16113, '8534bb87d11d8526a47baa613ba26da1a299ccc7a5354ee4efecb12993b3136c'),
    ('i3Drive', 'TripB03.csv', 15794, 'aee7060d7d4fa949a27cb36ba368955889869b3931563dea603385e26a62d23c')
]
output = """// Steinstraeter, Buberger & Trifonov (2020). Battery and Heating Data in Real Driving Cycles.
// https://doi.org/10.21227/6jr9-5235 · https://creativecommons.org/licenses/by/4.0/
// TripB01, TripB02 & TripB03, 7 selected fields, current sign reversed. See prepare_i3.py and README.md.
"""
archive = Path(sys.argv[1]) if len(sys.argv)>1 else BytesIO(urlopen(source, timeout=120).read())
with ZipFile(archive) as z:
    for variable, filename, count, digest in files:
        blob = z.read(filename)
        if sha256(blob).hexdigest() != digest:
            raise ValueError(filename+' differs from the pinned dataset')
        lines = ['time_s,speed_kmh,pack_v,pack_a,soc_pct,pack_c,ambient_c']
        for i, row in enumerate(csv.DictReader(StringIO(blob.decode('latin-1')), delimiter=';')):
            t = row['Time [s]']
            if Decimal(t)*10 != i:
                raise ValueError('Non-uniform time at sample '+str(i))
            # CAN source polarity is negative on discharge. EV 01 uses positive discharge.
            lines.append(','.join([t, row['Velocity [km/h]'], row['Battery Voltage [V]'],
                                   str(-Decimal(row['Battery Current [A]'])), row['SoC [%]'],
                                   row['Battery Temperature [°C]'], row['Ambient Temperature [°C]']]))
        if len(lines) != count+1:
            raise ValueError('Incomplete trip '+filename)
        output += 'export const '+variable+' = `'+'\n'.join(lines)+'`\n'
Path(__file__).with_name('i3.mjs').write_text(output, encoding='utf-8', newline='\n')
