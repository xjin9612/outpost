# 更新與備份

指令是 `outpost`，由 `monitor` 步驟安裝。

## 更新

`outpost update` 更新到最新的正式版，再執行該版本的 `install.sh`。`--only`、`--skip`、`--dry-run` 交給 `install.sh`，例如 `outpost update --skip docker`。

有不認得的選項，或選項缺少值時，不取得新版就停止。步驟名稱由新版的 `install.sh` 檢查。

- 正式版是 `v主版.次版.修訂` 格式的 git tag，取版本號最大的。`v1.0.0-rc1` 這類預覽版不採用。有同名的分支時，採用 tag。
- 目前的版本比最新的正式版新時停止，不降版。`v1.0.0-rc1` 視為比 `v1.0.0` 舊。
- 加上 `--to <版本>` 時，最新的正式版是該版本才更新；不同或已經沒有正式版時，不修改任何東西，結束碼是 3。上次已經取得該版本但沒有裝完時，不連線到 git 來源，以本機的內容繼續安裝。
- 除了上述的繼續安裝，更新時都會核對標籤。遠端與本機的同名標籤指向不同的 commit 時停止，不採用任何一邊。`--check` 在版本號相同時不核對 commit；不同時會取得遠端的標籤來比較變更內容，標籤衝突時同樣停止。
- 原始碼放在 `~/.local/share/outpost`，不存在時自動 clone，取出完整的檔案後才放到這個位置。裡面有自行修改的檔案時停止，不覆蓋。
- 加上 `--dry-run` 時，把遠端的版本取到暫存目錄後只列出會做的事，不核對本機的標籤；同時加上 `--to` 時也一樣。不更動 `~/.local/share/outpost`。
- 已是最新版時仍會執行 `install.sh`，補齊缺少的項目。
- apt 套件不在更新範圍，用 `sudo apt upgrade` 更新。
- 環境變數 `OUTPOST_REPO` 可指定其他 git 來源，供測試與 fork 使用。

## 匯出

`outpost export [檔案] [--with-ssh]` 把個人設定匯出成一個加密檔。沒有指定檔案時，存成 `~/Downloads/outpost-<日期>-<時間>.tar.gz.age`；`~/Downloads` 不存在時存在家目錄。

範圍由 [設定檔](05-config.md) 的 `[backup]` 決定：

```toml
[backup]
include = ["~/.config/outpost", "~/.gitconfig", "~/scripts", "~/notes"]
exclude = ["node_modules", "target", "*.log"]
```

