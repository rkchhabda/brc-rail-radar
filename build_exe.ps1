# Build the single-file Windows executable BRCRailRadar.exe with the public site (docs\) built in: the
# same app as https://rkchhabda.github.io/brc-rail-radar/, live data through the exe.
# The installer (BRCRailRadar-Setup.exe, with the screen-saver option) is built on GitHub:
# Actions > "Windows installer" (.github/workflows/windows-installer.yml).
#   .\build_exe.ps1            exe with the public timetable (docs\snapshot.json) built in
#   .\build_exe.ps1 -NoData    exe without the timetable; load a data file on each PC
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
Copy-Item -Recurse (Join-Path $root 'docs') (Join-Path $stage 'site')
& $buildPy -m pip install --quiet pillow
& $buildPy -B (Join-Path $root 'make_icon.py') (Join-Path $stage 'app.ico')
if ($NoData) { Remove-Item (Join-Path $stage 'site\snapshot.json') }
$adds = @('--add-data', "$(Join-Path $stage 'site');site", '--add-data', "$(Join-Path $stage 'app.ico');.")
& $buildPy -m PyInstaller --noconfirm --clean --onefile --noconsole --name BRCRailRadar `
    --icon (Join-Path $stage 'app.ico') --distpath $release --workpath (Join-Path $work 'work') --specpath $work `
    @adds (Join-Path $root 'desktop.py')
if ($LASTEXITCODE) { throw 'PyInstaller failed' }
Copy-Item (Join-Path $root 'README.md'), (Join-Path $root 'PLAN.md') $release -ErrorAction SilentlyContinue
$exe = Get-Item (Join-Path $release 'BRCRailRadar.exe')
$hash = (Get-FileHash $exe -Algorithm SHA256).Hash
"BRCRailRadar.exe  $([math]::Round($exe.Length/1MB,1)) MB  SHA256 $hash" | Tee-Object (Join-Path $release 'SHA256.txt')
