# windows/ 腳本的測試，只用替身，不會建立或修改 WSL。在 Windows PowerShell 5.1 執行。
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$windows = Join-Path (Split-Path $PSScriptRoot) 'windows'
$script:failed = 0

function Check([string]$Name, [bool]$Passed) {
    if ($Passed) { Write-Host "   ✓ $Name" } else { Write-Host "   ✗ $Name" -ForegroundColor Red; $script:failed++ }
}

foreach ($file in 'compact.ps1', 'outpost.cmd') {
    $text = [IO.File]::ReadAllText("$windows\$file", [Text.Encoding]::UTF8)
    $errors = $null
    [Management.Automation.Language.Parser]::ParseInput($text, [ref]$null, [ref]$errors) | Out-Null
    Check "$file 語法正確" ($errors.Count -eq 0)
    Check "$file 使用 CRLF" ($text -notmatch '(?<!\r)\n')
}
$bytes = [IO.File]::ReadAllBytes("$windows\compact.ps1")
Check 'compact.ps1 有 BOM' ($bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
$source = [IO.File]::ReadAllText("$windows\outpost.cmd", [Text.Encoding]::UTF8)
Check 'outpost.cmd 的批次檔部分只有 ASCII' ($source.Substring(0, $source.IndexOf('#>')) -notmatch '[^\x00-\x7F]')

$env:OUTPOST_LOAD_ONLY = '1'
. ([ScriptBlock]::Create($source))
Remove-Item Env:OUTPOST_LOAD_ONLY

Check '讀取英文的 WSL 版本' ((ConvertTo-WslVersion 'WSL version: 2.4.13.0', 'Kernel version: 5.1.2') -eq [version]'2.4.13')
Check '讀取中文的 WSL 版本' ((ConvertTo-WslVersion 'WSL 版本： 3.0.5.0') -eq [version]'3.0.5')
Check '沒有版本時為空' ($null -eq (ConvertTo-WslVersion 'Invalid command line option: --version'))

# 以函式取代 wsl.exe 與查詢服務的指令
function wsl.exe { $script:version }
function Get-Service { $script:service }
function Test-Path { $script:installed }
foreach ($case in @(
        @('WSL version: 2.4.4.0', $true, $null, '^$'), @('WSL version: 2.3.26.0', $true, $null, '--update'),
        @('不應呼叫', $false, 'LxssManager', '--update'), @('不應呼叫', $false, $null, '--no-distribution'))) {
    $script:version, $script:installed, $script:service, $expected = $case
    $script:called = $false
    function wsl.exe { $script:called = $true; $script:version }
    Check "WSL 狀態：$($case[0]) 服務=$($case[2])" ("$(Get-WslProblem)" -match $expected -and $script:called -eq $script:installed)
}
Remove-Item Function:Test-Path

function New-Key([hashtable]$Values) {
    New-Object psobject | Add-Member ScriptMethod GetValue { param($n, $d) if ($Values.ContainsKey($n)) { $Values[$n] } else { $d } }.GetNewClosure() -PassThru
}
function Get-DistroKeys { 'Ubuntu', 'outpost' | ForEach-Object { New-Key @{ DistributionName = $_ } } }
foreach ($name in 'dev', 'outpost-2', 'Ubuntu_26.04') { Check "接受名稱 $name" (-not (Get-NameProblem $name)) }
foreach ($name in 'OUTPOST', 'a b', '-x', "a'b", 'a;b', '中文') { Check "拒絕名稱 $name" ([bool](Get-NameProblem $name)) }

$temporary = Join-Path ([IO.Path]::GetTempPath()) "outpost-test-$([guid]::NewGuid())"
New-Item -ItemType Directory "$temporary\empty", "$temporary\used" | Out-Null
New-Item "$temporary\used\file" | Out-Null
try {
    foreach ($path in "$temporary\new folder", "$temporary\empty") { Check "接受位置 $(Split-Path $path -Leaf)" (-not (Get-LocationProblem $path)) }
    foreach ($path in "$temporary\used", "$temporary\used\file", 'C:\', 'WSL\x', '\\server\share', 'C:/WSL', 'C:\a"b') {
        Check "拒絕位置 $path" ([bool](Get-LocationProblem $path))
    }
    Check '接受存在的匯出檔' (-not (Get-BackupProblem "$temporary\used\file"))
    Check '拒絕不存在的匯出檔' ([bool](Get-BackupProblem "$temporary\none"))

    $script:answers = [Collections.Queue]@('', '"C:\bad|x"', "`"$temporary\empty\`"")
    function Read-Host { $script:answers.Dequeue() }
    Check '空白時用預設值' ((Read-Answer 'x' 'default' { '不應檢查' }) -eq 'default')
    Check '不正確時重新詢問，並去掉引號與結尾的反斜線' (
        (Read-Answer 'x' '' { param($v) Get-LocationProblem $v }) -eq "$temporary\empty")

    # 沒有鍵盤輸入時要停止，不能以預設值安裝。CI 與導向輸入時才有這個狀態
    if ([Console]::IsInputRedirected) {
        & {
            function Get-WslProblem { }
            function Read-Host { '' }
            $script:calls = @()
            function Invoke-Wsl { $script:calls += 'called' }
            function wsl.exe { $script:calls += 'called' }
            $message = try { Install-Outpost 6>$null; '' } catch { $_.Exception.Message }
            Check '沒有鍵盤輸入時不安裝' ($message -match '終端機' -and $script:calls.Count -eq 0)
        }
    }

    $flow = {
        param([hashtable]$Case)
        $script:calls = @()
        $script:distros = @()
        function Get-WslProblem { }
        function Get-DistroKeys { $script:distros }
        function Install-Font { $script:calls += 'font' }
        function Register-Environment($Key) { $script:registered = $Key.GetValue('DistributionName') }
        $script:registered = ''
        $script:answers = [Collections.Queue]@('dev', $Case.Location, $Case.Backup, $Case.Font)
        function Read-Host { $script:answers.Dequeue() }
        function wsl.exe {
            $line = $args -join ' '
            $script:calls += $line
            $global:LASTEXITCODE = if ($Case.Fail -and $line -match $Case.Fail) { 1 } else { 0 }
            if ($line -match '^--install' -and -not $Case.Reboot) {
                $script:distros = @(New-Key @{ DistributionName = 'dev'; Flags = $(if ($Case.Wsl1) { 7 } else { 15 }) })
            }
            if ($line -match 'wslpath' -and $LASTEXITCODE -eq 0) { '/mnt/x/file' }
        }
        $script:message = try { & $install 6>$null | Out-Null; '' } catch { $_.Exception.Message }
    }
    # 測試的輸入可能是導向的，拿掉鍵盤輸入的檢查
    $install = [ScriptBlock]::Create((${function:Install-Outpost}.ToString() -replace '\[Console\]::IsInputRedirected', '$false'))
    $file = "$temporary\used\file"

    & $flow @{ Location = "$temporary\empty"; Backup = $file; Font = 'y' }
    $expected = "^--install Ubuntu-26\.04 --name dev --no-launch --location $([regex]::Escape("$temporary\empty"))$",
        '^-d dev -u root --exec /usr/lib/wsl/wsl-setup$', '^-d dev -u root --exec bash -c .*passwd', '^--terminate dev$',
        "^-d dev --cd ~ --exec bash -c git clone --quiet '\S+' ~/\.local/share/outpost$", 'outpost update$',
        "wslpath -u $([regex]::Escape($file))$", '^-d dev --exec /usr/local/bin/outpost import /mnt/x/file$', '^font$', '^--terminate dev$', 'smoke\.sh$'
    $matched = @(0..($expected.Count - 1) | Where-Object { $script:calls[$_] -match $expected[$_] }).Count
    Check '安裝：依序執行，參數正確' ($script:message -eq '' -and $script:registered -eq 'dev' -and $script:calls.Count -eq $expected.Count -and $matched -eq $expected.Count)

    & $flow @{ Location = ''; Backup = ''; Font = '' }
    Check '安裝：不指定選填項目' ($script:message -eq '' -and $script:calls[0] -match '--no-launch$' -and -not ($script:calls -match 'import|font'))
    & $flow @{ Location = ''; Backup = ''; Font = ''; Wsl1 = $true }
    Check '安裝：預設是 WSL 1 時轉換' ($script:message -eq '' -and $script:calls[1] -eq '--set-version dev 2')
    & $flow @{ Location = ''; Backup = ''; Font = ''; Wsl1 = $true; Fail = 'set-version' }
    Check '安裝：無法轉換成 WSL 2 時停止並說明如何繼續' ($script:message -match 'wsl --set-version dev 2(.|\n)*git clone(.|\n)*outpost update' -and $script:calls.Count -eq 2)
    & $flow @{ Location = ''; Backup = ''; Font = ''; Reboot = $true }
    Check '安裝：需要重新開機時停止' ($script:message -match '重新開機' -and $script:calls.Count -eq 1)
    & $flow @{ Location = ''; Backup = ''; Font = ''; Fail = 'wsl-setup' }
    Check '安裝：帳號已設好時，略過匿名回報的中斷' ($script:message -eq '')
    foreach ($fail in 'passwd', 'git clone', 'outpost update') {
        & $flow @{ Location = ''; Backup = ''; Font = ''; Fail = $fail }
        Check "安裝：$fail 失敗時停止並說明如何繼續" ($script:message -match 'git clone(.|\n)*outpost update' -and $script:calls[-1] -match $fail)
    }
    foreach ($fail in 'wslpath', 'outpost import') {
        & $flow @{ Location = ''; Backup = $file; Font = ''; Fail = $fail }
        Check "安裝：$fail 失敗時不回報完成" ($script:message -match '匯出檔沒有' -and $script:calls[-1] -match 'smoke' -and -not ($script:calls -match 'import $'))
    }
    & {
        function Test-LocalDisk { $false }
        & $flow @{ Location = ''; Backup = $file; Font = '' }
        $copy = "$($script:calls -match 'wslpath')" -replace '^.* -u ', ''
        Check '安裝：匯出檔在隨身碟時先複製，用完刪除' ($script:message -eq '' -and $copy -like '*.age' -and $copy -ne $file -and -not (Test-Path $copy))
    }
    & $flow @{ Location = ''; Backup = ''; Font = ''; Fail = 'smoke' }
    Check '安裝：檢查沒有通過時不回報完成' ($script:message -match '檢查沒有通過')

    & {
        $env:LOCALAPPDATA, $saved = "$temporary\local", $env:LOCALAPPDATA
        try { Register-Environment ([pscustomobject]@{ PSChildName = '{id}' }) } finally { $env:LOCALAPPDATA = $saved }
        Check '登記環境供桌面版使用' ([IO.File]::ReadAllText("$temporary\local\outpost\environments\{id}.json") -eq '{}')
    }

    # compact.ps1 使用的替身
    $script:calls = @()
    function Get-ChildItem { $key = New-Object psobject; $key | Add-Member ScriptMethod GetValue { param($n, $d) @{ DistributionName = 'test'; BasePath = $temporary; Flags = 15; VhdFileName = 'ext4.vhdx' }[$n] } -PassThru
        New-Key @{ DistributionName = 'wsl1'; BasePath = $temporary; Flags = 7 }
        New-Key @{ DistributionName = 'gone'; BasePath = 'E:\gone' } }
    function Get-Item { if ("$args" -match 'gone') { return }; [pscustomobject]@{ Length = 5GB; Attributes = $(if ($script:sparse) { [IO.FileAttributes]::SparseFile } else { [IO.FileAttributes]::Normal }) } }
    function wsl.exe {
        $line = $args -join ' '
        $global:LASTEXITCODE = if ($script:readonly -and $line -match 'test -w /') { 1 } else { 0 }
        if ($line -match '--help') { '--compact' } elseif ($line -match 'df -B1') { '1000000000' } else { $script:calls += $line }
    }
    # exit 會結束整個測試，換成 return
    $compact = [IO.File]::ReadAllText("$windows\compact.ps1", [Text.Encoding]::UTF8) -replace '\bexit (0|1|\$LASTEXITCODE)', 'return'
    foreach ($script:sparse in $false, $true) {
        foreach ($answer in 'n', 'y') {
            $script:calls = @()
            $script:asked = $false
            function Read-Host { $script:asked = $true; $answer }
            & ([ScriptBlock]::Create($compact)) -Distro test 6>$null
            $expected = if ($answer -eq 'n') { '^$' } elseif ($script:sparse) { 'fstrim' } else { '--manage test --compact;-d test -u root --exec test -w /$' }
            Check "壓縮：稀疏=$($script:sparse) 回答=$answer" ($script:asked -and ($script:calls -join ';') -match $expected)
        }
    }
    $script:sparse = $false
    foreach ($script:readonly in $false, $true) {
        $output = & ([ScriptBlock]::Create($compact)) -Distro test -Yes 6>&1 | Out-String
        Check "壓縮：之後無法寫入=$($script:readonly)" (($output -match 'wsl --shutdown') -eq $script:readonly -and $output -match '完成')
    }

    # 執行 lib 裡真正的 PowerShell 片段，只替換讀寫剪貼簿的指令
    function Get-Snippet([string]$Name, [string]$Pattern) {
        $text = [IO.File]::ReadAllText((Join-Path (Split-Path $PSScriptRoot) "lib\$Name"), [Text.Encoding]::UTF8)
        [regex]::Match($text, $Pattern, 'Singleline').Groups[1].Value
    }
    function Invoke-Snippet([string]$Code, [string]$Text) {
        $utf8 = New-Object Text.UTF8Encoding $true
        [IO.File]::WriteAllText("$temporary\snippet.ps1", $Code, $utf8)
        [IO.File]::WriteAllBytes("$temporary\in", [Text.Encoding]::UTF8.GetBytes($Text))
        $process = Start-Process powershell.exe -ArgumentList "-NoProfile -NonInteractive -STA -ExecutionPolicy Bypass -File `"$temporary\snippet.ps1`"" `
            -RedirectStandardInput "$temporary\in" -RedirectStandardOutput "$temporary\out" -NoNewWindow -Wait -PassThru
        $process.ExitCode
    }
    $copy = Get-Snippet wcopy "-Command '(.+?)' \|\| status"
    $stub = 'function Set-Clipboard($Value) { [IO.File]::WriteAllText("$PSScriptRoot\copied", $Value) }' + "`n"
    $code = Invoke-Snippet ($stub + $copy) "中文 O’Brien`n第二行`r`n"
    Check 'wcopy 保留中文並轉換換行' ($code -eq 0 -and [IO.File]::ReadAllText("$temporary\copied") -ceq "中文 O’Brien`r`n第二行`r`n")
    Check 'wcopy 沒有內容時回傳 3' ((Invoke-Snippet ($stub + $copy) '') -eq 3)
    $paste = Get-Snippet wpaste "-Command '(.+?)' < /dev/null"
    $code = Invoke-Snippet ("function Get-Clipboard([switch]`$Raw) { `"中文 O’Brien``r``n`" }`n" + $paste) ''
    Check 'wpaste 輸出 UTF-8，沒有 BOM' ($code -eq 0 -and [BitConverter]::ToString([IO.File]::ReadAllBytes("$temporary\out")) -eq
        [BitConverter]::ToString([Text.Encoding]::UTF8.GetBytes("中文 O’Brien`r`n")))
    $shot = Get-Snippet shot '-Command "(.+?)" < /dev/null'
    $image = "$temporary\it's O’Brien 圖片.png"
    $shot = $shot.Replace('\$', '$').Replace("'`$target'", "'" + [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($image)) + "'")
    Check 'shot 沒有圖片時回傳 3' ((Invoke-Snippet $shot.Replace('[Windows.Forms.Clipboard]::GetImage()', '$null') '') -eq 3)
    $code = Invoke-Snippet $shot.Replace('[Windows.Forms.Clipboard]::GetImage()', '(New-Object Drawing.Bitmap 4, 3)') ''
    Check 'shot 存到含引號的路徑' ($code -eq 0 -and [BitConverter]::ToString([IO.File]::ReadAllBytes($image), 1, 3) -eq '50-4E-47')
} finally {
    Remove-Item -Recurse -Force $temporary
}

if ($script:failed) { Write-Host "$($script:failed) 項失敗" -ForegroundColor Red; exit 1 }
Write-Host '全部通過'
# 替身會留下非 0 的 $LASTEXITCODE，GitHub Actions 依它判斷結果
exit 0
