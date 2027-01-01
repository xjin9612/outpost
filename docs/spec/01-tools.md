# 安裝內容

基底是官方的 Ubuntu 26.04 LTS WSL 映像，只支援 amd64。官方映像已內建的套件也列在下表，確保精簡環境同樣裝得起來。

## 預設安裝

### apt 套件

版本取安裝當天 Ubuntu 26.04 套件庫的版本。

| 套件 | 作用 |
|---|---|
| `ca-certificates` | HTTPS 憑證 |
| `gnupg` | 驗證套件簽章、加密 |
| `lsb-release` | 查詢發行版資訊 |
| `locales` | 語系（UTF-8、中文） |
| `tzdata` | 時區資料；WSL 同步 Windows 時區時需要 |
| `less` | 分頁閱讀長輸出 |
| `man-db` | `man` 查指令說明 |
| `bash-completion` | Tab 自動補全 |
| `openssh-client` | `ssh`、`scp` |
| `iputils-ping` | `ping` |
| `iproute2` | `ip` 查網路介面 |
| `bind9-dnsutils` | `dig`、`nslookup` 查 DNS |
| `netcat-openbsd` | `nc` 測試連接埠 |
| `mtr-tiny` | 追蹤網路路由與丟包 |
| `rsync` | 同步、複製目錄 |
| `file` | 判斷檔案類型 |
| `curl` | 下載檔案、呼叫 API |
| `wget` | 下載檔案 |
| `git` | 版本控制 |
| `git-lfs` | git 管理大型檔案 |
| `zip`、`unzip` | zip 壓縮與解壓 |
| `xz-utils` | `.xz` 壓縮檔 |
| `7zip` | `7z` 指令；處理 `.7z` 等壓縮檔。解 `.rar` 需另裝 `7zip-rar` |
| `build-essential` | gcc、make；編譯 npm、pip 的原生套件 |
| `vim` | 文字編輯器 |
| `tmux` | 終端機分割、保持連線 |
| `btop` | 查看行程、CPU、記憶體、網路 |
| `tree` | 樹狀顯示目錄 |
| `ncdu` | 找出佔用空間的目錄 |
| `jq` | 處理 JSON |
| `sqlite3` | 開啟 SQLite 資料庫檔 |
| `ripgrep` | `rg` 快速搜尋檔案內容 |
| `fd-find` | 快速找檔案 |
| `bat` | 有語法上色的 `cat` |
| `eza` | `ls` 的替代，顯示圖示與 git 狀態 |
| `fzf` | 模糊搜尋；Ctrl+R 搜歷史指令 |
| `zoxide` | `z 關鍵字` 跳到常去的目錄 |
| `lazygit` | git 文字介面 |
| `git-delta` | 好讀的 git diff |
| `shellcheck` | 檢查 shell 腳本錯誤 |
| `dos2unix` | 轉換 Windows 換行 |
| `python3`、`python3-venv` | Python 與虛擬環境 |
| `postgresql-client` | `psql` |
| `bubblewrap` | Codex 與 Claude Code 在 Linux 上的沙箱依賴它 |
| `socat` | Claude Code 的沙箱依賴它（[Set up Bash sandboxing](https://code.claude.com/docs/en/sandbox-setup)） |
| `age` | 檔案加密；`outpost export` 用它加密匯出檔 |
| `poppler-utils` | `pdftotext`；讓 agent 讀 PDF |
| `opencc` | 繁簡轉換 |
| `chafa` | 在終端機顯示圖片；Windows Terminal 1.22 起支援 Sixel |
| `ffmpeg` | 影音轉檔、擷取影格 |
| `imagemagick` | 圖片轉檔、縮放、裁切；指令是 `magick` |
| `fonts-noto-cjk` | 中日韓字型，避免截圖與 PDF 變方塊 |
| `fonts-noto-color-emoji` | emoji 字型 |

### 指令名稱

Ubuntu 為避免撞名，改了兩個指令的名稱。`install.sh` 在 `/usr/local/bin` 補上原名：

| 套件 | Ubuntu 的指令 | 補上的名稱 |
|---|---|---|
| `bat` | `batcat` | `bat` |
| `fd-find` | `fdfind` | `fd` |

### 不在 apt 的工具

有固定版本的工具，版本記在 [versions.env](../../versions.env)。

| 工具 | 作用 | 來源 |
|---|---|---|
| `gh` | GitHub CLI | GitHub Release 的 `.deb`；apt 版過舊 |
| `uv` | 管理 Python 版本、虛擬環境、工具 | GitHub Release |
| `yq` | 處理 YAML（mikefarah 版） | GitHub Release；apt 的 `yq` 是另一個同名 Python 工具 |
| `rclone` | 同步 Google Drive 等雲端硬碟 | GitHub Release；apt 版過舊 |
| `starship` | 提示列 | GitHub Release；apt 版過舊，沒有 `preset` 指令 |
| fnm | Node.js 版本管理 | GitHub Release |
| Node.js | JavaScript 執行環境；各版本以 Corepack 啟用 `yarn` | fnm |
| Corepack | 依專案宣告提供 `yarn`；Node 25 起不內附 | npm |
| SDKMAN | Java、Maven 版本管理 | 官方安裝腳本 |
| Temurin 8、17、21、25 | Java；預設 25（最新 LTS） | SDKMAN |
| `cf` | Cloudflare 官方 CLI；固定用預設 Node 執行，不受專案的 Node 版本影響 | npm |
| Maven | Java 建置工具 | SDKMAN |
| `open` | 用 Windows 開啟檔案或網址（`explorer.exe` 包裝）；另建 `xdg-open` 連結並設定 `BROWSER=open`，`gh auth login` 等指令才能自動開瀏覽器 | outpost 自帶 |
| `shot` | 把 Windows 剪貼簿的圖片存到 `~/Screenshots`，印出路徑；`shot --last` 印出裡面最新的圖片。讓 WSL 裡的工具讀取 Windows 的截圖 | outpost 自帶 |
| `wcopy`、`wpaste` | 複製文字到 Windows 剪貼簿，以及印出剪貼簿的文字；換行自動轉換 | outpost 自帶 |

版本採用規則見 [02-install-script.md](02-install-script.md#版本)。

## Docker

`docker` 步驟安裝 `docker.io`、`docker-buildx`、`docker-compose-v2`，並把使用者加入 `docker` 群組。不需要時用 `--skip docker`。

- 已有 `docker-ce`、`podman-docker` 等套件，或不是由 apt 安裝的 `docker` 時跳過，不移除也不取代。
- 同一台電腦只執行一個 Docker 服務。所有 WSL 2 發行版共用同一個網路命名空間（[What is WSL 2](https://learn.microsoft.com/en-us/windows/wsl/about#what-is-wsl-2)），兩個服務會互相覆寫網路規則，也不能使用同一個連接埠。偵測到其他發行版正在執行 Docker 時，跳過這個步驟。
- 可以和 Docker Desktop 並存：它的服務在自己的網路裡。兩邊不能使用同一個連接埠，映像與容器也不共用。
- 不要在 Docker Desktop 對這個發行版啟用 WSL integration，兩邊會爭用 `docker` 指令（[Docker Desktop WSL 2 backend](https://docs.docker.com/desktop/features/wsl/)）。已經啟用時，跳過這個步驟，沿用 Docker Desktop 提供的 `docker`。
- 預設不開放 TCP。沒有 TLS 的 TCP 連接埠等同交出 root 權限（[Remote access](https://docs.docker.com/engine/daemon/remote-access/)）。

## 不收錄

| 項目 | 理由 |
|---|---|
| `wslu` | 26.04 沒有此套件；改由自帶的 `open` 取代 |
| `p7zip-full`、`dnsutils` | 26.04 的套件名稱是 `7zip`、`bind9-dnsutils` |
| `python3-pip` | 由 uv 取代 |
| Maven 3.6.x、LTS 以外的 Node | 有需要時由專案自行安裝 |
| kubectl、其他雲端 CLI | 工作專用，不是每個人都需要 |
| AI 相關工具 | 屬於 loadout |

## 系統與使用者設定

| 檔案 | 內容 |
|---|---|
| `/etc/wsl.conf` | `[boot] systemd=true`、`initTimeout=60000`（已有值時保留；等待 systemd 的毫秒數，預設 10000；逾時會缺少登入 session 與 `/run/user/<uid>`）；時區沿用預設的 `[time] useWindowsTimezone=true`，自動同步 Windows 時區（[wsl-config](https://learn.microsoft.com/en-us/windows/wsl/wsl-config)） |
| `/etc/gitconfig` | delta 作為 pager、`merge.conflictStyle=zdiff3`；不含個人身分 |
| `~/.bashrc` | 以標記區塊加入：`~/scripts` 加進 PATH、`BROWSER=open`、fzf、zoxide、starship、fnm 與依 `.nvmrc`、`.node-version` 自動切換、SDKMAN（放最後）。`~/.local/bin` 由 Ubuntu 的 `~/.profile` 加入，不重複加 |
| `~/.config/starship.toml` | 只顯示完整路徑、git 分支與狀態、指令耗時；不顯示語言版本，避免每次提示都執行 `java`、`python`；不需要 Nerd Font |
| `/etc/uv/uv.toml` | `python-preference = "only-managed"`：專案只用 uv 下載的 Python，系統的 `python3` 留給 Ubuntu。檔案已存在時保留原本的內容 |
| `~/.config/outpost/config.toml` | outpost 的設定，見 [05-config.md](05-config.md) |

語系沿用 Ubuntu 預設的 `C.UTF-8`，另以 `locale-gen` 產生 `zh_TW.UTF-8`、`en_US.UTF-8`。
