# outpost 規格

把官方的 Ubuntu 26.04 WSL 裝成完整的開發環境，可以用腳本或桌面版操作。

技術棧：bash、Python 標準函式庫、PowerShell；桌面版另用 Rust（Tauri）與 TypeScript。授權：MIT。repo 公開。

## 文件索引

| 檔案 | 內容 |
|---|---|
| [01-tools.md](01-tools.md) | 收錄清單、作用、系統設定 |
| [02-install-script.md](02-install-script.md) | 安裝腳本：步驟、參數、版本 |
| [03-first-boot.md](03-first-boot.md) | 安裝後：家目錄、後續步驟 |
| [04-windows.md](04-windows.md) | Windows 端：`.wslconfig`、壓縮虛擬硬碟、一鍵安裝、字型 |
| [05-config.md](05-config.md) | 設定檔、通知、`/tmp` 監控、清理 Docker |
| [06-kitbag.md](06-kitbag.md) | 與 kitbag 的分工 |
| [07-testing.md](07-testing.md) | 測試 |
| [08-risks.md](08-risks.md) | 已知風險 |
| [09-roadmap.md](09-roadmap.md) | 待確認事項 |
| [10-brand.md](10-brand.md) | 命名與圖示 |
| [11-update-backup.md](11-update-backup.md) | `outpost update`、`export`、`import`、`import-ssh`；發佈正式版 |
| [12-desktop.md](12-desktop.md) | 桌面版 |
| [wsl-ide-setup.md](../wsl-ide-setup.md) | 專案放在 WSL 時的 IDE 設定 |

## 收錄原則

- 優先收「必要、不大、實用」的工具；不需要的步驟用 `--skip` 跳過。
- 給公司、家裡、朋友共用：不放個人資料，不放特定公司或特定工作的工具。

## 更新

| 情況 | 做法 |
|---|---|
| 更新工具版本 | 執行 `outpost update`，資料不受影響 |
| 換 Ubuntu 大版本 | 另裝一個新的發行版並存，用 `outpost export`、`outpost import` 搬設定，確認後再移除舊的 |

## 非目標

| 不做 | 理由 |
|---|---|
| 發佈自製的 WSL 映像 | 修改過的 Ubuntu 以 Ubuntu 商標散布需要核准（[IP policy](https://canonical.com/legal/intellectual-property-policy)）；映像還需要定期重建 |
| 一般的 Linux 電腦 | 開啟檔案、通知等功能由 Windows 處理。`install.sh` 在 WSL 以外的環境停止 |
| AI CLI、skill、Claude Code 設定 | 屬於 loadout |
| 個人資料（帳號名稱、ssh 金鑰、git 身分） | repo 公開 |
| 公司網路設定（CA 憑證、proxy、內部套件庫） | 各公司不同 |
| 工作專用工具（kubectl 等） | 不是每個人都需要 |
| Windows 端軟體（Windows Terminal 等） | 屬於 kitbag；Nerd Font 例外，見 [04-windows.md](04-windows.md#nerd-font) |

## 與其他 repo 的關係

kitbag 與 loadout 是同系列的 repo，尚未公開；outpost 可以單獨使用。

```mermaid
flowchart LR
    K[kitbag] -->|安裝 WSL 與 Windows 軟體| W[Windows]
    W -->|官方 Ubuntu 加 install.sh| D[outpost 發行版]
    D -->|提供 git curl jq python3 rclone fnm sdkman notify| L[loadout]
```
