<# :
@echo off
setlocal
set "OUTPOST_CMD=%~f0"
set "PSModulePath="
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "& ([ScriptBlock]::Create([IO.File]::ReadAllText($env:OUTPOST_CMD, [Text.Encoding]::UTF8)))"
set "CODE=%ERRORLEVEL%"
if not defined OUTPOST_NO_PAUSE pause
exit /b %CODE%
#>
# 建立新的 Ubuntu 26.04 WSL，並安裝 outpost。雙擊執行，依提示輸入即可。
# 上面的批次檔把整個檔案交給 PowerShell 執行，那幾行對 PowerShell 是註解；批次檔部分只能用 ASCII。
# 清空 PSModulePath：從 PowerShell 7 啟動時，會讓 Windows PowerShell 載入不相容的模組。
#
# 測試與 fork 用的環境變數：
#   OUTPOST_REPO       git 來源
#   OUTPOST_NO_PAUSE   結束時不等待按鍵
#   OUTPOST_LOAD_ONLY  只載入函式，不執行安裝

$ErrorActionPreference = 'Stop'
$env:WSL_UTF8 = '1'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

$Repo = if ($env:OUTPOST_REPO) { $env:OUTPOST_REPO } else { 'https://github.com/xjin9612/outpost.git' }
$Lxss = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Lxss'
# wsl --install 的 --name 與 --location 從這一版開始支援
$MinimumWsl = [version]'2.4.4'
$WslProgram = Join-Path $env:ProgramFiles 'WSL\wsl.exe'
$FontUrl = 'https://github.com/ryanoasis/nerd-fonts/releases/download/v3.5.1/CascadiaCode.zip'
$FontSha256 = '1298BF92698AFA06185CF1D05E6AE05F2D8A1E8C3CB45DDF4C3035168AB342A1'
$FontStyles = 'Regular', 'Bold', 'Italic', 'BoldItalic'
$Source = '~/.local/share/outpost'

function Get-WslOutput([string[]]$Arguments) {
    # Windows PowerShell 5.1 在 Stop 模式會把原生程式的 stderr 當成例外
    $ErrorActionPreference = 'Continue'
    & wsl.exe @Arguments 2>$null
}

function ConvertTo-WslVersion([string[]]$Lines) {
    # 訊息文字隨 Windows 顯示語言改變，只取第一行的數字
    if ($Lines -and $Lines[0] -match '(\d+\.\d+\.\d+)') { [version]$Matches[1] }
}

function Get-WslProblem {
    # 沒有安裝 WSL 時，Windows 內建的 wsl.exe 會等待按鍵並開始安裝，所以先確認程式存在才呼叫
    $installed = Test-Path -LiteralPath $WslProgram
    if ($installed -and (ConvertTo-WslVersion (Get-WslOutput '--version')) -ge $MinimumWsl) { return }
    # 舊版 WSL 不在這個位置，由它的 Windows 服務判斷是否安裝過
    if ($installed -or (Get-Service LxssManager, WSLService -ErrorAction SilentlyContinue)) {
        return 'WSL 版本太舊。請在 PowerShell 執行 wsl --update，完成後再執行一次。'
    }
    '還沒有安裝 WSL。請以系統管理員身分開啟 PowerShell，執行 wsl --install --no-distribution，重新開機後再執行一次。'
}

function Get-DistroKeys {
    if (Test-Path $Lxss) { Get-ChildItem $Lxss }
}

function Get-ResumeHelp([string]$Name) {
    "執行 wsl -d $Name 進入，再執行以下指令繼續（第一行顯示目錄已存在時可以略過）：`n" +
    "  git clone $Repo $Source`n  $Source/lib/outpost update"
}

function Get-NameProblem([string]$Name) {
    if ($Name -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]*$') { return '名稱只能用英數字、句點、底線、連字號，開頭要是英數字。' }
    if (@(Get-DistroKeys | ForEach-Object { $_.GetValue('DistributionName') }) -contains $Name) {
        return "已經有名稱為 $Name 的 WSL，請換一個名稱。如果它是上次沒有裝完的，$(Get-ResumeHelp $Name)"
    }
}

