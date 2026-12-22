"""pages.json (extract.py) -> data/allowances.json: EA and TR minutes per train and radar station.

Rules (from the WTT and the user):
- A figure printed in a train's column above a station is time made up on the run into that station.
- Each page's EA and TR summary rows are the check. Extra figures (OCR strays) are dropped only when one
  smallest set of drops makes the page add up; figures OCR missed are put at the page's last station
  (EA is "provided preferably at end of section") and marked.
- EA vs TR: the figures making up the EA total are taken from the end of the section first; ties go to EA.
- A WTT point that is not a radar station (yard, D-class halt) counts at the train's next radar station."""
import json, collections, itertools, sys

SNAP = json.load(open('/home/claude/brc-rail-radar/docs/snapshot.json'))
STATIONS = SNAP['stations']
pages = json.load(open('pages.json'))

# 1. Station identity by kilometre: majority of confidently named rows.
votes = collections.defaultdict(collections.Counter)
for pg in pages:
    for c in pg['columns'][:1]:
        for r in c['rows']:
            if r['code'] and r['km'] is not None: votes[r['km']][r['code']] += 1
# Main line only (km from CCG): branch lines restart at 0 at BRC and at ANND, so their km figures collide.
KM = {km: v.most_common(1)[0][0] for km, v in votes.items() if km >= 200 and (v.most_common(1)[0][1] >= 2 or len(v) == 1)}
CODE_KM = {}
for km, c in KM.items(): CODE_KM.setdefault(c, []).append(km)
CODE_KM = {c: sorted(v)[len(v) // 2] for c, v in CODE_KM.items()}
def code_of(row):
    return KM.get(row['km']) or row['code']

# 2. Station sequence of each radar train (leg endpoints in time order).
seq = collections.defaultdict(list)
for leg in sorted(SNAP['legs'], key=lambda l: (l[0], l[3])):
    s = seq[leg[0]]
    for c in (leg[1], leg[2]):
        if c not in s: s.append(c)

# Station order of each WTT section (DN direction), for figures read by eye (manual.json).
LINES = [l.split() for l in (
    'ST URN KSE GTX SYN KIM KSB HAT PAO AKV BH', 'BH CVJ NIU VRE PLJ LKD MYG KSPR ITA VRM MPR VS BRC',
    'BRC BRCY BJW KRCA RNO NDR VDA ADD VXD ANND KBRV UTD ND', 'ND GTE MHD NEP KANJ BJD GER',
    'BRC BRCY CYI PIO SMLA CPN BKRL DRL KRSA GDA', 'ANND SNA BAJ OD UMH DK TAS AGCI SVL TBA TUWA VKG GDA',
    'BRC VS PRTN KEP KDHL BIL TWV DB VRJ CDD MORY TKWA GDWR EKNR',
    'DB VAN AMLP SAK CCP JJW BDE JBU SSKL PAVI TJH PQT CTD PLRD MTSI ABRV ARPR KADA JOBT',
    'ANND VLYN KRYR AGAS BHAL PTD PNDR NTN TRP YVP SAY KLWD CBY')]
ALIAS = {'TWA': 'TUWA'}
MANUAL = json.load(open('manual.json'))

def manual_target(n, point, rows):
    """Next radar station on train n's route from WTT point `point`, along the section of this page."""
    point = ALIAS.get(point, point)
    page_codes = [ALIAS.get(c, c) for c in (code_of(r) for r in rows) if c]
    for line in LINES:
        if point not in line: continue
        idx = [line.index(c) for c in page_codes if c in line]
        if len(idx) >= 2: d = 1 if idx[-1] >= idx[0] else -1
        else:   # direction from the train's own route: on this line, else by main-line km
            on = [line.index(c) for c in seq[n] if c in line]
            km = [CODE_KM[c] for c in seq[n] if c in CODE_KM]
            d = (1 if on[-1] > on[0] else -1) if len(on) >= 2 else (1 if len(km) < 2 or km[-1] > km[0] else -1)
        i = line.index(point)
        while 0 <= i < len(line):
            if line[i] in seq[n]: return line[i]
            i += d
        if point in CODE_KM:   # beyond this section: nearest timing point ahead by km
            kp = CODE_KM[point]
            ahead = sorted(((CODE_KM[c] - kp) * d, c) for c in seq[n] if c in CODE_KM and (CODE_KM[c] - kp) * d >= 0)
            if ahead: return ahead[0][1]
    return None

def resolve(c):
    """Placed figures for one column -> (figures, status)."""
    ea, tr = c['ea'], c['tr']
    figs = [dict(row=s['row'], minutes=s['minutes']) for s in c['stations']]
    if ea is None or tr is None: return None, 'no totals'
    total, got = ea + tr, sum(f['minutes'] for f in figs)
    if got == total: return figs, 'ok'
    if got > total:
        for k in range(1, len(figs) + 1):
            sols = [d for d in itertools.combinations(range(len(figs)), k) if got - sum(figs[i]['minutes'] for i in d) == total]
            if len(sols) == 1: return [f for i, f in enumerate(figs) if i not in sols[0]], 'dropped %d stray' % k
            if sols:
                # several ways: drop the biggest outliers if that is one of them
                big = tuple(sorted(sorted(range(len(figs)), key=lambda i: -figs[i]['minutes'])[:k]))
                if big in sols: return [f for i, f in enumerate(figs) if i not in big], 'dropped %d stray (largest)' % k
                return None, 'ambiguous strays'
        return None, 'unresolved'
    last = len(c['rows']) - 1
    return figs + [dict(row=last, minutes=total - got, unread=True)], 'missing %d min put at section end' % (total - got)

def split(figs, ea):
    """Mark figures as EA (from the end of the section first) or TR."""
    order = sorted(range(len(figs)), key=lambda i: (-figs[i]['row'], -figs[i]['minutes']))
    for k in range(0, len(figs) + 1):
        for comb in itertools.combinations(order, k):
            if sum(figs[i]['minutes'] for i in comb) == ea:
                return [('EA' if i in comb else 'TR') for i in range(len(figs))]
    return None

# WTT footnotes: "The train no. 16506 will run with the revised number 20686 w.e.f. 21-02-2026" etc.
RENUMBER = {'16505': '20685', '16506': '20686', '16507': '20693', '16508': '20694'}
out, report = collections.defaultdict(list), collections.Counter()
detail = []
for pg in pages:
    for c in pg['columns']:
        man = MANUAL.get(pg['tag'] + '|' + c['train'])
        if man:
            c = dict(c, ea=man['ea'], tr=man['tr'])
            figs = [dict(point=f[0], minutes=f[1], unread=len(f) > 2, row=k) for k, f in enumerate(man['figs'])]   # listed in route order
            status = 'read by eye' + (' (WTT figures and totals differ)' if man.get('conflict') else '')
        else:
            figs, status = resolve(c)
        report[status.split(' ')[0] if status != 'ok' else 'ok'] += 1
        n = RENUMBER.get(c['train'], c['train']) if c['train'] not in seq else c['train']
        detail.append(dict(page=pg['tag'], train=n, ea=c['ea'], tr=c['tr'], status=status))
        if figs is None or n not in seq: continue
        kinds = split(figs, c['ea'])
        if kinds is None and man:   # figures and totals differ on the page: EA from the section end first
            left, kinds = c['ea'], []
            for f in sorted(figs, key=lambda f: 0):
                kinds.append('TR')
            for i in sorted(range(len(figs)), key=lambda i: -i):
                if figs[i]['minutes'] <= left: kinds[i] = 'EA'; left -= figs[i]['minutes']
        if kinds is None:
            report['ea split failed'] += 1; continue
        rows = c['rows']
        for f, kind in zip(figs, kinds):
            # next radar station on this train's route, from this WTT point on
            if 'point' in f:
                target = manual_target(n, f['point'], rows)
                if target is None:
                    report['no radar station after point'] += 1; continue
                out[n].append(dict(at=target, kind=kind, minutes=f['minutes'], point=f['point'], page=pg['tag'],
                                   note='printed total not shown at a station; placed at section end' if f.get('unread') else None))
                continue
            target = next((code_of(rows[r]) for r in range(f['row'], len(rows)) if code_of(rows[r]) in seq[n]), None)
            if target is None:   # the train's next timing point is beyond this page: nearest ahead by km
                kp, kl, kf = rows[f['row']]['km'], rows[-1]['km'], rows[0]['km']
                if None not in (kp, kl, kf) and kl != kf:
                    d = 1 if kl > kf else -1
                    ahead = sorted(((CODE_KM[c] - kp) * d, c) for c in seq[n] if c in CODE_KM and (CODE_KM[c] - kp) * d >= 0)
                    target = ahead[0][1] if ahead else None
            if target is None:
                report['no radar station after point'] += 1; continue
            point = code_of(rows[f['row']]) or rows[f['row']]['name'][:24]
            out[n].append(dict(at=target, kind=kind, minutes=f['minutes'], point=point, page=pg['tag'],
                               note='not printed legibly; placed at section end' if f.get('unread') else None))

# 3. One list per train, in route order; a page read twice (left page and facing page) counts once.
trains = {}
for n, items in out.items():
    seen, rows = set(), []
    for it in items:
        key = (it['at'], it['kind'], it['minutes'], it['point'])
        if key in seen: continue
        seen.add(key); rows.append(it)
    pos = {c: i for i, c in enumerate(seq[n])}
    rows.sort(key=lambda it: pos.get(it['at'], 999))
    merged = collections.OrderedDict()
    for it in rows:
        m = merged.setdefault(it['at'], {'EA': 0, 'TR': 0, 'flag': False})
        m[it['kind']] += it['minutes']; m['flag'] |= bool(it['note'])
    trains[n] = [[at, m['EA'], m['TR']] + ([1] if m['flag'] else []) for at, m in merged.items() if m['EA'] or m['TR']]

json.dump(detail, open('columns_status.json', 'w'), indent=0)
print('columns:', sum(report.values()) - report['ea split failed'] - report['no radar station after point'], dict(report))
print('radar trains with allowances:', len(trains), 'of', len(seq))
json.dump(trains, open('allowances_trains.json', 'w'))
for n in ('20931', '69190', '12931', '22929', '20909', '69111', '19217'):
    print(n, trains.get(n))

# 4. The radar's data file.
import datetime
cols = sum(report.values()) - report['ea split failed'] - report['no radar station after point']
json.dump({'meta': {'format': 'brc-rail-radar-allowances/1',
                    'source': 'Vadodara Division Working Time Table 2026 (No. 98): Engineering Allowance and Traffic Recovery time per train',
                    'rows': '[station, EA minutes, TR minutes, flag]: time made up on the run into that radar station; '
                            'flag 1 = part of it was not printed legibly and is placed at the end of its section',
                    'method': 'OCR of the scanned WTT; each page checked against its EA/TR totals; doubtful pages left out',
                    'pages_checked': len(pages), 'train_columns': cols,
                    'columns_used': report['ok'] + report['dropped'] + report['missing'],
                    'built_at': datetime.date.today().isoformat()},
           'trains': dict(sorted(trains.items()))},
          open('/home/claude/brc-rail-radar/allowances.json', 'w'), separators=(',', ':'))
print('written', len(trains), 'trains')
