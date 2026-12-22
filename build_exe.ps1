# Build the single-file Windows executable BRCRailRadar.exe.
#   .\build_exe.ps1            exe with the current snapshot built in (WTT-derived: authorised PCs only)
#   .\build_exe.ps1 -NoData    exe without data; load a data file on each PC
# Output: ..\release\ (outside the Git repository).
param([switch]$NoData)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$release = Join-Path (Split-Path $root -Parent) 'release'
$data = if ($env:BRC_DATA_DIR) { $env:BRC_DATA_DIR } else { Join-Path $env:LOCALAPPDATA 'BRC-Rail-Radar' }
$work = Join-Path $data 'build'
$stage = Join-Path $work 'stage'
$importPy = Join-Path $env:LOCALAPPDATA 'BRC-Radar-venv\Scripts\python.exe'
$buildVenv = Join-Path $env:LOCALAPPDATA 'BRC-Radar-build-venv'
$buildPy = Join-Path $buildVenv 'Scripts\python.exe'

if (!(Test-Path $buildPy)) {
    Write-Output 'Creating build environment...'
    python -m venv $buildVenv
    & $buildPy -m pip install --quiet pyinstaller==6.22.3
}
Remove-Item -Recurse -Force $stage -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $stage, $release | Out-Null
foreach ($f in 'app.html','app.css','app.js','sim.js','live.js','live-manager.js','network-config.js','yesterday.js','board-loss.js','daily-report.js','trend.js','pf-chart.js','station.js','live-monitor.js','ntes-live.js','delay-trail.js','live-day.js', 'allowances.js','nlt.js', 'allowances.json','exit-distances.json','board-distances.json') { Copy-Item (Join-Path $root $f) $stage }
& $importPy -B (Join-Path $root 'make_icon.py') (Join-Path $stage 'app.ico')
if (!$NoData) {
    & $importPy -B (Join-Path $root 'export_snapshot.py') (Join-Path $stage 'snapshot.json')
    if ($LASTEXITCODE) { throw 'Snapshot export failed (run START_APP.ps1 -Rebuild first?)' }
}
$adds = Get-ChildItem $stage -File | ForEach-Object { '--add-data'; "$($_.FullName);." }
& $buildPy -m PyInstaller --noconfirm --clean --onefile --noconsole --name BRCRailRadar `
    --icon (Join-Path $stage 'app.ico') --distpath $release --workpath (Join-Path $work 'work') --specpath $work `
    @adds (Join-Path $root 'desktop.py')
if ($LASTEXITCODE) { throw 'PyInstaller failed' }
if (!$NoData) { Copy-Item (Join-Path $stage 'snapshot.json') (Join-Path $release 'BRC-data-snapshot.json') }
Copy-Item (Join-Path $root 'README.md'), (Join-Path $root 'PLAN.md') $release -ErrorAction SilentlyContinue
$exe = Get-Item (Join-Path $release 'BRCRailRadar.exe')
$hash = (Get-FileHash $exe -Algorithm SHA256).Hash
"BRCRailRadar.exe  $([math]::Round($exe.Length/1MB,1)) MB  SHA256 $hash" | Tee-Object (Join-Path $release 'SHA256.txt')
