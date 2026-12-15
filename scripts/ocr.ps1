# 仅用 Windows 内置 OCR 处理内存中的 PNG 数据，不读取用户路径，不发起网络请求。
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder,Windows.Foundation,ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream,Windows.Foundation,ContentType=WindowsRuntime]
$null = [Windows.Globalization.Language,Windows.Foundation,ContentType=WindowsRuntime]
$convert = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Length -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation' + [char]96 + '1'
} | Select-Object -First 1
function Wait-WinOperation($Operation, [type]$ResultType) {
    $task = $convert.MakeGenericMethod($ResultType).Invoke($null, @($Operation))
    return $task.GetAwaiter().GetResult()
}
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new("zh-Hans"))
if ($null -eq $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
if ($null -eq $engine) { exit 2 }
[Console]::WriteLine("READY")
while ($null -ne ($line = [Console]::ReadLine())) {
    $stream = [Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
    $writer = [Windows.Storage.Streams.DataWriter]::new($stream)
    $bitmap = $null
    try {
        $writer.WriteBytes([Convert]::FromBase64String($line))
        $null = Wait-WinOperation $writer.StoreAsync() ([uint32])
        $null = $writer.DetachStream()
        $stream.Seek(0)
        $decoder = Wait-WinOperation ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $bitmap = Wait-WinOperation ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
        $result = Wait-WinOperation ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
        $text = ($result.Lines | ForEach-Object { $_.Text }) -join [char]10
        # 仅从页眉、页脚取孤立数字，后端用多页一致性校验偏移。
        $numbers = foreach ($row in $result.Lines) {
            if ($row.Text -match '^\s*\d{1,4}\s*$') {
                $y = $row.Words[0].BoundingRect.Y / $bitmap.PixelHeight
                if ($y -lt 0.1 -or $y -gt 0.89) { $row.Text.Trim() }
            }
        }
        [Console]::WriteLine("OK:" + ($numbers -join ',') + ":" + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($text)))
    } catch {
        [Console]::WriteLine("FAIL")
    } finally {
        if ($null -ne $bitmap) { $bitmap.Dispose() }
        $writer.Dispose()
        $stream.Dispose()
    }
}