function Test-LocalDisk([string]$Path) {
    $drive = [IO.DriveInfo]$Path.Substring(0, 1)
    $drive.IsReady -and $drive.DriveType -eq 'Fixed'
}

function Get-LocationProblem([string]$Path) {
    if ($Path -notmatch '^[A-Za-z]:\\[^<>:"/|?*]+$') { return '請輸入完整的資料夾路徑，例如 D:\WSL\outpost。' }
    if (-not (Test-LocalDisk $Path)) { return "$($Path.Substring(0, 2)) 不是可用的本機磁碟。" }
    if (Test-Path -LiteralPath $Path -PathType Leaf) { return "$Path 是檔案，請指定資料夾。" }
    if ((Test-Path -LiteralPath $Path) -and (Get-ChildItem -LiteralPath $Path -Force | Select-Object -First 1)) {
        return "$Path 裡面已經有檔案，請指定空的或新的資料夾。"
    }
}

function Get-BackupProblem([string]$Path) {
    if ($Path -notmatch '^[A-Za-z]:\\' -or -not (Test-Path -LiteralPath $Path -PathType Leaf)) { return "找不到檔案：$Path" }
}

# 重複詢問到答案沒有問題；空白時用預設值，預設值不檢查
function Read-Answer([string]$Prompt, [string]$Default, [scriptblock]$Problem) {
    while ($true) {
        # 從檔案總管「複製路徑」貼上時會帶雙引號
        $answer = "$(Read-Host $Prompt)".Trim().Trim('"')
        if ($answer.Length -gt 3) { $answer = $answer.TrimEnd('\') }
        if (-not $answer) { return $Default }
        $message = & $Problem $answer
        if (-not $message) { return $answer }
        Write-Host $message -ForegroundColor Yellow
    }
}

function Invoke-Wsl([string]$Failure, [string[]]$Arguments) {
    & wsl.exe @Arguments
    if ($LASTEXITCODE -ne 0) { throw $Failure }
}

# 桌面版依這個檔案認得由 outpost 建立的 WSL，檔名是 WSL 在登錄機碼的識別碼
function Register-Environment($Key) {
    $folder = Join-Path $env:LOCALAPPDATA 'outpost\environments'
    New-Item -ItemType Directory -Force $folder | Out-Null
    [IO.File]::WriteAllText((Join-Path $folder "$($Key.PSChildName).json"), '{}')
}

function Import-Backup([string]$Name, [string]$Path) {
    $copy = $null
    try {
        # WSL 只自動掛載本機磁碟，隨身碟與網路磁碟上的檔案要先複製過來
        if (-not (Test-LocalDisk $Path)) {
            $copy = Join-Path ([IO.Path]::GetTempPath()) "outpost-$([guid]::NewGuid()).age"
            Copy-Item -LiteralPath $Path $copy
            $Path = $copy
        }
        $file = Get-WslOutput @('-d', $Name, '--exec', 'wslpath', '-u', $Path)
        if (-not $file) { throw 'WSL 讀不到匯出檔' }
        # 輸出要直接接到終端機，不能擷取或轉送，否則看不到沒有換行的確認問題
        Invoke-Wsl '還原沒有完成，原因見上方訊息' @('-d', $Name, '--exec', '/usr/local/bin/outpost', 'import', $file)
    } finally {
        if ($copy -and (Test-Path -LiteralPath $copy)) { Remove-Item -LiteralPath $copy }
    }
}

function Install-Font {
    $folder = Join-Path $env:LOCALAPPDATA 'Microsoft\Windows\Fonts'
    $registry = 'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Fonts'
    $files = $FontStyles | ForEach-Object { "CaskaydiaCoveNerdFont-$_.ttf" }
    if (-not ($files | Where-Object { -not (Test-Path (Join-Path $folder $_)) })) {
        Write-Host '字型已安裝。'
        return
    }
    $work = Join-Path ([IO.Path]::GetTempPath()) "outpost-font-$([guid]::NewGuid())"
    New-Item -ItemType Directory $work | Out-Null
    try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        (New-Object Net.WebClient).DownloadFile($FontUrl, "$work\font.zip")
        if ((Get-FileHash "$work\font.zip" -Algorithm SHA256).Hash -ne $FontSha256) { throw '字型檔的 SHA256 不符' }
        Expand-Archive "$work\font.zip" "$work\font"
        New-Item -ItemType Directory -Force $folder | Out-Null
        if (-not (Test-Path $registry)) { New-Item -Force $registry | Out-Null }
        Add-Type -Namespace Outpost -Name Gdi -MemberDefinition @'
[DllImport("gdi32.dll", CharSet = CharSet.Unicode)] public static extern int AddFontResource(string path);
[DllImport("user32.dll")] public static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr w, IntPtr l, uint flags, uint timeout, out IntPtr result);
'@
        foreach ($file in $files) {
            $path = Join-Path $folder $file
            if (Test-Path $path) { continue }
            Copy-Item "$work\font\$file" $path
            $title = 'CaskaydiaCove NF ' + ($file -replace '^.*-|\.ttf$', '') + ' (TrueType)'
            New-ItemProperty -Path $registry -Name $title -Value $path -PropertyType String -Force | Out-Null
            [Outpost.Gdi]::AddFontResource($path) | Out-Null
        }
        # 通知執行中的程式字型有變：HWND_BROADCAST、WM_FONTCHANGE
        $result = [IntPtr]::Zero
        [Outpost.Gdi]::SendMessageTimeout([IntPtr]0xffff, 0x1D, [IntPtr]::Zero, [IntPtr]::Zero, 2, 1000, [ref]$result) | Out-Null
        Write-Host '字型已安裝。在 Windows Terminal 的設定選用 CaskaydiaCove NF。'
    } finally {
        Remove-Item -Recurse -Force $work
    }
}

