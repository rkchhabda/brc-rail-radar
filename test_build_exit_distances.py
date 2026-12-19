"""python -m unittest test_build_exit_distances  (local: needs the pinned TrainRadar checkout)

Chainage fallback for board pairs that TrainRadar cannot measure. Fictional km only.
"""
import json
import tempfile
import unittest
from pathlib import Path

import build_exit_distances as b


def write(text):
    f = tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False, encoding="utf-8", newline="")
    f.write(text)
    f.close()
    return Path(f.name)


class Chainage(unittest.TestCase):
    def test_absent_file_means_no_fallback(self):
        self.assertIsNone(b.read_chainage(Path(tempfile.gettempdir()) / "no-such-station_km.csv"))

    def test_km_is_the_difference_on_a_common_line(self):
        rows = b.read_chainage(write("code,line,km\nBJW,BRC-GER,400.50\nCYI,BRC-GER,396.25\nCYI,BRC-RTM,5.0\n"))
        self.assertEqual(b.chainage_km(rows, "BJW", "CYI"), (4.25, "BRC-GER"))
        self.assertEqual(b.chainage_km(rows, "CYI", "BJW"), (4.25, "BRC-GER"))

    def test_no_common_line_or_disagreeing_lines_give_no_km(self):
        rows = b.read_chainage(write("code,line,km\nVS,A,1\nPRTN,B,3\nDB,A,10\nDB,B,20\nCDD,A,12\nCDD,B,25\n"))
        self.assertEqual(b.chainage_km(rows, "VS", "PRTN"), (None, "no common line"))
        km, reason = b.chainage_km(rows, "DB", "CDD")
        self.assertIsNone(km)
        self.assertTrue(reason.startswith("lines disagree"))

    def test_bad_files_are_rejected(self):
        for text in ("code,km\nBJW,1\n", "code,line,km\nBJW,A,x\n", "code,line,km\nBJW,A,1\nBJW,A,2\n", "code,line,km\n,A,1\n"):
            with self.assertRaises(SystemExit):
                b.read_chainage(write(text))

    def test_header_case_and_extra_columns_are_accepted(self):
        rows = b.read_chainage(write("﻿Code,Line,KM,source\nbjw,BRC-GER,400.5,x\n"))
        self.assertEqual(rows, {"BJW": {"BRC-GER": 400.5}})


class BoardDistances(unittest.TestCase):
    def test_chainage_fills_unmeasured_pairs_and_is_marked(self):
        csv_path = write("code,line,km\nBJW,BRC-GER,400.50\nCYI,BRC-GER,396.25\nVS,BRC-PRTN,2.0\nPRTN,BRC-PRTN,6.5\n")
        with tempfile.TemporaryDirectory() as tmp:
            old = b.CHAINAGE, b.OUT, b.BOARD_OUT
            b.CHAINAGE, b.OUT, b.BOARD_OUT = csv_path, Path(tmp) / "exit.json", Path(tmp) / "board.json"
            try:
                b.main()
            finally:
                b.CHAINAGE, b.OUT, b.BOARD_OUT = old
            data = json.loads((Path(tmp) / "board.json").read_text(encoding="utf-8"))
        self.assertEqual(data["km"]["BJW-CYI"], 4.25)
        self.assertEqual(data["km"]["PRTN-VS"], 4.5)
        self.assertIn(["BJW", "CYI", "BRC-GER"], data["meta"]["chainage"])
        self.assertIn(["VS", "PRTN", "BRC-PRTN"], data["meta"]["chainage"])
        self.assertNotIn(["BJW", "CYI"], data["meta"]["unmeasured"])
        self.assertEqual(data["meta"]["chainage_source"], "data/station_km.csv")
        self.assertEqual(data["km"]["BJW-BRC"], 7.28)  # TrainRadar km is kept where it exists


if __name__ == "__main__":
    unittest.main()
