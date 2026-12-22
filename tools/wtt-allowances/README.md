# WTT allowances → allowances.json

Rebuilds `allowances.json` (Engineering Allowance and Traffic Recovery minutes per train and station) from the
scanned Vadodara Division Working Time Table. The PDFs stay on the PC; never commit them.

1. Copy the two WTT PDFs where `ocr.sh` and `extract.py` look for them (paths at the top of each file).
2. `pdftotext -bbox <part1.pdf> b1.html` and the same for part 2 (the PDF's own text layer: a/d markers, lone digits).
3. OCR every page at 300 dpi: `ocr.sh <part> <page>` for each page (tesseract, `ocr/` folder; about 4 s a page).
4. `python3 extract.py` reads each timetable page: train columns, station rows, figures above stations and the
   EA / TR summary rows, and checks the figures against the totals (`pages.json`).
5. `python3 build.py` resolves stray or unread figures, splits EA from TR (EA from the end of the section first,
   as the WTT says), maps WTT points to the next radar station on each train's route, and writes `allowances.json`.

Pages whose figures cannot be made to match their printed totals are left out, so those trains keep the plain
delay forecast on that section. `HEADERS` in `extract.py` holds header rows read by eye where OCR missed train numbers.
