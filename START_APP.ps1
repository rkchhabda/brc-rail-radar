# Launch BRC Rail Radar locally: builds the private database on first run, starts the
# loopback backend (which also serves the frontend) and opens the default browser.
#   .\START_APP.ps1            start (reuse database)
#   .\START_APP.ps1 -Rebuild   re-run the WTT/TrainRadar import first
param([switch]$Rebuild, [switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$data = if ($env:BRC_DATA_DIR) { $env:BRC_DATA_DIR } else { Join-Path $env:LOCALAPPDATA 'BRC-Rail-Radar' }
$db = Join-Path $data 'brc.sqlite'
if ($Rebuild -or !(Test-Path $db)) {
    $venvPy = Join-Path $env:LOCALAPPDATA 'BRC-Radar-venv\Scripts\python.exe'
    if (!(Test-Path $venvPy)) { throw "Import environment not found at $venvPy. See README.md (first-time setup)." }
    Write-Output 'Importing WTT and TrainRadar data into the local database (about 30 seconds)...'
    & $venvPy -B (Join-Path $PSScriptRoot 'import_wtt.py') | Out-File -Encoding utf8 (Join-Path $data 'import-last.json')
    if ($LASTEXITCODE) { throw 'Import failed. See import-last.json in the data directory.' }
    & (Join-Path $PSScriptRoot 'Stop-Radar.ps1') | Out-Null
}
& (Join-Path $PSScriptRoot 'Start-Radar.ps1')
if (!$NoBrowser) { Start-Process 'http://127.0.0.1:8765/' }
