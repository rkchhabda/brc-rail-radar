# Phase 1E.2 — Section averages and running time

18 December 2026 · Public timetable · Informational use only

Select a train and open its timing comparison. Request a live report manually for observed figures. Under **Speed on map (km/h)** choose scheduled or last reported section average. Labels start off. Scheduled labels follow the active leg. Reported labels refer to the last completed matching interval and disappear as numeric readings after 30 minutes. Use the panel to see its endpoints, age and running times. Averages cannot establish present speed, block occupancy or authority to proceed.

## How to interpret the comparison

- TT and reported averages in the panel use the same mapped distance and exclude dwell at the destination. An interval may span intermediate passing stations. No current speed measurement has been verified.
- Match the train, service date, station order and dated timetable events in IST. Exclude stale, cancelled, diverted, ambiguous and ETA-only intervals. Replay uses scheduled information only.
- Running time gained equals scheduled seconds less actual seconds. Recovery compares minutes late at entry and exit, treating early as zero delay. Excess halt compares a completed stop with its scheduled dwell. A missing distance does not prevent timing comparisons.
- Sum the rail polyline in kilometres using spherical distances. Require at least three points, endpoints within 300 m of their stations and one reference corridor. Accept a difference of at most 1.1 km and 15% against rounded station kilometre differences. Suppress values over 180 km/h as a data check. These thresholds are software heuristics, not operating limits or surveyed chainages.
- The public snapshot passed the distance check for 101 of 123 paths covering 1,425 of 1,627 legs. Actual coverage also depends on matching reports. No automatic provider calls were added.

## Public timetable references for distance checks

The reference lists in sim.js are in the following order. The rounded kilometres are only a cross-check on the mapped route.

1. [Surat–Vadodara](https://indiarailinfo.com/train/pdf/surat-vadodara-memu-69109/2823/156/63#page=1)
2. [Vadodara–Vatva](https://d.indiarailinfo.com/train/pdf/vadodara-vatva-memu-69113/2781/63/61#page=1)
3. [Vadodara–Godhra](https://indiarailinfo.com/train/pdf/4948?kkk=1771046569790#page=1)
4. [Anand–Khambhat](https://indiarailinfo.com/train/pdf/anand-khambhat-memu-09429/154269/62/6460#page=1)
5. [Anand–Godhra](https://m.indiarailinfo.com/train/pdf/4947#page=1)
6. [Chhota Udepur–Pratapnagar corridor](https://srv7.indiarailinfo.com/train/pdf/203869?kkk=1776779059833#page=1)

## Verification

Run `node --test *.test.mjs` with Node 22 or later. All 31 tests passed. Chromium with a synthetic report for 12655 at 23:06 IST showed ANND–BRC 35.8 km, 32 vs 25 minutes, 67 vs 86 km/h, seven minutes recovered and three minutes excess halt. Both maps passed the three label settings and replay cleared live figures. The comparison panel fit at 1366, 1920 and 3840 pixels wide. This checks software behaviour only. Provider field validation, Windows packaging and unattended acceptance remain separate work.
