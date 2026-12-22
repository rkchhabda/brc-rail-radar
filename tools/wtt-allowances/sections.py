"""Completeness: every radar train must appear in every WTT section its route runs through."""
import json, collections
exec(open('build.py').read().split('def resolve')[0])          # KM, code_of, seq, SNAP, pages
RENUMBER = {'16505': '20685', '16506': '20686', '16507': '20693', '16508': '20694'}
MAIN = ['ST', 'BH', 'BRC', 'ANND', 'ND', 'GER', 'ADI']          # main line order (DN = towards ADI)
ALIAS = {('VS', 'BH'): ('BRC', 'BH'), ('AKV', 'ST'): ('BH', 'ST'), ('VS', 'BRC'): ('DB', 'BRC')}
secs = collections.defaultdict(lambda: {'pages': [], 'codes': []})
page_sec = {}
for pg in pages:
    if not pg['columns']: continue
    codes = [code_of(r) for r in pg['columns'][0]['rows']]
    key = (next((c for c in codes if c), None), next((c for c in reversed(codes) if c), None))
    if None in key: continue
    key = ALIAS.get(key, key)
    s = secs[key]; s['pages'].append(pg['tag']); page_sec[pg['tag']] = key
    for c in codes:
        if c and c not in s['codes']: s['codes'].append(c)
def route(n):
    """Train's stations, with the main-line stations it passes between two main-line points."""
    out = []
    for c in seq[n]:
        if out and out[-1] in MAIN and c in MAIN:
            i, j = MAIN.index(out[-1]), MAIN.index(c)
            step = 1 if j > i else -1
            out += MAIN[i + step:j:step]
        out.append(c)
    return out
present = collections.defaultdict(dict)
for pg in pages:
    for c in pg['columns']: present[RENUMBER.get(c['train'], c['train'])][pg['tag']] = c
res, missing = {}, []
for n in seq:
    r = route(n); rows = []
    for key, sec in secs.items():
        order = {c: i for i, c in enumerate(sec['codes'])}
        idx = [order[c] for c in r if c in order]
        if len(idx) < 2 or not all(b > a for a, b in zip(idx, idx[1:])): continue
        if key[0] not in r and key[1] not in r and len(idx) < 3: continue
        found = [t for t in sec['pages'] if t in present[n]]
        rows.append(dict(section=f'{key[0]}-{key[1]}', found=found, check=[present[n][t]['check'] for t in found]))
        if not found: missing.append((n, f'{key[0]}-{key[1]}'))
    res[n] = rows
json.dump({'sections': {f'{k[0]}-{k[1]}': v for k, v in secs.items()}, 'trains': res, 'missing': missing}, open('sections_check.json', 'w'), indent=0)
print('sections', sorted(f'{k[0]}-{k[1]}:{len(v["pages"])}' for k, v in secs.items()))
print('train-sections expected', sum(len(v) for v in res.values()), '| not found', len(missing))
print(collections.Counter(s for _, s in missing).most_common(30))
