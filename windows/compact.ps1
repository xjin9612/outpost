# 壓縮 WSL 的虛擬硬碟，把刪除檔案後空出來的空間還給 Windows。
#   compact.ps1                 選擇要壓縮的 WSL
#   compact.ps1 -Distro <名稱>  指定名稱
#   compact.ps1 -Yes            不詢問，直接壓縮
param([string]$Distro, [switch]$Yes)

$ErrorActionPreference = 'Stop'
$env:WSL_UTF8 = '1'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

function Format-Size([long]$Bytes) { '{0:N1} GB' -f ($Bytes / 1GB) }

function Get-Distros {
    Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Lxss' | ForEach-Object {
        $name = $_.GetValue('DistributionName')
        # Docker Desktop 的資料在另一個虛擬硬碟，由它自己管理
        # Flags 的第 4 個位元表示 WSL 2；WSL 1 沒有虛擬硬碟
        if ($name -and $name -notlike 'docker-desktop*' -and ($_.GetValue('Flags', 15) -band 8)) {
            $file = $_.GetValue('VhdFileName', 'ext4.vhdx')
            # Join-Path 遇到不存在的磁碟會丟出例外
            $path = [IO.Path]::Combine(($_.GetValue('BasePath') -replace '^\\\\\?\\', ''), $file)
            $disk = Get-Item -LiteralPath $path -ErrorAction SilentlyContinue
            if ($disk) {
                [pscustomobject]@{ Name = $name; Path = $path; Size = $disk.Length }
            } else {
                Write-Host "略過 ${name}：找不到虛擬硬碟 $path"
            }
        }
    }
}

function Select-Distro($Distros) {
    if ($Distro) {
        $found = $Distros | Where-Object Name -eq $Distro
        if (-not $found) { throw "找不到 $Distro。可用：$($Distros.Name -join '、')" }
        return $found
    }
    if ($Distros.Count -eq 1) { return $Distros[0] }
    for ($i = 0; $i -lt $Distros.Count; $i++) {
        Write-Host ('  {0}. {1}（{2}）' -f ($i + 1), $Distros[$i].Name, (Format-Size $Distros[$i].Size))
    }
    $choice = 0
    if (-not [int]::TryParse((Read-Host '要壓縮哪一個？輸入編號'), [ref]$choice) -or $choice -lt 1 -or $choice -gt $Distros.Count) {
        throw '無效的編號'
    }
    $Distros[$choice - 1]
}

try {
    $distros = @(Get-Distros)
    if (-not $distros) { throw '沒有可以壓縮的 WSL' }
    $target = Select-Distro $distros

    $sparse = [bool]((Get-Item -LiteralPath $target.Path).Attributes -band [IO.FileAttributes]::SparseFile)
    if (-not $sparse -and -not ((& wsl.exe --help | Out-String) -match '--compact')) {
        throw '這個版本的 WSL 沒有壓縮功能，請先執行 wsl --update'
    }

    $used = [long]((& wsl.exe -d $target.Name -u root -- df -B1 --output=used /) | Select-Object -Last 1)
    Write-Host "$($target.Name)：佔用 Windows $(Format-Size $target.Size)，實際使用 $(Format-Size $used)"
    if (-not $Yes) {
        if ($sparse) {
            Write-Host '虛擬硬碟是稀疏模式，會執行 fstrim 釋放空間，執行中的程式不受影響。'
        } else {
            Write-Host "壓縮會先停止 $($target.Name)，裡面執行中的程式都會中斷。請先存檔。"
        }
        if ((Read-Host '開始？[y/N]') -notin 'y', 'yes') { Write-Host '已取消'; exit 0 }
    }
    if ($sparse) {
        & wsl.exe -d $target.Name -u root -- fstrim -v /
        exit $LASTEXITCODE
    }
    & wsl.exe --manage $target.Name --compact
    if ($LASTEXITCODE -ne 0) { throw '壓縮失敗。請關閉 Docker Desktop 與開啟中的 WSL 視窗後再試一次' }

    $after = (Get-Item -LiteralPath $target.Path).Length
    Write-Host "完成：$(Format-Size $target.Size) → $(Format-Size $after)，釋放 $(Format-Size ($target.Size - $after))"

    & wsl.exe -d $target.Name -u root --exec test -w /
    if ($LASTEXITCODE -ne 0) {
        throw "已經壓縮，但 $($target.Name) 無法啟動或寫入。請執行 wsl --shutdown，再重新開啟。這會停止所有 WSL 與 Docker Desktop"
    }
} catch {
    Write-Host "錯誤：$($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
