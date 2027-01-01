# 用真正的安裝程式確認 Ubuntu 映像檔何時刪除。會安裝並移除桌面版，只在 CI 執行。
param([Parameter(Mandatory)][string]$Installer)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
if (-not $env:CI) { throw '會移除這台電腦的桌面版，只能在 CI 執行' }

$app = Join-Path $env:LOCALAPPDATA 'outpost'
$images = Join-Path $app 'images'
$uninstaller = Join-Path $app 'uninstall.exe'
$program = Join-Path $app 'outpost-desktop.exe'
$script:failed = 0

function Check([string]$Name, [bool]$Passed) {
    if ($Passed) { Write-Host "   ✓ $Name" } else { Write-Host "   ✗ $Name" -ForegroundColor Red; $script:failed++ }
}
function Install {
    Start-Process $Installer '/S' -Wait
    if (-not (Test-Path $uninstaller) -or -not (Test-Path $program)) { throw '沒有安裝成功' }
}
function Uninstall([string]$Arguments) {
    Start-Process $uninstaller $Arguments -Wait
    # 使用者自己移除時，它複製到暫存資料夾執行，原本的程序會先結束；以 _?= 執行時，它留在原本的位置
    $last = if ($Arguments -match '_\?=') { $program } else { $uninstaller }
    for ($i = 0; $i -lt 60 -and (Test-Path $last); $i++) { Start-Sleep 1 }
    if (Test-Path $program) { throw '沒有移除成功' }
    Start-Sleep 2
}
function New-Images {
    New-Item -ItemType Directory -Force $images | Out-Null
    'a.wsl', 'b.part' | ForEach-Object { Set-Content "$images\$_" 'x' }
}

Install
New-Images
# 安裝新版時，安裝程式以這個方式移除舊版
Uninstall "/S _?=$app"
Check '安裝新版之前的移除保留映像檔' ((Test-Path "$images\a.wsl") -and (Test-Path "$images\b.part"))

Install
New-Images
New-Item -ItemType Directory "$images\mine" | Out-Null
Set-Content "$images\mine\ext4.vhdx" 'x'
Uninstall '/S'
Check '移除時刪除映像檔' (-not (Test-Path "$images\a.wsl") -and -not (Test-Path "$images\b.part"))
Check '移除時保留資料夾裡的其他檔案' (Test-Path "$images\mine\ext4.vhdx")

Remove-Item -Recurse -Force "$images\mine"
Install
New-Images
Uninstall '/S'
Check '沒有其他檔案時刪除資料夾' (-not (Test-Path $images))

if ($script:failed) { Write-Host "$($script:failed) 項失敗" -ForegroundColor Red; exit 1 }
Write-Host '全部通過'
