# 設定檔、通知與監控

## 設定檔

`~/.config/outpost/config.toml`。沒寫的項目用預設值；不認得的項目或不正確的值，會讓指令停止並指出是哪一項。

| 設定 | 預設 | 作用 |
|---|---|---|
| `dirs.create` | `~/projects`、`~/scripts` | `shell` 步驟建立的目錄，以 `/` 或 `~/` 開頭；不需要時設為 `[]` |
| `dirs.windows_links` | `true` | 建立 `~/win`、`~/Downloads`、`~/Screenshots`，連到 Windows 的家目錄、下載與截圖資料夾 |
| `notify.telegram_profile` | `outpost` | 使用的 Telegram 機器人名稱；想和其他程式共用機器人時改成它的名稱 |
| `notify.idle_minutes` | `5` | 閒置幾分鐘視為離開，要大於 0 |
| `monitor.tmp.max_percent` | `50` | `/tmp` 佔可用空間的百分比門檻，大於 0、最多 100 |
| `backup.include` | outpost 與 Telegram 的設定、`~/.gitconfig`、`~/scripts` | `outpost export` 匯出的檔案與目錄，以 `~/` 開頭 |
| `backup.exclude` | `node_modules`、`target` 等 | 不匯出的檔案或目錄名稱，可用 `*`、`?`；設定後取代整份預設清單 |

完整的預設值見 [config.toml](../../config/config.toml)。備份的行為見 [11-update-backup.md](11-update-backup.md)。

`backup.include` 不接受整個家目錄，也不接受 `.`、`..` 與連續的 `/`。

設定檔不放祕密。Telegram 的 token 由 `tg-bot setup <名稱>` 寫入 `~/.config/tg-bots/<名稱>.env`，權限 600。

## notify

`notify <標題> [內容]` 供其他程式發通知：

```mermaid
flowchart TD
    A[notify] --> B[跳 Windows 通知]
    B --> C{螢幕鎖定、閒置過久，或通知失敗？}
    C -->|否| D[結束]
    C -->|是| E{有 Telegram 設定？}
    E -->|否| D
    E -->|是| F[發 Telegram]
```

- 查不到閒置狀態時，視為已離開。
- 一個管道都沒送達時回傳 1。
- 通知由 Windows PowerShell 送出，systemd 使用者服務也能呼叫。

## /tmp 監控

比例的算法是 `/tmp 大小 ÷（/tmp 大小 + 剩餘可用空間）`，門檻隨電腦的空間調整。例如 `/tmp` 與剩餘空間合計 100 GB、門檻 50% 時，`/tmp` 達到 50 GB 才通知。

剩餘可用空間：

- `/tmp` 在硬碟時，取 WSL 內與虛擬硬碟所在 Windows 磁碟兩者較小的值。虛擬硬碟標示的容量預設是 1 TB，常大於 Windows 磁碟真正剩下的空間。查不到 Windows 磁碟時，只用 WSL 內的值。
- `/tmp` 在記憶體（tmpfs）時，取 tmpfs 的剩餘空間。Ubuntu 26.04 的 systemd 預設使用 tmpfs。

只看大小，不看檔案數。同一個檔案有多個硬連結時只算一次。檔案過多拖慢開機的情況，由 `/etc/wsl.conf` 的 `initTimeout` 處理。

- `outpost-tmp.timer` 每 30 分鐘執行 `outpost-tmp check`，達到門檻就呼叫 `notify`，內容列出最大的 3 個檔案或目錄。
- 持續超過門檻時，24 小時提醒一次；降到門檻以下後重新計算。
- 停用監控：`systemctl --user mask --now outpost-tmp.timer`，之後更新也不會重新啟用。恢復：把 `mask` 換成 `unmask`，再執行 `outpost update --only monitor`。
- 不自動刪除。`outpost-tmp clean [小時]` 列出同時符合以下條件的項目，確認後才刪除：
  - 整個目錄的擁有者都是自己。裡面有其他帳號的檔案時不列出，例如容器以 root 寫入的檔案。
  - 整個目錄超過 24 小時（或指定時數）沒有讀寫。以 `relatime` 掛載時再加 24 小時，因為一天內重複讀取不會更新讀取時間（[mount(8)](https://man7.org/linux/man-pages/man8/mount.8.html)）。
  - 沒有行程正在使用。看不到其他帳號的行程開啟的檔案，例如把 `/tmp/<目錄>` 掛進容器時；確認前先看一次清單。
  - 整個目錄都讀得到，裡面沒有掛載點。
- 確認後，刪除每一項前再檢查一次；列出清單後有異動或開始被使用的項目，略過並說明。
- 只刪除最後一次檢查時看到、而且沒有再變動的檔案。之後新增或改寫的檔案，連同所在目錄保留。核對與刪除之間仍有極短的時間差，清理時不要同時寫入這些檔案。

## 清理 Docker

`outpost-docker` 列出 Docker 占用的空間並清理。Docker Desktop 提供的 `docker` 也能使用。桌面版的「清理 Docker」使用同一個指令。

| 指令 | 作用 |
|---|---|
| `outpost-docker status` | 各類占用，以及最大的項目 |
| `outpost-docker clean` | 列出沒有標籤的 image、建置快取與匿名 volume，確認後刪除 |
| `outpost-docker clean --all` | 另外包含沒有容器使用的 image，之後要用時得重新下載或建置 |
| `outpost-docker list` | 以 JSON 列出可以清理的項目，供其他程式使用 |
| `outpost-docker remove <key>...` | 刪除 `list` 列出的項目，不詢問；最後以 JSON 輸出刪除、失敗的數量與釋放的大小（已刪除項目的加總） |

- 不刪除容器與具名 volume。匿名 volume 依 Docker 建立時加上的 `com.docker.volume.anonymous` 標記判斷，沒有標記的一律保留。停止的容器也算使用中，它的 image 與 volume 不會列出。
- 匿名 volume 另外詢問一次。裡面可能有資料庫等資料，刪除後無法復原。
- 每一項刪除前都再核對一次。標籤有變動、同名的 volume 已換成另一個、或開始被容器使用的項目不刪除，並列出原因。
- image 的大小只算它獨有的部分，和其他 image 共用的部分不計入。同一個 image 的標籤列在同一項，一起移除。
- Docker Desktop 的內容由 Windows 與所有 WSL 共用，在任何一個 WSL 清理都會影響其他環境。
- 清理後，虛擬硬碟的檔案不會變小。Docker 裝在 WSL 內時，再壓縮該 WSL 的虛擬硬碟，見 [04-windows.md](04-windows.md#壓縮虛擬硬碟)。Docker Desktop 的虛擬硬碟由它自己管理，outpost 不處理。