- `include` 是要匯出的檔案與目錄，只能在家目錄內。項目本身是連結時，匯出連到的實際內容；目錄裡面的連結照原樣匯出。同時列出目錄與其中連結底下的項目時停止，並提示改列實際的位置。
- `exclude` 是檔案或目錄的名稱，任何一層符合就排除。匯出後列出排除了哪些。直接寫在 `include` 的項目一定匯出，不受 `exclude` 影響；同時列出上層目錄時也一樣。
- 預設排除可以重新產生的內容，例如 `node_modules`、`target`、`.venv`。`dist`、`build` 有時是原始碼目錄，不在預設清單。
- `~/.ssh` 只有加上 `--with-ssh` 才匯出。沒有加時，`include` 裡位於 `~/.ssh`、或連結的途中經過它的項目都略過並列出。
- `--include <路徑>`、`--exclude <名稱>` 可重複使用，這一次取代設定檔的清單；給空字串表示清單是空的。
- 以 [age](https://github.com/FiloSottile/age) 的密碼模式加密。忘記密碼就無法還原。
- 先寫到暫存檔，完整寫好才換成正式檔名。中途失敗時，同名的舊匯出檔不受影響。輸出位置在匯出範圍內時，不包含輸出檔本身；輸出檔已存在，而且 `include` 直接列出它時停止。匯出期間同名檔案出現、被換掉或改過時停止，不取代它。

## 匯入

`outpost import <檔案>` 還原到家目錄。

1. 解密並驗證整個檔案。密碼錯誤、檔案損壞，或解開時會寫到暫存目錄以外時，不修改任何檔案。
2. 列出會取代的檔案，確認後才寫入。內容相同的檔案不處理。
3. 逐一放入檔案。被取代的檔案先複製到 `~/.local/state/outpost/replaced-<日期>-<時間>/`，再換上新的內容。
4. 刪除解密後的暫存內容。取消、失敗或關閉終端機時也會刪除；被強制結束而留下的，下次匯入時刪除；以標記檔確認是 `outpost import` 建立的，其他檔案不動。

中途失敗時，還沒處理的檔案維持原樣，並顯示被取代的檔案在哪裡。重新執行會從中斷的地方繼續。

同一個路徑，現有的是目錄、匯出檔裡是檔案時（或相反），略過該項目並列出。以下情況也略過：

- 上層目錄是失效的連結。
- 上層的連結指向家目錄外，例如 `~/scripts` 連到 `/mnt/<磁碟>/scripts`。列出實際位置，需要時自己複製。

比對檔案時看內容與可否執行。其他權限依各電腦的設定，不算差異。只有空目錄時也會建立；那個位置已有檔案時略過並列出。

| 選項 | 作用 |
|---|---|
| `--list` | 只以 JSON 列出會新增、取代與略過的項目，不寫入。`id` 代表這次的變更，包括匯出檔與現有檔案的內容、類型與可否執行 |
| `--plan <id>` | 變更和 `--list` 列出的相同時才還原，不詢問；不同時不修改任何檔案，結束碼是 3。最後以 JSON 輸出實際的數量與原檔保留的位置；沒有可以還原的項目時也會輸出 |
| `--yes` | 不詢問，直接還原；略過的規則不變 |

## 複製 Windows 的 SSH 金鑰

`outpost import-ssh [目錄]` 把 Windows 的 `.ssh` 複製到 `~/.ssh`，預設來源是 `~/win/.ssh`。

- 列出檔案，確認後才複製；加上 `--yes` 時不詢問。
- `~/.ssh` 或裡面的目錄連到家目錄外時，略過並列出，結束碼是 1。已存在的檔案一律保留。
- 私鑰與 `config` 的權限設為 600，`.pub` 設為 644。
- 換行由 CRLF 轉成 LF。`config` 裡有 Windows 路徑時提醒修改。
- 不複製 `authorized_keys`，它決定誰能登入這台機器。

## 以 JSON 輸出

供 [桌面版](12-desktop.md) 與其他程式使用：

| 指令 | 內容 |
|---|---|
| `outpost status` | 目前版本、各步驟的狀態、實際安裝的版本、備份設定。狀態是 `complete`、`missing` 或 `skipped`，由 `install.sh --dry-run` 有沒有要做的事判斷；`selected` 表示執行過這個步驟；由使用者或 Docker Desktop 提供的工具不算 |
| `outpost update --check` | 目前與最新的版本，以及有變動的步驟，包括會重新安裝的指令與設定檔 |

## 發佈正式版

1. 在 [CHANGELOG.md](../../CHANGELOG.md) 把 `Unreleased` 的內容移到 `## [主版.次版.修訂] - YYYY-MM-DD`，合併後確認 `main` 的 CI 通過。內容以英文撰寫，也是 GitHub Release 的說明。
2. 在 GitHub 的 Actions 頁面對 `main` 手動執行 Release，只建置安裝程式，不發佈。下載產物中的 `outpost-setup.exe`，確認可以安裝與開啟；它的版本是 `0.0.0`。
3. 建立並推送 `v主版.次版.修訂` 格式的 tag。推送後，`outpost update` 立刻就能取得該版本。
4. [release.yml](../../.github/workflows/release.yml) 再跑一次 CI，通過後以該版的變更紀錄建立 GitHub Release，附上 `outpost-setup.exe`、`outpost.cmd`、`compact.cmd`、`compact.ps1`。

已發佈的 tag 不移動，有問題時發佈新的版本。
