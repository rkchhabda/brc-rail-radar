"""Scheduled GER (Geratpur) time of every train in the WTT 2026: Nadiad-Geratpur DN pages (GER is the last row)
and Geratpur-Nadiad UP pages (GER is the first row of the Vadodara Division part)."""
import json, re, collections
exec(open('build.py').read().split('def resolve')[0])
sc = json.load(open('sections_check.json'))
page_sec = {t: s for s, v in sc['sections'].items() for t in v['pages']}
RENUMBER = {'16505': '20685', '16506': '20686', '16507': '20693', '16508': '20694'}
FIX = json.load(open('ger_fixes.json')) if __import__('os').path.exists('ger_fixes.json') else {}
def norm(t):
    m = re.match(r'^(\d{1,2})[:.](\d{2})(?::(\d{2}))?$', t.strip('.,'))
    if not m: return None
    h, mi, se = int(m[1]), int(m[2]), int(m[3] or 0)
    return f'{h:02d}:{mi:02d}:{se:02d}' if h < 24 and mi < 60 and se < 60 else None
def secs(t): h, m, s = map(int, t.split(':')); return h * 3600 + m * 60 + s
def printed(tag):
    part, pg = map(int, tag[1:].split('-')); return pg - 4 if part == 1 else pg + 154
out = []
for pg in pages:
    sec = page_sec.get(pg['tag'])
    if sec not in ('ND-GER', 'GER-ND'): continue
    d = 'DN' if sec == 'ND-GER' else 'UP'
    for c in pg['columns']:
        rows, times = c['rows'], c.get('times') or []
        codes = [code_of(r) for r in rows]
        gi = codes.index('GER') if 'GER' in codes else (len(rows) - 1 if d == 'DN' else 0)
        ni = codes.index('ND') if 'ND' in codes else (0 if d == 'DN' else len(rows) - 1)
        raw = [t for _, t in times[gi]] if gi < len(times) else []
        tt = [x for x in (norm(t) for t in raw) if x]
        nd = [x for x in (norm(t) for _, t in (times[ni] if ni < len(times) else [])) if x]
        n = RENUMBER.get(c['train'], c['train'])
        key = f"{pg['tag']}|{c['train']}"
        row = dict(train=n, printed_as=c['train'] if n != c['train'] else '', direction=d, page=printed(pg['tag']),
                   arr=tt[0] if tt else None, dep=tt[1] if len(tt) > 1 else None, passing='P' in raw, nd=(nd[-1] if d == 'DN' else nd[0]) if nd else None,
                   check='')
        if key in FIX: row.update(FIX[key]); row['check'] = 'read from page image'
        out.append(row)
for r in out:
    if r['check']: continue
    if not r['arr']: r['check'] = 'NO TIME READ'; continue
    if not r['nd']: r['check'] = 'ND time not read'; continue
    g = secs(r['arr'] if r['direction'] == 'DN' else (r['dep'] or r['arr']))
    run = ((g - secs(r['nd'])) if r['direction'] == 'DN' else (secs(r['nd']) - g)) % 86400
    r['check'] = f'ND-GER {run // 60} min' if 8 * 60 <= run <= 95 * 60 else f'CHECK: ND-GER {run // 60} min'
json.dump(out, open('ger_times.json', 'w'), indent=0)
print(len(out), collections.Counter(r['check'].split(' ')[0] for r in out))
print([ (r['train'], r['direction'], r['page'], r['arr'], r['dep'], r['nd'], r['check']) for r in out if r['check'].startswith(('NO', 'CHECK', 'ND time'))])
