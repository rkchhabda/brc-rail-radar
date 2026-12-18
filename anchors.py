"""Render local-only anchor crops for independent Windows OCR."""
from pathlib import Path
import sys
import pymupdf as pdf
from paths import DATA
for part,pages in [(1,[1,7,14,33,34,53,84,158]),(2,[1])]:
    with pdf.open(next(Path(sys.argv[1]).glob(f"*Part{part}.pdf"))) as doc:
        for n in pages:
            p=doc[n-1]
            r=p.rect
            clip=r if n in (1,7,84) and part==1 else pdf.Rect(r.width*.40,0,r.width*.62,r.height*.10)
            p.get_pixmap(matrix=pdf.Matrix(2,2),clip=clip).save(DATA/f"anchor-{part}-{n}.png")

