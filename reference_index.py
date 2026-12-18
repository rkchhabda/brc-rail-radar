import json,re,collections
PATTERNS={
    "composition_or_load":r"\b(?:composition|coach(?:es)?|rake|load)\b",
    "engineering_allowance":r"\b(?:engineering|engg\.?)\s*(?:time\s*)?allowance",
    "traffic_recovery":r"\b(?:traffic\s*(?:allowance|recovery)|recovery\s*time)",
    "facilities":r"\b(?:facilit\w+|platforms?|watering|sidings?|foot.over.bridge|amenities)\b",
    "infrastructure":r"\b(?:bridges?|crossings?|gradients?|restriction)\b",
    "section":r"\b(?:section|kilometrage|chainage)\b",
    "calendar":r"\b(?:days of|days on|daily|except|weekly)\b",
    "passing":r"\b(?:pass(?:es|ing)?|through)\b",
}
def index(db):
    db.execute("create table if not exists reference(page,category,line,raw_text,boxes,primary key(page,category,line))")
    db.execute("delete from reference")
    for key,raw in db.execute("select id,words_json from page"):
        rows=collections.defaultdict(list)
        for w in json.loads(raw):rows[round(w[1]/4)].append(w)
        for i,row in rows.items():
            row.sort(key=lambda w:w[0]);txt=" ".join(w[4] for w in row)
            for cat,pattern in PATTERNS.items():
                if re.search(pattern,txt,re.I):
                    db.execute("insert into reference values(?,?,?,?,?)",(key,cat,i,txt,json.dumps([w[:4] for w in row])))

