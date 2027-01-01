<p align="center">
  <img src="assets/icon/svg/outpost-256.svg" width="128" height="128" alt="outpost">
</p>

<h1 align="center">outpost</h1>

<p align="center"><a href="README.md">English</a> | 繁體中文</p>

<p align="center">
  <a href="https://github.com/xjin9612/outpost/actions/workflows/ci.yml"><img src="https://github.com/xjin9612/outpost/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/xjin9612/outpost/releases/latest"><img src="https://img.shields.io/github/v/release/xjin9612/outpost" alt="最新的正式版"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT"></a>
</p>

把乾淨的 Ubuntu 26.04 WSL 裝成完整的開發環境，可以用桌面版或腳本操作。

<p align="center">
  <img src="docs/screenshots/zh-TW.png" width="800" alt="桌面版首頁，顯示環境的版本、備份狀態與可用的操作">
</p>

需求：Windows 10 或 11、WSL 2.4.4 以上（用 `wsl --version` 查看，執行 `wsl --update` 更新）、x86_64 處理器。只支援 WSL，不支援一般的 Linux 電腦。

桌面版支援英文與繁體中文。腳本、指令的訊息與詳細文件只有繁體中文。

## 安裝

### 桌面版

從 [最新的正式版](https://github.com/xjin9612/outpost/releases/latest) 下載 `outpost-setup.exe`，安裝後按「建立環境」。更新、備份、還原、把整個環境搬到另一台電腦、壓縮、清理 Docker、刪除環境與產生 `.wslconfig` 也在裡面，見 [桌面版](docs/spec/12-desktop.md)。

安裝程式沒有數位簽章，Windows SmartScreen 會顯示警告；按「其他資訊」再按「仍要執行」。

### 一鍵安裝

不想安裝程式時，從 [最新的正式版](https://github.com/xjin9612/outpost/releases/latest) 下載 `outpost.cmd`，雙擊後依提示輸入。名稱與安裝位置都可以自己決定，不影響已有的 WSL。

### 手動安裝

1. 在 PowerShell 建立新的 WSL，依提示設定帳號與密碼：

   ```powershell
   wsl --install Ubuntu-26.04 --name outpost
   ```

   要裝到其他磁碟時，在後面加上位置，例如 `--location D:\WSL\outpost`。

2. 在新的 WSL 執行，過程會要求輸入密碼：

   ```bash
   git clone https://github.com/xjin9612/outpost.git ~/.local/share/outpost
   ~/.local/share/outpost/lib/outpost update
   ```

3. 在 PowerShell 執行 `wsl --terminate outpost`，再重開終端機。

提示列不需要特殊字型。`eza --icons` 的圖示需要 Nerd Font：一鍵安裝時可以選擇安裝，再到 Windows Terminal 選用它。

## 內容

| 類別 | 工具 |
|---|---|
| Node.js | fnm、Node 26（預設）與 24、yarn |
| Java | SDKMAN、Temurin 8／17／21／25（預設）、Maven |
| Python | Python 3、uv |
| 雲端 | cf（Cloudflare） |
| git | git、git-lfs、gh、lazygit、delta |
| 命令列 | ripgrep、fd、bat、eza、fzf、zoxide、btop、jq、yq、tmux、starship 等 |
| 容器 | Docker Engine、Buildx、Compose |
| 影音與圖片 | ffmpeg、ImageMagick、chafa |

完整清單見 [安裝內容](docs/spec/01-tools.md)，不在 apt 的工具版本記在 [versions.env](versions.env)，apt 套件取安裝當天的版本。

## 使用

| 指令 | 作用 |
|---|---|
| `outpost update` | 更新到最新的正式版 |
| `outpost update --only node,java` | 更新，並只執行指定步驟；`--skip` 是跳過指定步驟，`--dry-run` 是只列出會做的事 |
| `outpost export` | 把個人設定匯出成加密檔；加上 `--with-ssh` 時包含 `~/.ssh` |
| `outpost import <檔案>` | 從匯出檔還原 |
| `outpost import-ssh` | 從 Windows 複製 SSH 金鑰，並設定正確的權限 |
| `outpost-tmp status` | 查看 `/tmp` 用量 |
| `outpost-tmp clean` | 列出 `/tmp` 裡超過 24 小時沒用的項目，確認後刪除；完整條件見 [/tmp 監控](docs/spec/05-config.md#tmp-監控) |
| `outpost-docker status` | 查看 Docker 的 image、volume 與建置快取占用 |
| `outpost-docker clean` | 清理沒有標籤的 image、建置快取與匿名 volume，確認後刪除；見 [清理 Docker](docs/spec/05-config.md#清理-docker) |
| `notify <標題> [內容]` | 跳 Windows 通知；離開電腦時另外發 Telegram |
| `shot` | 把 Windows 剪貼簿的截圖存成檔案並印出路徑，可以貼給 WSL 裡的 AI 工具；`shot --last` 印出最新一張的路徑 |
| `<指令> \| wcopy`、`wpaste` | 複製文字到 Windows 剪貼簿，以及印出剪貼簿的文字 |
| `tg-bot setup outpost` | 設定 Telegram 機器人（選用） |

- Python 專案用 `uv venv`、`uv add`、`uv run`。uv 只用自己下載的 Python，不碰系統的 `python3`；已有 `/etc/uv/uv.toml` 時沿用原本的設定。
- Docker 可以和 Docker Desktop 並存，但不要在 Docker Desktop 對 outpost 啟用 WSL integration。
- 匯出範圍在 `~/.config/outpost/config.toml` 的 `[backup]` 設定，說明見 [更新與備份](docs/spec/11-update-backup.md)。
- `/tmp` 過大時會自動通知。門檻、目錄與通知方式在 `~/.config/outpost/config.toml`，說明見 [設定檔](docs/spec/05-config.md)。
- 安裝可以重複執行，已完成的項目會跳過。
- 已有的設定與同名指令大多會保留，例外是啟用 systemd，以及固定版本的 `fnm`、`uv`、`uvx`、`yq`、`rclone`、`starship`。完整規則見 [遇到既有內容](docs/spec/02-install-script.md#遇到既有內容)。
- 第一次修改設定檔前，備份成 `<檔名>.outpost-bak`。
- `~/.bashrc` 只管理 `# >>> outpost >>>` 到 `# <<< outpost <<<` 之間的內容，自己的設定寫在區塊外。

## Windows 端

| 檔案 | 用途 |
|---|---|
| [windows/outpost.cmd](windows/outpost.cmd) | 一鍵安裝 |
| [windows/compact.cmd](windows/compact.cmd) | 壓縮 WSL 的虛擬硬碟，把空間還給 Windows。從 [Releases](https://github.com/xjin9612/outpost/releases) 下載 `compact.cmd` 與 `compact.ps1`，放在同一個資料夾後雙擊 `compact.cmd` |
| [windows/wslconfig.example](windows/wslconfig.example) | `.wslconfig` 範例：記憶體與 CPU 上限、網路模式、背景服務。桌面版可以依電腦規格產生一份 |

`install.sh` 會設定 WSL 內的 `/etc/wsl.conf`，不會修改 Windows 的 `.wslconfig`。

## 目錄

| 目錄 | 內容 |
|---|---|
| `scripts/` | `install.sh` 與各安裝步驟 |
| `lib/` | 安裝到系統的指令：`outpost`、`notify`、`tg-bot`、`outpost-tmp`、`outpost-docker`、`open`、`shot`、`wcopy`、`wpaste`、`cf` |
| `config/` | 安裝的設定檔 |
| `windows/` | 在 Windows 執行的腳本與範例 |
| `desktop/` | 桌面版 |
| `tests/` | 安裝測試、單元測試、冒煙測試 |
| `docs/` | 規格與 IDE 設定 |

修改這個 repo 前先讀 [AGENTS.md](AGENTS.md)。

## 測試

需要 Docker：

```bash
tests/run.sh
```

單元測試不需要 Docker：`tests/test_tools.py`。Windows 腳本的測試在 Windows PowerShell 執行：`tests/test_windows.ps1`。桌面版的測試見 [開發](docs/spec/12-desktop.md#開發)。檢查已安裝的環境用 `outpost status`。

## 安全性

回報漏洞的方式見 [SECURITY.md](SECURITY.md)。

## 授權

[MIT](LICENSE)
