"""Local source inventory and limited geometry-based timetable sampling."""
import argparse
import base64
import hashlib
import html
import json
import re
from pathlib import Path
import pymupdf as pdf
from paths import DATA

TAGS = {"profile":"profile", "DN":"(?:down|dn)", "UP":"up", "appendices":"appendi(?:x|ces)",
        "load":"load", "facilities":"facilit(?:y|ies)", "infrastructure":"(?:bridge|crossing|restriction)"}

def picture(page, clip=None):
    png = page.get_pixmap(matrix=pdf.Matrix(1.4,1.4), clip=clip).tobytes("png")
    return '<img style="max-width:100%" src="data:image/png;base64,' + base64.b64encode(png).decode() + '">'

def lines(pixels, across):
    from PIL import Image
    im = Image.frombytes("L",(pixels.width,pixels.height),pixels.samples)
    if not across:
        im = im.transpose(Image.Transpose.TRANSPOSE)
    mask = im.point(lambda p: 255 if p < 150 else 0)
    profile = mask.resize((1,mask.height),Image.Resampling.BOX)
    groups = []
    for i,value in enumerate(profile.get_flattened_data()):
        if value < 75:
            continue
        if groups and i <= groups[-1][-1]+2:
            groups[-1].append(i)
        else:
            groups.append([i])
    return [sum(g)/len(g) for g in groups]

def sample(page, entry):
    pix = page.get_pixmap(matrix=pdf.Matrix(3,3), colorspace=pdf.csGRAY)
    xs, ys = ([v/3 for v in lines(pix,axis)] for axis in (False,True))
    cells = []
    words = page.get_text("words")
    for row,(top,bottom) in enumerate(zip(ys,ys[1:])):
        for col,(left,right) in enumerate(zip(xs,xs[1:])):
            box = pdf.Rect(left,top,right,bottom)
            raw = " ".join(w[4] for w in words if pdf.Point((w[0]+w[2])/2,(w[1]+w[3])/2) in box)
            if raw:
                cells.append(dict(source_hash=entry["sha256"],pdf_page=entry["pdf_page"],printed_page=entry["printed_candidate"],row=row,column=col,bbox=list(box),raw=raw,normalised=" ".join(raw.split()),confidence="unverified",review_status="pending"))
    return cells

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("directory",type=Path)
    parser.add_argument("--dn",help="part:one-based PDF page")
    parser.add_argument("--up",help="part:one-based PDF page")
    args=parser.parse_args()
    DATA.mkdir(parents=True,exist_ok=True)
    manifest, records, review = [], [], ['<meta charset="utf-8"><title>Private source review</title><h1>Private source review</h1><p>Candidate anchors and cells require local verification.</p>']
    for part in (1,2):
        path,=args.directory.glob(f"*Part{part}.pdf")
        with path.open("rb") as f:
            digest=hashlib.file_digest(f,"sha256").hexdigest()
        with pdf.open(path) as doc:
            print(f"Part {part}: {len(doc)} pages",flush=True)
            for index,page in enumerate(doc):
                words=page.get_text("words")
                text=" ".join(w[4] for w in words)
                h,w=page.rect.height,page.rect.width
                edge=[v for v in words if v[1]<h*.08 and abs((v[0]+v[2])/2-w/2)<w*.05 and re.fullmatch(r"\d{1,3}",v[4])]
                candidate=edge[0][4] if edge else None
                tags=[k for k,v in TAGS.items() if re.search(r"\b"+v+r"\b",text,re.I)]
                entry=dict(part=part,sha256=digest,pdf_page=index+1,printed_candidate=candidate,anchor_boxes=[list(v[:5]) for v in edge],tags=tags,words=len(words))
                manifest.append(entry)
                selected=f"{part}:{index+1}" in (args.up,args.dn)
                anchor=index in (0,len(doc)-1) or candidate in ("10","29","30","49","155") or bool(re.search(r"(?:no\.?|WTT)\s*98\b",text,re.I))
                if anchor or selected:
                    review.append(f"<h2>Part {part} · PDF page {index+1} · printed candidate {candidate}</h2>"+picture(page))
                if selected:
                    cells=sample(page,entry)
                    records.extend(cells)
                    review.append("<h3>Sample cells and original crops</h3>")
                    for cell in cells:
                        review.append("<p>"+html.escape(str(cell["bbox"])+" "+cell["raw"])+" "+picture(page,pdf.Rect(cell["bbox"]))+"</p>")
    for name,data in [("manifest",manifest),("cells",records)]:
        (DATA/(name+".json")).write_text(json.dumps(data,ensure_ascii=False),encoding="utf8")
    temp=DATA/"review.tmp"
    temp.write_text("".join(review),encoding="utf8")
    temp.replace(DATA/"review.html")
    print(f"Manifest pages {len(manifest)}, sampled nonempty cells {len(records)}")

if __name__=="__main__":
    main()


