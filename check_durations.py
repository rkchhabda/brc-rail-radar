"""Reproduce the two public duration sets at the end of sim.js.

Run locally with two searchable PDFs in part order. Only rows already
present in the public snapshot can be emitted. No source text is logged.
"""
import argparse
import json
from collections import defaultdict
from pathlib import Path

from wtt_extract import Matcher, extract_pages


def public_matches(tables, legs):
    evidence = defaultdict(set)
    for table in tables:
        for part in table["parts"]:
            for col in part["cols"]:
                number = col["number"]
                earlier = []
                for i, visit in col["visits"]:
                    label = table["labels"][i]
                    if label["method"] not in ("code", "name"):
                        continue
                    code = label["code"]
                    arrival = visit.get("a", [None])[0]
                    departure = visit.get("d", [None])[0]
                    if arrival is not None:
                        for origin, start in earlier:
                            evidence[number, origin, code].add((arrival - start) % 86400)
                        if departure is not None and arrival != departure:
                            evidence[number, code].add((departure - arrival) % 86400)
                    if departure is not None:
                        earlier.append((code, departure))
    runs, stops = set(), set()
    for number, a, b, start, end, dwell, *_ in legs:
        if evidence[number, a, b] == {end - start}:
            runs.add(f"{number}/{a}/{b}/{end-start}")
        if dwell > 0 and evidence[number, b] == {dwell}:
            stops.add(f"{number}/{b}/{dwell}")
    return runs, stops


def main():
    import pymupdf
    parser = argparse.ArgumentParser()
    parser.add_argument("parts", type=Path, nargs=2)
    args = parser.parse_args()
    snapshot = json.loads(Path("docs/snapshot.json").read_text(encoding="utf-8"))
    pages = []
    for part, path in enumerate(args.parts, 1):
        with pymupdf.open(path) as pdf:
            for i, page in enumerate(pdf, 1):
                pages.append(dict(id=f"{part}:{i}", part=part, pdf_page=i,
                                  words=[list(w[:5]) for w in page.get_text("words")]))
    result = extract_pages(pages, Matcher(snapshot["stations"]))
    sets = public_matches(result["tables"], snapshot["legs"])
    for name, keys in zip(("checkedRuns", "checkedStops"), sets):
        print(f"const {name} = new Set(" + json.dumps(sorted(keys), indent=2) + ")")


if __name__ == "__main__":
    main()
