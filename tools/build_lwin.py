#!/usr/bin/env python3
"""Erzeugt aus der LWIN-Datenbank von Liv-ex die kleine Suchdatei data/lwin.tsv.gz.

Aufruf (im Projektordner):  python3 tools/build_lwin.py LWINdatabase.xlsx
Download der Rohdatei:      https://www.liv-ex.com/lwin-database-download/  (CC BY 4.0)
Nach dem Neuerzeugen DATA_VERSION in sw.js erhöhen, damit die Geräte die neue Datei laden.

Behalten werden nur aktuelle Weine (Status "Live", Typ Wein oder Likörwein). Nur Standardbibliothek.
Format (UTF-8, gzip): zuerst die Orte als "P<TAB>Land<TAB>Region<TAB>Unterregion", dann je Wein
"LWIN<TAB>Weingut<TAB>Weinname<TAB>Ort-Nummer<TAB>Farbe<TAB>Art<TAB>Klassifikation".
"""
import gzip
import re
import sys
import zipfile
from pathlib import Path
from xml.etree.ElementTree import iterparse

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
COLOURS = {"Red": "r", "White": "w", "Rose": "p"}


def rows(path):
    """Zeilen des ersten Tabellenblatts als Listen (ohne externe Bibliotheken)."""
    book = zipfile.ZipFile(path)
    shared = []
    if "xl/sharedStrings.xml" in book.namelist():
        for _, el in iterparse(book.open("xl/sharedStrings.xml")):
            if el.tag == NS + "si":
                shared.append("".join(t.text or "" for t in el.iter(NS + "t")))
                el.clear()
    sheet = sorted(n for n in book.namelist() if n.startswith("xl/worksheets/sheet"))[0]
    for _, el in iterparse(book.open(sheet)):
        if el.tag != NS + "row":
            continue
        cells = {}
        for c in el.findall(NS + "c"):
            index = 0
            for ch in re.match(r"[A-Z]+", c.get("r")).group(0):
                index = index * 26 + ord(ch) - 64
            value = c.find(NS + "v")
            if c.get("t") == "inlineStr":
                cells[index - 1] = "".join(t.text or "" for t in c.iter(NS + "t"))
            elif value is not None:
                cells[index - 1] = shared[int(value.text)] if c.get("t") == "s" else value.text
        el.clear()
        yield [cells.get(i, "") for i in range(max(cells, default=-1) + 1)]


def clean(value):
    value = re.sub(r"\s+", " ", value or "").strip()
    return "" if value == "NA" else value


def main():
    if len(sys.argv) != 2:
        sys.exit("Aufruf: python3 tools/build_lwin.py <LWINdatabase.xlsx>")
    source = rows(sys.argv[1])
    header = next(source)
    places, wines = {}, []
    for row in source:
        d = {h: (row[i] if i < len(row) else "") for i, h in enumerate(header)}
        if d["STATUS"] != "Live" or d["TYPE"] not in ("Wine", "Fortified Wine"):
            continue
        place = (clean(d["COUNTRY"]), clean(d["REGION"]), clean(d["SUB_REGION"]))
        producer = " ".join(p for p in (clean(d["PRODUCER_TITLE"]), clean(d["PRODUCER_NAME"])) if p)
        wine = clean(d["WINE"])
        if not producer and not wine:
            continue
        kind = "f" if d["TYPE"] == "Fortified Wine" else ("s" if d["SUB_TYPE"] == "Sparkling" else "")
        wines.append("\t".join([
            str(int(float(d["LWIN"]))), producer, wine, str(places.setdefault(place, len(places))),
            COLOURS.get(d["COLOUR"], ""), kind, clean(d["CLASSIFICATION"]),
        ]))
    lines = ["\t".join(("P",) + p) for p in places] + wines
    out = Path(__file__).resolve().parent.parent / "data" / "lwin.tsv.gz"
    out.parent.mkdir(exist_ok=True)
    out.write_bytes(gzip.compress("\n".join(lines).encode("utf-8"), 9, mtime=0))
    print(f"{len(wines)} Weine, {len(places)} Orte, {out.stat().st_size / 1e6:.1f} MB -> {out}")


if __name__ == "__main__":
    main()
