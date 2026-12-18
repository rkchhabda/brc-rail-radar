$ErrorActionPreference='Stop'
$scriptPath=Join-Path $PSScriptRoot 'serve.py'
$data = if ($env:BRC_DATA_DIR) { $env:BRC_DATA_DIR } else { Join-Path $env:LOCALAPPDATA 'BRC-Rail-Radar' }
$listener=Get-NetTCPConnection -LocalPort 8765 -State Listen -ErrorAction SilentlyContinue
if ($listener) {
    $owner=Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)"
    if ($owner.CommandLine.Contains($scriptPath)) { Write-Output 'Already running at http://127.0.0.1:8765/'; return }
    throw 'Port 8765 is occupied by another program'
}
$py = Get-Command python.exe -ErrorAction SilentlyContinue
$py = if ($py) { $py.Source } else { Join-Path $env:LOCALAPPDATA 'BRC-Radar-venv\Scripts\python.exe' }
if (!(Test-Path $py)) { throw 'Python not found' }
New-Item -ItemType Directory -Force $data | Out-Null
$process=Start-Process -FilePath $py -ArgumentList @('-B',('"{0}"' -f $scriptPath)) -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru `
    -RedirectStandardError (Join-Path $data 'server.log') -RedirectStandardOutput (Join-Path $data 'server-out.log')
for ($i=0;$i -lt 40;$i++){
    if($process.HasExited){throw 'Server stopped during startup. See server.log in the data directory.'}
    try { $r=Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:8765/api/health' -TimeoutSec 1
        if ($r.StatusCode -eq 200){Write-Output 'Running at http://127.0.0.1:8765/';return}
    } catch {Start-Sleep -Milliseconds 250}
}
throw 'Server readiness timeout'
