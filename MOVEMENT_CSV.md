# Local train movement CSV · Windows 1.5

This is a staging format for authorised observations. Native ICMS column mapping awaits a redacted export. There is no ICMS login, live connection or background request to a railway system.

## Operator procedure

1. Open **Four control boards** on Windows in Edge or Chrome. Select **CSV template**. The download contains scheduled events for the displayed IST date across all boards. For another date set the replay clock first. Return to **Current IST** before attaching the file.
2. Preserve the first five columns. Fill only **actual_ist** with observed event dates and times. Keep empty cells for unknown or estimated movements. Never enter a forecast or copy the timetable into the actual column.
3. Save as comma-separated UTF-8 CSV. When using Excel, import through **Data → From Text/CSV** with all columns set to Text to retain initial zeroes and the ISO dates. Inspect the saved text before loading.
4. Choose **Local file** and select the CSV. Check the accepted event count and expand any rejection summary. Up to 20 row numbers and reasons are displayed. The dashboard rereads the complete file every 30 seconds while the supervisor is open in current time. Saving a replacement file may require selecting it again.
5. Use **Disconnect file** to leave local mode. Files stay on the device. No source CSV travels to GitHub or Loko. The local source applies to Supervisor view only. The map and other screens retain their own data sources.

## Six columns in order

| Column | Meaning |
|---|---|
| train_number | Five digits including leading zeroes |
| origin_date | Run origin date from the application in YYYY-MM-DD format. It can be earlier than the event date. |
| station | Exact station code in the loaded schedule |
| event | ARR, DEP or PASS as provided in the template |
| scheduled_ist | Full IST date and time in YYYY-MM-DD HH:MM:SS format |
| actual_ist | Observed IST date and time, including the correct calendar date after midnight. Seconds are optional. |

The file must match one dated timetable event and variant per observation. The reader accepts simple quoted fields, a UTF-8 BOM and Windows line endings. It supports up to 5 MB and 50,000 input rows, subject to the existing 1,000-service and 500-station limits. A duplicate observation or inconsistent sequence withholds the entire affected run. Unmatched input rows are skipped. Invalid files clear local reports. Repeated visits to the same station are unsupported.

Accepted rows can be historical or belong to inactive runs. Only scheduled active runs appear. The latest observation determines freshness. Reopening an old file cannot reset the 30-minute limit. No current-speed or track-occupancy inference is made.

## Pilot verification

The desktop browser test used the public snapshot on 18 December 2026 and a simulated file picker. It downloaded a template, filled two synthetic observations and supplied a malformed row. It checked recovery, rejection feedback and disconnection. The JSON test also checks failed reads and recovery. No official data was used. Before a native import, compare the original header and a few redacted records, including a midnight rollover where possible, with this schema.
