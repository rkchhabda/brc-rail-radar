#!/bin/bash
# usage: ocr.sh part page
part=$1; pg=$2; F="/mnt/user-data/uploads/BRC-Rail-Radar/Vadodra WTT 2026  searchable file_Part$part.pdf"
out=ocr/p${part}_$(printf %03d $pg)
[ -s $out.tsv ] && exit 0
pdftoppm -f $pg -l $pg -r 300 -gray -png "$F" /tmp/ocr_${part}_$pg && tesseract /tmp/ocr_${part}_$pg-*.png $out --psm 11 -c preserve_interword_spaces=1 tsv >/dev/null 2>&1
rm -f /tmp/ocr_${part}_$pg-*.png
