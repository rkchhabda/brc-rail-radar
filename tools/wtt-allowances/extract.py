"""Engineering Allowance (EA) and Traffic Recovery (TR) per train and station, from the OCR text layer
of the Vadodara Division WTT 2026 (pdftotext -bbox output). Allowance figures are printed in a train's
column above the station where the time is made up; each page ends with EA and TR totals per train."""
import json, re, sys, html, itertools, difflib, collections

SNAP = json.load(open('/home/claude/brc-rail-radar/docs/snapshot.json'))
STATIONS = SNAP['stations']                     # code -> [lon, lat, name, ...]
TRAINS = set(SNAP['trains'])

# Header rows read by eye where OCR missed train numbers (Vadodara WTT 2026 page 195 = part 2 page 41).
# Train numbers misread by OCR, checked against the page image.
TRAIN_FIX = {('P1-17', '12233'): '12283', ('P2-21', '39050'): '59050'}
HEADERS = {'P2-41': ['69124', '19320', '20936', '69134', '69146', '69190', '09150', '69136', '69126', '69148'],
           'P1-109': ['82901', '22970', '20909', '19577', '22951', '12989', '20484', '12490', '69107', '20907']}

PAGE_RE = re.compile(r'<page width="([\d.]+)" height="([\d.]+)">(.*?)</page>', re.S)
WORD_RE = re.compile(r'xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<')
NAME_FIX = {'O': '0', 'o': '0', 'I': '1', 'l': '1', '|': '1', 'S': '5', 'B': '8'}


def words(page_html):
    return [dict(x0=float(a), y0=float(b), x1=float(c), y1=float(d), t=html.unescape(w))
            for a, b, c, d, w in WORD_RE.findall(page_html)]


PT = 72 / 300
def tsv_words(path):
    import csv
    out = []
    for r in csv.DictReader(open(path, encoding='utf-8', errors='replace'), delimiter='\t', quoting=csv.QUOTE_NONE):
        t = (r.get('text') or '').strip()
        if not t: continue
        x, y, w, h = (int(r[k]) * PT for k in ('left', 'top', 'width', 'height'))
        out.append(dict(x0=x, y0=y, x1=x + w, y1=y + h, t=t))
    return out


CONFUSE = str.maketrans({'0': 'O', '1': 'I', '5': 'S', '8': 'B', '|': 'I', '$': 'S'})
def code_of(t, allowed=None):
    """Snapshot station code for an OCR'd code-column word ('cvd' -> CVJ, 'PLI' -> PLJ, 'vs' -> VS)."""
    t = re.sub(r'[^A-Za-z0-9|$]', '', t).upper().translate(CONFUSE)
    if len(t) < 2 or t in ('NS',): return None
    pool = allowed or STATIONS
    if t in pool: return t
    near = [c for c in pool if len(c) == len(t) and sum(a != b for a, b in zip(c, t)) == 1]
    return near[0] if len(near) == 1 else None


def fix_train(n):
    """A train number as printed, or the one timetable train it differs from by one OCR'd digit."""
    if n in TRAINS: return n, False
    near = [t for t in TRAINS if len(t) == 5 and sum(a != b for a, b in zip(t, n)) == 1]
    return (near[0], True) if len(near) == 1 else (None, False)


def num(t):
    """A small integer as printed in an allowance cell (OCR may give O for 0, I or l for 1)."""
    if ':' in t: return None                     # part of a time (OCR split "20:19:00" into "20:" ...)
    t = t.strip('.,;\'"`~-_')
    if not t or len(t) > 2: return None
    t = ''.join(NAME_FIX.get(c, c) for c in t)
    return int(t) if t.isdigit() else None


TRAIN_RE = re.compile(r'(\d{5})[#$@*%&]{0,2}')
def is_train(t): return bool(TRAIN_RE.fullmatch(t.strip('.,')))
def train_no(t): return TRAIN_RE.fullmatch(t.strip('.,')).group(1)


def cy(w): return (w['y0'] + w['y1']) / 2
def cx(w): return (w['x0'] + w['x1']) / 2


