$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null=[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$null=[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
$null=[Windows.Storage.Streams.IRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]
$task=[System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
function Read-Result($op,$type){
    $t=$task.MakeGenericMethod($type).Invoke($null,@($op))
    $t.Wait()
    $t.Result
}
$engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
$d=if($env:BRC_DATA_DIR){$env:BRC_DATA_DIR}else{Join-Path $env:LOCALAPPDATA 'BRC-Rail-Radar'}
foreach($case in @(@('1-14','\b10\b'),@('1-33','\b29\b'),@('1-34','\b30\b'),@('1-53','\b49\b'),@('1-158','\b154\b'),@('2-1','\b155\b'),@('1-1','\b99\b'),@('1-7','\b98\b'),@('1-84','\b98\b'))){
    $f=Read-Result ([Windows.Storage.StorageFile]::GetFileFromPathAsync((Join-Path $d ("anchor-"+$case[0]+".png")))) ([Windows.Storage.StorageFile])
    $stream=Read-Result ($f.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
    $decoder=Read-Result ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bitmap=Read-Result ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $result=Read-Result ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
    Write-Output ("Raster anchor "+$case[0]+" matched="+($result.Text -match $case[1]))
    if ($case[0] -eq '1-1'){Write-Output ("Cover effective date matched="+($result.Text -match '0?1[. /-]+0?1[. /-]+2026|1\s*(st)?\s*January\s*2026'))}
    $bitmap.Dispose()
    $stream.Dispose()
}

