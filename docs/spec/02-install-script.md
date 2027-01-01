# 安裝腳本

`scripts/install.sh` 是唯一的安裝腳本，`outpost update` 也呼叫它。在 WSL 的 Ubuntu 26.04 以一般帳號執行，需要時呼叫 `sudo`。套件清單與版本只維護在這支腳本與 `versions.env`。

## 安裝位置

| 項目 | 位置 |
|---|---|
| apt 套件、`gh`（.deb） | 系統 |
| `fnm`、`uv`、`yq`、`rclone`、`starship` 單一執行檔 | `/usr/local/bin` |
| `bat`、`fd` 連結 | `/usr/local/bin` |
| `open`、`shot`、`wcopy`、`wpaste`、`cf` 啟動指令、`outpost`、`notify`、`tg-bot`、`outpost-tmp`、`outpost-docker` | `/usr/local/lib/outpost`，在 `/usr/local/bin` 建立連結 |
| systemd 使用者單元 | `/usr/local/lib/systemd/user` |
| `outpost update` 取得的原始碼 | `~/.local/share/outpost` |
| Node.js | `~/.local/share/fnm` |
| SDKMAN、JDK、Maven | `~/.sdkman` |
| `cf` 的 npm 套件 | `~/.local/share/cf` |

### 遇到既有內容

設定檔首次修改前備份成 `<檔名>.outpost-bak`。保留既有內容時會列出項目。設定檔是軟連結時不換掉連結，內容寫入連結的目標。

| 對象 | 做法 |
|---|---|
| `~/.config/starship.toml`、`~/.config/outpost/config.toml`、`/etc/uv/uv.toml` | 已存在就保留，包括目標不存在的軟連結 |
| `/etc/gitconfig` | 只加入沒有設定過的項目 |
| `/etc/wsl.conf` | `systemd` 一律設為 `true`；已有 `initTimeout` 時保留。它是軟連結而目標不存在時停止，不修改檔案 |
| `~/.bashrc` | 只替換 `# >>> outpost >>>` 到 `# <<< outpost <<<` 之間的內容；兩個標記不成對時停止，不修改檔案 |
| `/usr/local/bin` 的 `open`、`xdg-open`、`shot`、`wcopy`、`wpaste`、`bat`、`fd`、`outpost`、`notify`、`tg-bot`、`outpost-tmp`、`outpost-docker` | 不是 outpost 建立的就保留 |
| `cf` | PATH 已有其他 `cf`（例如 Cloud Foundry CLI）時，不建立 Cloudflare 的 `cf` 指令 |
| `gh` | 比 `versions.env` 指定的版本新時保留 |
| Node.js、Java、Maven 的預設版本 | 使用者改過就保留。outpost 設定的版本記在 `~/.local/state/outpost/defaults/`，用來分辨是誰設的 |
| `outpost-tmp.timer` | 以 `systemctl --user mask` 停用時保留 |
| `/usr/local/bin` 的 `fnm`、`uv`、`uvx`、`yq`、`rclone`、`starship` | 換成 `versions.env` 指定的版本 |

## 步驟

| 步驟 | 內容 |
|---|---|
| `base` | 系統基礎、網路、壓縮、編譯、語系、`/etc/wsl.conf` |
| `cli` | 命令列工具、指令名稱連結、`open`、`shot`、`wcopy`、`wpaste` |
| `git` | gh、git-lfs、lazygit、delta、`/etc/gitconfig` |
| `python` | python3、uv、`/etc/uv/uv.toml` |
| `node` | fnm、Node.js、yarn、cf |
| `java` | SDKMAN、Temurin 8 / 17 / 21 / 25、Maven |
| `db` | postgresql-client |
| `sync` | age、rclone |
| `fonts` | fonts-noto-cjk、emoji |
| `shell` | starship、設定檔、家目錄、`.bashrc` |
| `monitor` | `outpost`、`notify`、`tg-bot`、`/tmp` 監控 |
| `docker` | Docker Engine、Buildx、Compose、`outpost-docker`，見 [01-tools.md](01-tools.md#docker) |

## 參數

| 參數 | 作用 |
|---|---|
| （無） | 執行全部步驟 |
| `--only <步驟,...>` | 只執行指定步驟，例如 `--only java` |
| `--skip <步驟,...>` | 跳過指定步驟；逗號後可以有空白 |
| `--dry-run` | 只列出會做的事 |

- 安裝 apt 套件時，不移除任何已有的套件；需要移除才能安裝時停止。
- 每個步驟可以重複執行：已安裝且版本正確時跳過。
- 每個步驟開始時輸出一行 `== <步驟>`，桌面版依這個格式顯示進度。
- 執行過的步驟在 `~/.local/state/outpost/steps/` 留下記號，包括略過的，用來分辨沒有選過與選了但不完整。
- 上次的 apt 安裝被中斷時，先執行 `dpkg --configure -a` 再繼續。
- 單一步驟失敗時停止，並列出失敗的步驟與重跑指令。重跑原本的範圍，才不會漏掉後面的步驟。

## 版本

### `versions.env`

不在 apt 的工具，版本固定在 repo 根目錄的 `versions.env`：

| 變數 | 內容 |
|---|---|
| `<工具>_VERSION`、`<工具>_SHA256` | GitHub Release 的版本與下載檔的雜湊 |
| `NODE_VERSIONS`、`NODE_DEFAULT` | 安裝的 Node.js 與預設版本 |
| `COREPACK_VERSION` | 每個 Node.js 版本都安裝的 Corepack 版本 |
| `CF_VERSION`、`CF_BEFORE` | cf 的版本；相依套件只取 `CF_BEFORE` 以前發佈的版本。只改 `CF_BEFORE` 時，已安裝的 cf 不會重裝 |
| `JAVA_VERSIONS`、`JAVA_DEFAULT` | SDKMAN 的完整識別碼，格式如 `25.0.5.1+2-tem` |
| `MAVEN_VERSION` | Maven 的版本 |

- 一律寫完整版本號，不寫主版號。fnm 與 SDKMAN 給主版號時會裝該系列當下最新的修訂版，不同時間安裝的結果會不同。
- 從 GitHub Release 下載的檔案都核對 SHA256，SHA256 與版本一起記在 `versions.env`。
- 例外：SDKMAN 的安裝腳本內嵌自身版本，每次發版內容都會變，無法固定 SHA256；經 SDKMAN 下載的 JDK、Maven 也無法由 outpost 核對雜湊。JDK 與 Maven 只固定版本號。Node.js 由 fnm 下載、Corepack 與 cf 由 npm 下載，outpost 也只固定版本號。
- apt 套件不固定版本，取安裝當天套件庫的版本，取得安全更新。

### 採用規則

只採用發佈滿 14 天的版本。新版發佈初期若有問題，通常在這段時間內被發現並撤回；這也降低供應鏈攻擊的風險。

更新流程：手動修改 `versions.env` 的版本與 SHA256，CI 的安裝測試通過後合併。[monthly.yml](../../.github/workflows/monthly.yml) 每月檢查一次，有可以更新的版本時開一個 issue 列出，都更新完後自動關閉。