def station_of(text):
    """Snapshot station code for the OCR text of a station cell, or None."""
    up = text.upper()
    # case-sensitive: the Hindi "(जं)" after junction names is OCR'd as "(St)", which is not Surat
    for code in re.findall(r'\(([A-Z]{1,5})\)', text):
        if code in STATIONS: return code
    if re.search(r'\bYARD\b', up): return None       # a yard (BRCY, KRCA): not the station itself
    for code in re.findall(r'\b([A-Z]{2,5})\b', text):
        if code in STATIONS and code not in {'SPL', 'III', 'JN', 'D', 'H'}: return code
    name = re.split(r'[\(\[{<]', text)[0]
    name = re.sub(r'[^A-Za-z ]', ' ', name).lower()
    name = ' '.join(w for w in name.split() if w not in ('jn', 'spl', 'sp', 'd', 'h', 'road', 'rd', 'iii', 'ill', 'lll'))
    if len(name) < 3: return None
    best, score = None, 0
    for code, s in STATIONS.items():
        ref = ' '.join(w for w in re.sub(r'[^a-z ]', ' ', s[2].lower()).split() if w not in ('jn', 'road', 'rd'))
        r = difflib.SequenceMatcher(None, name, ref).ratio()
        if r > score: best, score = code, r
    return best if score >= 0.72 else None


