$ErrorActionPreference='Stop'
$l=Get-NetTCPConnection -LocalPort 8765 -State Listen -ErrorAction SilentlyContinue
if (!$l){Write-Output 'Already stopped'; return}
$p=Get-CimInstance Win32_Process -Filter "ProcessId=$($l.OwningProcess)"
if ($p.Name -ne 'python.exe' -or !$p.CommandLine.Contains((Join-Path $PSScriptRoot 'serve.py'))){throw 'Listener belongs to another process'}
Stop-Process -Id $p.ProcessId
Write-Output 'Stopped BRC Rail Radar'

