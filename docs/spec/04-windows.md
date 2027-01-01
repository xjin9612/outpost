# Windows 端

## .wslconfig

`%UserProfile%\.wslconfig` 由目前 Windows 使用者的所有 WSL 2 共用，不影響 WSL 1。outpost 不自動修改，提供範例 [wslconfig.example](../../windows/wslconfig.example)，桌面版可以[依電腦規格產生](12-desktop.md#wsl-設定建議)。WSL 內的 `/etc/wsl.conf` 由 `install.sh` 設定，見 [01-tools.md](01-tools.md#系統與使用者設定)。

修改後執行 `wsl --shutdown` 才會生效，這會停止所有 WSL 與 Docker Desktop。也可以從 Windows 開始功能表的「WSL Settings」修改。

| 設定 | 建議 |
|---|---|
| `memory` | 預設是實體記憶體的一半。它是唯一在 WSL 忙碌時也有效的上限，至少留 8 GB 給 Windows；16 GB 以下的電腦用預設值 |
| `processors` | 預設使用全部。Windows 忙不過來時，留 2 個給它 |
| `swap` | 用預設值，是記憶體上限的四分之一，無條件進位到整數 GB（[WslCoreConfig.cpp](https://github.com/microsoft/WSL/blob/master/src/windows/common/WslCoreConfig.cpp)） |
| `networkingMode=mirrored` | 要從 WSL 用 `127.0.0.1` 連到 Windows，或 VPN 不通時使用；需要 Windows 11 22H2 以上。從區域網路連進 WSL 還要[開放 Hyper-V 防火牆](https://learn.microsoft.com/en-us/windows/wsl/networking#mirrored-mode-networking)。WSL 內的 Docker 容器長時間傳輸時可能中斷（[#11819](https://github.com/microsoft/WSL/issues/11819)） |
| `instanceIdleTimeout=-1` | 要讓背景服務在關掉終端機後繼續執行時使用；需要 WSL 2.5.4 以上。預設約 15 秒後停止，背景服務不會讓 WSL 保持執行 |
| `autoMemoryReclaim` | 預設的 `dropCache` 在 CPU 閒置約 2 分鐘後清掉快取。`gradual` 分批清，閒置時的占用更低。不要設成 `disabled`，閒置的記憶體不會還給 Windows |
| `sparseVhd` | 不建議。它是實驗功能，有磁碟寫滿後虛擬硬碟損毀的回報（[#41837](https://github.com/microsoft/WSL/issues/41837)）；改用下面的壓縮 |
| `firewall` | 用預設值。設成 `false` 時，Windows 防火牆不會過濾 WSL 的流量；使用鏡像網路時這項設定沒有作用，一律啟用防火牆 |

### Windows 記憶體不足

在工作管理員查看 `vmmemWSL` 的用量，再到 WSL 執行 `free -h`：

- `buff/cache` 占大多數時，是檔案快取，WSL 閒置後會還給 Windows。要立刻釋放，執行 `sync; echo 3 | sudo tee /proc/sys/vm/drop_caches`。
- `used` 占大多數時，是執行中的程式，關掉程式或調低 `memory`。

## 壓縮虛擬硬碟

虛擬硬碟只會自動變大。在 WSL 刪除檔案後，空間不會還給 Windows，需要壓縮。

雙擊 `windows/compact.cmd`，選擇要壓縮的 WSL。腳本顯示佔用與實際使用的大小，確認後才執行；加上 `-Yes` 時不詢問。

| 虛擬硬碟 | 做法 |
|---|---|
| 一般 | 執行 `wsl --manage <名稱> --compact`，會停止該 WSL；其他 WSL 不受影響 |
| 稀疏（`.wslconfig` 設定 `sparseVhd=true` 後新建的） | 不能壓縮，改在 WSL 內執行 `fstrim`，不會停止該 WSL。稀疏模式有虛擬硬碟損毀的回報，桌面版會列出關閉的指令。關閉時 Windows 會重新配置已釋放的空間（[MS-FSCC](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-fscc/6a884fe5-3da1-4abb-84c4-f419d349d878)），檔案占滿原本的大小後才能壓縮，所以桌面版同時提醒先確認磁碟空間；空間不夠時不關閉，改用「釋放空間」 |

- 壓縮一般的虛擬硬碟，需要支援 `--compact` 的 WSL；沒有時提示執行 `wsl --update`。
- 壓縮後確認該 WSL 能啟動與寫入；不行時提示執行 `wsl --shutdown`。
- WSL 1 沒有虛擬硬碟，不列出。找不到虛擬硬碟的 WSL（例如所在的磁碟已移除）略過並說明。
- 每個正式版的 GitHub Release 都附 `compact.cmd` 與 `compact.ps1`，放在同一個 Windows 資料夾使用。不要從 `\\wsl.localhost` 執行，壓縮時會停止該 WSL。
- 不處理 Docker Desktop 的虛擬硬碟，它的資料由 Docker Desktop 管理。

## 一鍵安裝：outpost.cmd

雙擊 [outpost.cmd](../../windows/outpost.cmd)，依提示輸入後完成安裝。每個正式版的 GitHub Release 都附這個檔案，可以單獨下載使用。

```mermaid
flowchart TD
    A[檢查 WSL 版本] --> B[詢問名稱、安裝位置、匯出檔、字型]
    B --> C[安裝官方 Ubuntu 26.04]
    C --> D[使用者設定 Linux 帳號與密碼]
    D --> E[下載最新的正式版並執行 install.sh]
    E --> F{有匯出檔？}
    F -->|有| G[還原]
    F -->|沒有| H[重新啟動並檢查]
    G --> H
```

| 詢問 | 直接按 Enter 時 |
|---|---|
| WSL 的名稱 | `outpost`；已有同名的 WSL 時要輸入其他名稱 |
| 安裝位置 | 由 WSL 決定。指定時輸入本機磁碟上的空資料夾或新資料夾，例如 `D:\WSL\outpost` |
| 要還原的匯出檔 | 不還原 |
| Nerd Font 字型 | 不安裝 |

- 完成後在 `%LOCALAPPDATA%\outpost\environments` 建立一個檔案，[桌面版](12-desktop.md) 依它認得這個環境。
- 不影響已有的 WSL。中途失敗時保留已建立的 WSL，並說明如何繼續。
- 工具裝好後，還原、字型或檢查沒有完成時，最後列出這些項目，結束碼是 1。
- 建立後確認 WSL 已經存在；需要重新開機時，`wsl --install` 回傳成功但沒有建立（[WslClient.cpp](https://github.com/microsoft/WSL/blob/master/src/windows/common/WslClient.cpp)）。
- 使用者的預設版本是 WSL 1 時，建立後轉換成 WSL 2。
- 兩次密碼不同又沒有重試時，Ubuntu 仍會建立沒有密碼的帳號。腳本檢查密碼狀態，沒有設好就再問，最多三次。
- 匯出檔在隨身碟或網路磁碟時，先複製到 Windows 的暫存資料夾，還原後刪除。WSL 只自動掛載本機磁碟（[automount](https://learn.microsoft.com/en-us/windows/wsl/wsl-config#automount-settings)）。
- 需要從檔案總管雙擊，或在終端機視窗執行。沒有鍵盤輸入時停止，不會以預設值安裝。
- 帳號設定完成後，Ubuntu 會詢問是否提供匿名系統回報。答案由 Ubuntu 存在 Windows，之後不再詢問。
- 沒有安裝 WSL 時，提示以系統管理員身分執行 `wsl --install --no-distribution`；版本低於 2.4.4 時，提示執行 `wsl --update`。
- `%ProgramFiles%\WSL\wsl.exe` 存在時才呼叫 `wsl.exe`。沒有安裝時，Windows 內建的 `wsl.exe` 會等待按鍵，按下就開始安裝（[Rancher Desktop #7975](https://github.com/rancher-sandbox/rancher-desktop/issues/7975)）。
- 這個檔案不存在時，以 Windows 服務 `LxssManager` 或 `WSLService` 是否存在，判斷是版本太舊還是沒有安裝。
- Linux 帳號由官方映像的 `/usr/lib/wsl/wsl-setup` 建立，與第一次開啟官方 Ubuntu 時相同。

腳本是一個檔案：開頭的批次檔把整個檔案交給 Windows PowerShell 執行。批次檔部分只能用 ASCII，`.cmd` 不能有 BOM。

### 讀取 wsl.exe 的輸出

- 設定環境變數 `WSL_UTF8=1`：`wsl.exe` 預設以 UTF-16 輸出。這個變數從 WSL 0.64.0 起支援（[發行說明](https://github.com/microsoft/WSL/discussions/8641)）。
- `wsl.exe` 的訊息會隨 Windows 顯示語言改變（繁體中文顯示「WSL 版本：」），不比對文字，只取第一行的數字。

## Nerd Font

`eza --icons` 需要 Nerd Font 才能顯示圖示。字型由 Windows Terminal 顯示，所以裝在 Windows，不裝在 WSL。`outpost.cmd` 會詢問是否安裝：

| 項目 | 內容 |
|---|---|
| 字型 | CaskaydiaCove Nerd Font（Cascadia Code 的 Nerd Font 版） |
| 來源 | [Nerd Fonts](https://github.com/ryanoasis/nerd-fonts) 官方 Release 的 `CascadiaCode.zip`；版本與 SHA256 固定在 `outpost.cmd` 內 |
| 檔案 | `CaskaydiaCoveNerdFont-Regular.ttf`、`-Bold.ttf`、`-Italic.ttf`、`-BoldItalic.ttf` |
| 安裝方式 | 只裝給目前的使用者：複製到 `%LOCALAPPDATA%\Microsoft\Windows\Fonts`，並寫入 `HKCU\Software\Microsoft\Windows NT\CurrentVersion\Fonts` |
| 已安裝時 | 跳過 |
| 套用 | 在 Windows Terminal 的設定選用 CaskaydiaCove NF |

授權：Cascadia Code 採 SIL Open Font License，Nerd Fonts 的修改版沿用。repo 內不存放字型檔，安裝時從官方 Release 下載。