def page_tables(ws, tag, codes=None, template=None):
    out = {'tag': tag, 'columns': [], 'problems': []}
    # 1. Train numbers: the header row with the most five-digit numbers in the top third of the page.
    nums = [w for w in ws if is_train(w['t']) and w['y0'] < 220]
    if not nums: return None
    head = max(([v for v in nums if abs(cy(v) - cy(w)) < 5] for w in nums), key=len)
    if tag in HEADERS:   # header row read by eye where OCR could not; place unread columns between read ones
        order = HEADERS[tag]
        known = {order.index(train_no(w['t'])): cx(w) for w in head if train_no(w['t']) in order}
        if len(known) >= 2:
            ks = sorted(known); step = (known[ks[-1]] - known[ks[0]]) / (ks[-1] - ks[0])
            y0, y1 = head[0]['y0'], head[0]['y1']
            for i, n in enumerate(order):
                if i in known: continue
                lo = max((k for k in ks if k < i), default=None); hi = min((k for k in ks if k > i), default=None)
                x = (known[lo] + (known[hi] - known[lo]) * (i - lo) / (hi - lo)) if lo is not None and hi is not None else (known[ks[0]] + step * (i - ks[0]))
                head.append(dict(x0=x - 12, x1=x + 12, y0=y0, y1=y1, t=n))
    if len(head) < 2: return None
    head.sort(key=cx)
    centres = [cx(w) for w in head]
    gaps = [b - a for a, b in zip(centres, centres[1:])]
    half = (min(gaps) if gaps else 60) / 2
    col_of = lambda w: next((i for i, c in enumerate(centres) if abs(cx(w) - c) <= half * 0.95), None)
    # A page may continue into the next division ("AHMEDABAD DIVISION") with its own totals: stop there.
    # Keep the Vadodara Division part: above an "AHMEDABAD DIVISION" heading, or below a "VADODARA DIVISION" one
    # (with the header rows, which are above both parts).
    div = [w for w in ws if w['t'].strip('.,') == 'DIVISION' and cy(w) > head[0]['y1'] + 60]
    if div:
        y = min(cy(w) for w in div)
        ours = any(re.match(r'VAD', v['t'].upper()) and abs(cy(v) - y) < 4 for v in ws)
        if ours:
            hm = min((cy(w) for w in ws if w['t'].lower().startswith('h.m') and cy(w) < y), default=head[0]['y1'] + 40)
            ws = [w for w in ws if cy(w) <= hm + 4 or cy(w) > y + 4]
        else:
            ws = [w for w in ws if cy(w) < y - 2]
    timeish = [w for w in ws if re.search(r'\d:\d|\d\d\.\d\d|^[.\-\u2014_]{2,}$|\.\.', w['t'])]
    in_cols = lambda w: col_of(w) is not None
    # 2. Summary rows: labelled on left-hand pages; on facing pages the three rows of figures below the
    #    last time line are EA, TR and "To page" in that order.
    def label_y(keys):
        hits = [w for w in ws if w['x1'] < centres[0] - half and any(k in w['t'].lower() for k in keys)]
        return cy(hits[0]) if hits else None
    y_ea, y_tr = label_y(['engineer', 'allowance']), label_y(['recovery', 'traffic', 'traffie', 'tram'])
    last_time = max((cy(w) for w in ws if re.search(r'\d:\d', w['t']) and in_cols(w)), default=None)
    if last_time is None:
        out['problems'].append('no times'); return out
    if y_ea is None or y_tr is None:
        lines = collections.defaultdict(list)
        for w in ws:
            if cy(w) > last_time + 3 and in_cols(w) and (num(w['t']) is not None or re.fullmatch(r'\d{1,3}|[-\u2014.]+', w['t'])):
                lines[round(cy(w) / 3)].append(w)
        ys = sorted(k for k, v in lines.items() if len(v) >= max(1, len(head) // 2))
        if len(ys) < 2:
            out['problems'].append('summary rows not found'); return out
        y_ea, y_tr = ys[0] * 3, ys[1] * 3
        out['layout'] = 'facing'
    def row_values(y):
        vals = {}
        for w in ws:
            if abs(cy(w) - y) < 4 and in_cols(w):
                i, v = col_of(w), num(w['t'])
                if v is not None: vals[i] = v
        return vals
    ea_row, tr_row = row_values(y_ea), row_values(y_tr)
    # "To page" row just below TR, and the "From page" row in the header (for following each train).
    below = sorted(set(round(cy(w)) for w in ws if in_cols(w) and y_tr + 5 < cy(w) < y_tr + 22 and re.fullmatch(r'\d{1,3}', w['t'])))
    to_row = row_values(below[0]) if below else {}
    fl = [cy(w) for w in ws if w['x1'] < centres[0] - half and re.match(r'(?i)page', w['t']) and cy(w) < y_ea - 60]
    from_row = row_values(fl[0]) if fl else {}
    # Station rows start below the last header row: "Normal/Max. Load" and the "H.M." line under it.
    hdr = [cy(w) + (10 if '/' in w['t'] else 0) for w in ws if ((w['t'].lower().startswith('h.m') or re.fullmatch(r'\d{1,2}/\d{1,2}', w['t'])) and in_cols(w)) or
           (w['x1'] < centres[0] - half and re.match(r'(?i)(load|normal|speed|page|days|operation)', w['t']))]
    hdr = [y for y in hdr if y < y_ea - 40]
    body_top = (max(hdr) if hdr else head[0]['y1'] + 40) + 3
    # 3. Station blocks. Left-hand pages: 'd' markers left of the first column, names on the left.
    #    Facing pages: station codes in the right-hand column, one at the top of each block.
    markers = [w for w in ws if w['t'] in ('a', 'd', 'a.', 'd.') and centres[0] - half - 40 < w['x0'] < centres[0] - half + 2 and body_top < cy(w) < y_ea]
    dlines = sorted(cy(w) for w in markers if w['t'].startswith('d'))
    alines = sorted(cy(w) for w in markers if w['t'].startswith('a'))
    blocks = []
    if len(dlines) >= 2:
        top = body_top
        for d in dlines:
            a = next((y for y in alines if top < y < d), None)
            name = ' '.join(w['t'] for w in sorted(ws, key=lambda w: (round(cy(w) / 3), w['x0']))
                            if centres[0] - half - 300 < w['x0'] and w['x1'] < centres[0] - half - 8 and top - 2 < cy(w) <= d + 2)
            kms = sorted((w['x0'], float(w['t'])) for w in ws if re.fullmatch(r'\d{1,3}\.\d{1,2}', w['t'])
                         and w['x1'] < centres[0] - half - 60 and top - 2 < cy(w) <= d + 2)
            blocks.append(dict(top=top, end=(a or d) - 3, stop=d + 3, name=name, code=station_of(name),
                               km=kms[0][1] if kms else None))
            top = d + 3
    elif template:
        # Facing page: same rows as the left-hand page it faces, mapped by the header and EA rows.
        t_blocks, t_top, t_ea = template
        k = (y_ea - body_top) / (t_ea - t_top) if t_ea != t_top else 1
        f = lambda y: body_top + (y - t_top) * k
        for b in t_blocks:
            top, stop = f(b['top']), f(b['stop'])
            first_time = min((cy(t) for t in timeish if in_cols(t) and top < cy(t) < stop), default=stop)
            blocks.append(dict(top=top, end=first_time - 2, stop=stop, name=b['name'], code=b['code'], km=b.get('km')))
        out['layout'] = 'facing'
    else:
        right = sorted((y, c) for y, c in (codes or []) if body_top - 10 < y < y_ea)
        tops = [y - 6 for y, _ in right]
        for k, (y, code) in enumerate(right):
            end = tops[k + 1] if k + 1 < len(right) else y_ea - 4
            first_time = min((cy(t) for t in timeish if in_cols(t) and tops[k] < cy(t) < end), default=end)
            blocks.append(dict(top=tops[k], end=first_time - 2, stop=end, name=code, code=code))
        out['layout'] = 'facing'
    if len(blocks) < 2:
        out['problems'].append('no station rows'); return out
    out['template'] = (blocks, body_top, y_ea) if out.get('layout') != 'facing' else None
    # 4. Allowance figures: small integers in a train column, above the block's first time line.
    cells = collections.defaultdict(list)     # column -> [(block index, value)]
    for w in ws:
        v = num(w['t'])
        if v is None or not (0 < v <= 45) or not in_cols(w): continue
        i, y = col_of(w), cy(w)
        b = next((k for k, bl in enumerate(blocks) if bl['top'] - 1 < y < bl['end']), None)
        if b is None: continue
        if any(abs(cy(t) - y) < 3 and col_of(t) == i for t in timeish): continue   # fragment of a time
        if any(t is not w and abs(cy(t) - y) < 3 and (0 <= t['x0'] - w['x1'] < 4 or 0 <= w['x0'] - t['x1'] < 4) and re.search(r'\d', t['t']) for t in ws): continue
        cells[i].append((b, v))
    for i, w in enumerate(head):
        n = train_no(w['t']); fixed = (tag, n) in TRAIN_FIX
        n = TRAIN_FIX.get((tag, n), n)
        ea, tr = ea_row.get(i), tr_row.get(i)
        placed = sorted(cells.get(i, []))
        col = dict(train=n, read=w['t'] if fixed else None, page=tag, x=round(cx(w), 1), half=round(half, 1), ea=ea, tr=tr, to=to_row.get(i), frm=from_row.get(i),
                   stations=[dict(code=blocks[b]['code'], name=blocks[b]['name'][:60], km=blocks[b].get('km'), row=b, minutes=v) for b, v in placed],
                   rows=[dict(code=bl['code'], km=bl.get('km'), name=bl['name'][:60]) for bl in blocks],
                   times=[[ (round(cy(t), 1), t['t']) for t in sorted(ws, key=cy)
                            if col_of(t) == i and bl['top'] - 1 < cy(t) < bl.get('stop', bl['end'] + 30) and re.search(r'\d:\d|^P$|^[0-9]{1,2}[:.][0-9]{2}', t['t'])]
                          for bl in blocks],
                   first=blocks[0]['code'], last=blocks[-1]['code'])
        col['check'] = 'ok' if ea is not None and tr is not None and sum(v for _, v in placed) == ea + tr else 'mismatch'
        out['columns'].append(col)
    return out


def code_column(part, page, x0_pt):
    """Station codes printed in the right-hand column of a facing page: [(y in points, code)]."""
    import subprocess, csv, os
    F = f'/mnt/user-data/uploads/BRC-Rail-Radar/Vadodra WTT 2026  searchable file_Part{part}.pdf'
    cache = f'ocr/col{part}_{page:03d}.tsv'
    if not os.path.exists(cache):
        png = f'/tmp/col_{part}_{page}'
        subprocess.run(['pdftoppm', '-f', str(page), '-l', str(page), '-r', '300', '-gray', '-png', F, png], check=True)
        from PIL import Image
        img = next(f for f in os.listdir('/tmp') if f.startswith(f'col_{part}_{page}-'))
        im = Image.open('/tmp/' + img); x0 = int(x0_pt / PT)
        # Body of the table only: the header and summary rows confuse tesseract's line finding.
        im.crop((x0, int(220 / PT), min(im.width, x0 + int(70 / PT)), int(700 / PT))).save(png + '.png'); os.remove('/tmp/' + img)
        subprocess.run(['tesseract', png + '.png', cache[:-4], '--psm', '6', 'tsv'], capture_output=True)
        os.remove(png + '.png')
    out = []
    for w in tsv_words(cache):
        c = code_of(w['t'])
        if c: out.append((cy(w) + 220, c))
    return out


_dir_cache = {}
def direction(part, page):
    """'UP' or 'DN' from the page title ("UP TRAINS" / "DN TRAINS" / "DOWN TRAINS"), else None."""
    if (part, page) not in _dir_cache:
        words = [w['t'].upper().strip('.,[]') for w in sorted(tsv_words(f'ocr/p{part}_{page:03d}.tsv'), key=lambda w: (round(cy(w) / 4), w['x0'])) if w['y0'] < 220]
        d = None
        for a, b in zip(words, words[1:]):
            if b.startswith('TRAIN') and a in ('UP', 'DN', 'DOWN'): d = 'UP' if a == 'UP' else 'DN'; break
        _dir_cache[(part, page)] = d
    return _dir_cache[(part, page)]


def main():
    import glob, os
    pages = []
    layer = {part: [words(b) for _, _, b in PAGE_RE.findall(open(f'b{part}.html').read())] for part in (1, 2)}
    paths = sorted(glob.glob('ocr/p*_*.tsv'))
    def load(path):
        part, page = map(int, re.findall(r'p(\d)_(\d+)', path)[0])
        ws = tsv_words(path)
        # Lone digits (allowances, summary figures) that tesseract skipped but the PDF layer has.
        for w in layer[part][page - 1]:
            if w['t'] in ('a', 'd', 'a.', 'd.'): ws.append(w); continue
            if is_train(w['t']) and w['y0'] < 220 and not any(abs(cx(t) - cx(w)) < 12 and abs(cy(t) - cy(w)) < 8 and is_train(t['t']) for t in ws):
                ws.append(w); continue
            if num(w['t']) is not None and not any(num(t['t']) is not None and abs(cy(t) - cy(w)) < 4 and abs(cx(t) - cx(w)) < 8 for t in ws):
                ws.append(w)
        return part, page, ws
    first = {}
    for path in paths:
        part, page, ws = load(path)
        first[(part, page)] = (ws, page_tables(ws, f'P{part}-{page}'))
    for (part, page), (ws, t) in sorted(first.items()):
        if t and (t.get('layout') == 'facing' or 'no station rows' in t['problems']):
            # the facing page's rows come from a neighbouring left-hand page of the same direction
            tmpl, best = None, None
            nums = [w for w in ws if is_train(w['t']) and w['y0'] < 220]
            own = [c for _, c in sorted(code_column(part, page, max(w['x1'] for w in nums) + 10))] if nums else []
            for nb in (page + 1, page - 1):
                cand = first.get((part, nb), (None, None))[1]
                if not (cand and cand.get('template')): continue
                order = [b['code'] for b in cand['template'][0]]
                pos = [order.index(c) for c in own if c in order]
                agree = sum(b > a for a, b in zip(pos, pos[1:])) - sum(b < a for a, b in zip(pos, pos[1:]))
                d_ok = (direction(part, nb) == direction(part, page)) if direction(part, nb) and direction(part, page) else None
                score = (d_ok is not False, agree, d_ok is True, nb == page + 1)
                if best is None or score > best: best, tmpl = score, cand['template']
            if tmpl: t = page_tables(ws, f'P{part}-{page}', template=tmpl)
            else:
                nums = [w for w in ws if is_train(w['t']) and w['y0'] < 220]
                t = page_tables(ws, f'P{part}-{page}', codes=code_column(part, page, max(w['x1'] for w in nums) + 10))
                t['problems'].append('rows from code column')
        if t:
            pages.append({k: v for k, v in t.items() if k != 'template'})   # keep the template for the next facing page
    json.dump(pages, open('pages.json', 'w'), indent=1)
    cols = [c for p in pages for c in p['columns']]
    print('timetable pages', len(pages), '| train columns', len(cols),
          '| totals match', sum(c['check'] == 'ok' for c in cols),
          '| pages with problems', sum(bool(p['problems']) for p in pages))


if __name__ == '__main__':
    main()