function Install-Outpost {
    $problem = Get-WslProblem
    if ($problem) { throw $problem }
    # 沒有鍵盤輸入時，每個問題都會得到空白，等於全部採用預設值
    if ([Console]::IsInputRedirected) { throw '請雙擊執行，或在終端機視窗裡執行。' }

    Write-Host "安裝 outpost：建立新的 Ubuntu 26.04 WSL，不影響已有的 WSL。`n直接按 Enter 使用預設值，按 Ctrl+C 取消。`n"
    $default = if (Get-NameProblem 'outpost') { '' } else { 'outpost' }
    do {
        $name = Read-Answer "WSL 的名稱$(if ($default) { "（預設 $default）" })" $default { param($v) Get-NameProblem $v }
    } until ($name)
    $location = Read-Answer '安裝位置（預設由 WSL 決定；要指定時輸入資料夾，例如 D:\WSL\outpost）' '' { param($v) Get-LocationProblem $v }
    $backup = Read-Answer '要還原的匯出檔（沒有就直接按 Enter）' '' { param($v) Get-BackupProblem $v }
    $font = (Read-Host '安裝 Nerd Font 字型？只有 eza --icons 的圖示需要 [y/N]') -in 'y', 'yes'

    Write-Host "`n== 建立 $name"
    $install = @('--install', 'Ubuntu-26.04', '--name', $name, '--no-launch')
    if ($location) { $install += '--location', $location }
    Invoke-Wsl '建立 WSL 失敗，原因見上方訊息。' $install
    # 需要重新開機時，wsl --install 回傳成功，但沒有建立
    $key = Get-DistroKeys | Where-Object { $_.GetValue('DistributionName') -eq $name }
    if (-not $key) { throw "WSL 還沒有完全啟用，所以沒有建立 $name。請重新開機後再執行一次。" }
    # Flags 的第 4 個位元表示 WSL 2；使用者的預設版本是 1 時會建成 WSL 1，無法使用 systemd
    if (-not ($key.GetValue('Flags', 15) -band 8)) { Invoke-Wsl "無法把 $name 轉換成 WSL 2，原因見上方訊息。排除問題後，先執行 wsl --set-version $name 2，再$(Get-ResumeHelp $name)" @('--set-version', $name, '2') }

    $resume = "$name 已經建立。排除問題後，$(Get-ResumeHelp $name)"
    Write-Host "`n== 設定 Linux 帳號與密碼"
    # 直接執行映像首次啟動的設定程式，完成後不會停在 shell 裡。
    # 最後一題是匿名回報，在那裡中斷時帳號已經設好，所以不看結束碼，改由下一步檢查
    & wsl.exe -d $name -u root --exec /usr/lib/wsl/wsl-setup
    # 兩次密碼不同又沒有重試時，Ubuntu 仍會建立沒有密碼的帳號，之後無法使用 sudo。
    # Windows PowerShell 傳遞參數時會弄丟雙引號，這裡只用單引號。passwd 不理會 Ctrl+C，所以限制次數
    $account = 'u=$(id -nu 1000) && grep -qx default=$u /etc/wsl.conf || exit 1; ' +
        "for i in 1 2 3; do passwd -S `$u | grep -q ' P ' && exit 0; echo; echo '還沒有設定密碼，請再輸入一次'; passwd `$u; done; passwd -S `$u | grep -q ' P '"
    Invoke-Wsl "帳號設定沒有完成。已有帳號但沒有密碼時，先執行 wsl -d $name -u root passwd <帳號>。$resume" @('-d', $name, '-u', 'root', '--exec', 'bash', '-c', $account)
    # 重新啟動後，預設帳號才會生效
    Invoke-Wsl $resume @('--terminate', $name)

    Write-Host "`n== 安裝工具，需要輸入剛才設定的密碼"
    # --exec 不經過 Linux 的 shell，參數不會被多解析一次
    Invoke-Wsl $resume @('-d', $name, '--cd', '~', '--exec', 'bash', '-c', "git clone --quiet '$Repo' $Source")
    Invoke-Wsl $resume @('-d', $name, '--cd', '~', '--exec', 'bash', '-c', "OUTPOST_REPO='$Repo' $Source/lib/outpost update")

    Register-Environment $key

    $unfinished = @()
    if ($backup) {
        Write-Host "`n== 還原匯出檔"
        try { Import-Backup $name $backup } catch {
            $unfinished += "匯出檔沒有完整還原：$($_.Exception.Message)。把它放在本機磁碟，進入 $name 後執行 outpost import <匯出檔>"
        }
    }
    if ($font) {
        Write-Host "`n== 安裝字型"
        try { Install-Font } catch { $unfinished += "字型沒有安裝：$($_.Exception.Message)" }
    }

    Write-Host "`n== 重新啟動並檢查"
    Invoke-Wsl "無法重新啟動 $name。" @('--terminate', $name)
    & wsl.exe -d $name --cd '~' --exec bash -lic "$Source/tests/smoke.sh"
    if ($LASTEXITCODE -ne 0) { $unfinished += '有檢查沒有通過，見上方的 ✗' }
    if ($unfinished) { throw "工具已經安裝，但以下項目沒有完成：`n  $($unfinished -join "`n  ")" }

    Write-Host "`n完成。在 Windows Terminal 開啟 $name，或執行 wsl -d $name。" -ForegroundColor Green
    Write-Host "接著設定 git 身分：`n  git config --global user.name `"<名字>`"`n  git config --global user.email `"<email>`""
}

if (-not $env:OUTPOST_LOAD_ONLY) {
    try {
        Install-Outpost
        exit 0
    } catch {
        Write-Host "`n錯誤：$($_.Exception.Message)" -ForegroundColor Red
        exit 1
    }
}
