"""Build the City Portrait shortlist from GeoNames cities15000.zip (CC BY 4.0).
Run python scripts/cities.py /path/to/cities15000.zip from the repository root.
Source https://download.geonames.org/export/dump/cities15000.zip
"""
import io, json, re, sys, zipfile
from pathlib import Path

rows = []
with zipfile.ZipFile(sys.argv[1]) as data:
    for line in io.TextIOWrapper(data.open('cities15000.txt'), encoding='utf8'):
        f = line.rstrip().split('\t')
        name, ascii_name, aliases, lat, lon = f[1:6]
        code, country, population = f[7], f[8], int(f[14])
        regional = f[17].startswith('Europe/') or country in 'TR AM GE AZ KZ UZ KG TM TJ CY RU'.split()
        if code in ('PPLX','PPLH','PPLQ') or (code != 'PPLC' and population < (20000 if regional else 250000)):
            continue
        variants = [a for a in aliases.split(',') if re.fullmatch(r'[А-ЯЁІЇЄҐ][а-яёіїєґА-ЯЁІЇЄҐ -]{1,35}', a)]
        latin = [a for a in aliases.split(',') if re.fullmatch(r'[A-ZÀ-Ž][a-zÀ-ž -]{2,28}', a)]
        names = dict.fromkeys([name, ascii_name] + variants[:6] + (latin[:45] if population >= 200000 or code=='PPLC' else []))
        rows.append((population, ['|'.join(names), country, round(float(lat),4), round(float(lon),4)]))
Path('frontend/cities.json').write_text('[\n'+',\n'.join(json.dumps(r,ensure_ascii=False,separators=(',',':')) for _,r in sorted(rows,reverse=True))+'\n]\n',encoding='utf8')
