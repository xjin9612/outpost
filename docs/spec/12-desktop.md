# 桌面版

在 Windows 用視窗操作 outpost：建立、更新、備份、還原、搬移、壓縮、清理 Docker、刪除環境、產生 WSL 設定，以及查看歷史紀錄。定位是開發環境安裝器，不是 WSL 管理工具。

## 功能

| 畫面 | 內容 |
|---|---|
| 首頁 | outpost 建立的環境：版本、占用空間、上次備份，以及對應的更新、壓縮、備份 |
| 建立 | 分四步：名稱與帳號、工具、選填項目、確認。也可以[從搬移檔建立](#搬移整個環境) |
| 進度 | 各步驟的狀態、已完成的步數與這次的紀錄。進度條依步數前進，不顯示百分比與剩餘時間，因為各步驟耗時差異大，無法準確預估。下載 Ubuntu 時另外顯示已下載的大小與百分比，進度條在第一步之內跟著前進 |
| 環境詳細資料 | 各步驟是否完整與實際版本。選過但不完整、或查不到版本的項目以提示色標示；可以單獨補裝，或檢查並修復：重跑該步驟，補上缺少或版本不符的項目 |
| 備份與還原 | 選擇目錄與排除名稱；還原前列出會新增、取代與略過的檔案。確認前檔案有變動時不還原，重新列出讓使用者確認。備份完成時列出略過的項目。「搬移」分頁匯出[整個環境](#搬移整個環境) |
| 清理 Docker | 分四類列出可以清理的項目，勾選後逐項列出，確認才刪除；沒有標籤的 image 與建置快取預先勾選。清理的規則見 [05-config.md](05-config.md#清理-docker) |
| 歷史紀錄 | 程式本身與每次操作的紀錄。從進度畫面進去時，直接打開這次的紀錄 |
| 刪除環境 | 從首頁刪除整個 WSL，包括安裝到一半的。先列出位置、占用空間與上次備份，輸入環境名稱才執行 `wsl --unregister`，無法復原。同名但已經換成另一個 WSL 時不刪除。虛擬硬碟被其他程式占用時，WSL 刪不掉檔案仍回報成功（[LxssUserSession.cpp](https://github.com/microsoft/WSL/blob/master/src/windows/service/exe/LxssUserSession.cpp)），所以刪除後檢查檔案，還在就列出位置 |
| 設定 | 語言、淺色或深色、[Ubuntu 映像檔](#ubuntu-映像檔)占用的空間、程式版本；較新的正式版附上安裝程式後，設定按鈕出現紅點，並可以在這裡開啟它的下載頁；開啟程式、打開設定，以及從環境的操作頁按返回鍵回到首頁時檢查，查到的結果保留一小時。程式不會自動更新 |
| WSL 設定建議 | 從設定開啟。依這台電腦的規格與用法，產生附註釋的 `.wslconfig`，見[下方](#wsl-設定建議) |

不做的項目：管理其他 WSL、選擇工具版本、儲存密碼、安裝 AI 工具。

## 架構

```mermaid
flowchart TD
    U[TypeScript 介面] -->|命令| R[Rust]
    R -->|事件：進度、紀錄| U
    R -->|wsl.exe| L[outpost 與 install.sh]
    R -->|Windows API| W[字型安裝]
```

- 不顯示 WebView2 的右鍵選單，也停用 `F5`、`Ctrl+R`、`Ctrl+P`，因為重新整理會清掉輸入到一半的內容。
- 以 [Tauri](https://v2.tauri.app/) 建置。介面是原生 TypeScript 與 curiobox 元件，不用前端框架，也不打包。
- 安裝、更新、備份與還原由 WSL 內的 `outpost` 執行，和指令列相同。桌面版從 `== <步驟>` 判斷進度，以 `outpost status` 判斷是否完整。
- 字型安裝與壓縮由 Rust 執行，做法與 `outpost.cmd`、`compact.ps1` 相同，字型的版本與雜湊直接讀取 `outpost.cmd`。不在背景執行 PowerShell 腳本，防毒軟體會把這種行為判定為惡意程式。
- 建立 WSL 與帳號由 Rust 執行，不經過官方的 `wsl-setup`，因為它只能以鍵盤操作。第一次開啟終端機時，Ubuntu 會詢問是否提供匿名系統回報。

### 密碼

- 只在這次操作期間留在記憶體，不寫入檔案與紀錄。操作失敗時保留到離開進度畫面，供重試使用。
- 從標準輸入傳給 WSL，不出現在指令列。
- `sudo` 與 `age` 只從終端機讀密碼。桌面版在 WSL 內以虛擬終端機執行指令，終端機關閉回顯時代為輸入。`sudo` 執行指令時會把終端機改成 raw 模式，也沒有回顯；以 `ISIG` 是否開啟分辨，不把密碼送給執行中的指令。

### 哪些 WSL 會列出

每個環境在 `%LOCALAPPDATA%\outpost\environments` 有一個檔案，檔名是 WSL 在登錄機碼的識別碼。`outpost.cmd` 也會建立這個檔案。手動安裝的環境，在執行中時會自動認得並加入。

### 更新

安裝的一定是畫面上確認過的版本。按下更新時正式版已經有變動，或未完成的更新沒有記下版本，就停止並重新確認。

只更新這個環境選過的步驟，不完整的也會補齊。由使用者或 Docker Desktop 提供的工具不算選過。建立時沒有選的工具，不會因為更新而裝上；在指令列執行 `outpost update` 時則會執行全部步驟，用 `--skip` 跳過。

## Ubuntu 映像檔

約 400 MB，第一次建立環境時下載，存在 `%LOCALAPPDATA%\outpost\images`，之後建立環境時直接使用。由桌面版自己下載，因為 `wsl --install` 用完就刪，也不回報進度。

- 位置與 SHA-256 取自 WSL 官方的 [DistributionInfo.json](https://github.com/microsoft/WSL/blob/master/distributions/DistributionInfo.json)，和 `wsl --install` 安裝的內容相同。
- 以 `wsl --install --from-file` 安裝。WSL 不核對檔案的內容，所以每次使用前由桌面版核對 SHA-256；不符時刪除並要求重試。
- 官方換版時下載新的，完成後刪除舊的。
- 下載中斷後從停下的地方繼續。
- 查不到官方清單時，使用已經存好而且內容完整的檔案。也沒有時由 WSL 下載，因為 WSL 會使用 Windows 的代理設定，curl 不會；這時不顯示進度。
- `--from-file` 不檢查 Windows 的功能是否啟用（[WslClient.cpp](https://github.com/microsoft/WSL/blob/master/src/windows/common/WslClient.cpp)）。安裝失敗時執行 `wsl --install --no-distribution` 補上，需要重新開機時提示使用者。
- 可以在設定刪除。移除桌面版時一併刪除，資料夾裡的其他檔案不動；安裝新版時保留。

`outpost.cmd` 沒有使用這個檔案，由 WSL 下載。

## 搬移整個環境

把整個 WSL 匯出成一個 `.tar.gz`，在另一台電腦的桌面版建立相同的環境。備份只包含選取的設定；搬移包含專案、工具、資料庫與 Docker 資料。

匯出：

- 執行 `wsl --export --format tar.gz`。先停止這個環境，檔案才不會在匯出途中變動。
- WSL 不支援 `--format` 時停止，提示執行 `wsl --update`。
- 每秒顯示已經寫入的大小。壓縮後的大小事先不知道，所以不顯示百分比。
- 寫完整後才換成正式檔名，不取代現有的檔案；失敗時刪除寫到一半的檔案。
- 檔案沒有加密，內容有 SSH 金鑰與 token，畫面在匯出前後都會提醒。
- 環境已經換成同名的另一個時不匯出。
- 匯出途中程式被強制結束或磁碟被拔掉時，會留下沒有加密的 `.outpost-<數字>.tmp`，需要自行刪除。
- 完成後也記為上次備份的時間。

從搬移檔建立：

- 只需要檔案、環境名稱與安裝位置。以 `wsl --install --from-file` 安裝，不下載 Ubuntu，帳號與密碼沿用原本的。
- 建立後確認裡面有 outpost，並記下版本。不是 outpost 的環境時停止，已經建立的 WSL 留著，可以從首頁刪除。
- `~/win`、`~/Downloads`、`~/Screenshots` 連到的資料夾在這台電腦找不到時，列出重新建立連結的指令。
- 有工具不完整時只提醒，不自動補裝，因為沒有密碼可以使用。
- `.wslconfig` 與 Windows 的字型不在檔案裡。

## WSL 設定建議

`.wslconfig` 由目前使用者的所有 WSL 2 共用，桌面版只提供複製與另存新檔，不自動修改，另存時也不覆蓋任何檔案。還沒有 `.wslconfig` 時，另存新檔預設在 `%UserProfile%`；已經有時，預設在下載資料夾，由使用者自己取代。

只加入和預設值不同的設定，各項的理由見 [04-windows.md](04-windows.md#wslconfig)：

| 設定 | 加入的條件 |
|---|---|
| `memory` | Windows 可用的實體記憶體（四捨五入到整數 GB），減去留給 Windows 的量，最多四分之三。選「少一點」留 8 GB，「適中」留 12 GB，「多一點」留 16 GB。結果不超過一半時不加入，沿用 WSL 的預設值 |
| `processors` | 選「多一點」，而且超過 4 個時，留 2 個給 Windows。原本就給得更少時不調高 |
| `instanceIdleTimeout=-1` | 選擇讓服務繼續執行，而且 WSL 是 2.5.4 以上 |
| `networkingMode=mirrored` | 選擇使用鏡像網路，而且 Windows 組建是 22621 以上 |
| `autoMemoryReclaim=gradual` | 選擇把閒置記憶體用量降到最低 |

要留多少資源給 Windows 由使用者選擇，每個選項直接列出 WSL 與 Windows 各得多少。建議相同的選項合併；全部相同時不顯示選項，只說明建議的分配，例如記憶體 16 GB 以下、處理器上限也不需要調整的電腦。

已經有 `.wslconfig` 時，在原本的內容上修改：

- 依現有的值選好答案，並列出和現有檔案的差異。
- 只改上表的設定，其他設定、註釋、順序與看不懂的內容都不動。移除設定時，同一行後面的註釋也保留。
- 關掉選項時，只移除上表的值。使用者自己填的其他值保留，例如 `networkingMode=none`；它原本因為重複而沒有作用時，會開始生效，並列在差異裡。
- 版本不支援、或讀不到版本時，對應的選項不能使用，現有的值不動。
- `firewall=false`、`autoMemoryReclaim=disabled`、`sparseVhd=true` 建議刪除，但不自動移除。使用鏡像網路時，`firewall=false` 沒有作用，不提醒。
- 可以讀取 UTF-8，以及有 BOM 的 UTF-16LE；另存的檔案一律是 UTF-8。其他編碼，或只以 CR 換行的檔案，無法完整保留內容，不產生建議。

註釋使用介面的語言。讀取檔案的規則和 WSL 相同：名稱不分大小寫，重複時採用第一個，有語法錯誤的一行略過（[configfile.cpp](https://github.com/microsoft/WSL/blob/master/src/shared/configfile/configfile.cpp)）。

## 中斷

| 進行中的工作 | 停止或關閉視窗 | 繼續 |
|---|---|---|
| 下載 Ubuntu | 先詢問；保留已經下載的部分 | 重新建立，從停下的地方接著下載 |
| 匯入 Ubuntu 或搬移檔 | 先詢問；Windows 仍會在背景匯入完 | 匯入完成後，從首頁繼續或刪除；搬移檔不需要密碼 |
| 轉換成 WSL 2 | 先詢問；保留已建立的 WSL | 重新執行轉換 |
| 其他安裝步驟、更新、補裝 | 先詢問；保留已完成的步驟 | 重新輸入密碼，從停下的那一步重新執行 |
| 備份、還原、匯出整個環境、壓縮、清理 Docker、刪除環境 | 完成前不能關閉 | 不適用 |

程式被強制結束時，下次開啟會顯示為未完成的環境，處理方式相同。當時正在建立 WSL 時，Windows 會在背景裝完。WSL 登記後就會列出，匯入完成才能繼續；十分鐘內沒有登記就不再等待；由 WSL 下載 Ubuntu，或從搬移檔建立時是一小時。同時有兩個這樣的環境時，各自列出。正在下載 Ubuntu 時還沒有建立任何東西，下次重新建立會接著下載。

匯入期間 WSL 鎖住這個環境，結束 `wsl.exe` 也不會取消，所以不能移除（[LxssUserSession.cpp](https://github.com/microsoft/WSL/blob/master/src/windows/service/exe/LxssUserSession.cpp)）。是否匯入中以登錄檔的 `State` 判斷，匯入完成前首頁顯示「正在匯入」。匯入途中重新開機時會停在這個狀態，可以直接刪除。

停止時只接手看得到正在匯入的同名 WSL。其他同名的 WSL 可能是使用者自己建立的，不移除也不列出，只提醒。

WSL 的預設版本是 1 時，建立後轉換成 WSL 2。轉換失敗時也保留已建立的 WSL，重試或繼續時從轉換開始。

備份、還原、匯出整個環境與清理 Docker 完成前不能回首頁，才不會錯過結果；可以先看歷史紀錄與設定，返回後仍會顯示結果或錯誤。

Linux 帳號不能使用系統保留的名稱。建立時才發現名稱已被使用的，可以在首頁換一個帳號再繼續。

安裝完成後檢查各步驟。還原的設定可能要求新的目錄，所以缺少的步驟會先補裝一次，仍然缺少才算失敗。另一個 WSL 正在執行 Docker 服務時不安裝 Docker，這一步標示為略過，完成時說明原因與補裝方法。

選填項目（還原匯出檔、SSH 金鑰、git 身分、字型）失敗或只完成一部分時不影響環境，安裝完成後列出，原因在紀錄裡。中途停止再繼續時，已經還原的匯出檔不再還原，沒有還原的部分仍會列出；其他選填項目重新執行。

## 歷史紀錄

放在 `%LOCALAPPDATA%\outpost\logs`。每次操作一個檔案，保留最近 30 個；`app.log` 是程式本身的紀錄。紀錄不含密碼，但有帳號與路徑。

安裝、更新完成或失敗時，視窗不在前景才發 Windows 通知。

## 開發

需要 Node.js、Rust 與 [Tauri 在 Windows 的必要工具](https://v2.tauri.app/start/prerequisites/#windows)，在 Windows 執行：

```powershell
cd desktop
npm ci
npm run tauri build
```

Rust 版本固定在 [rust-toolchain.toml](../../rust-toolchain.toml)，rustup 會自動安裝，有新版時由 [monthly.yml](../../.github/workflows/monthly.yml) 提醒。Node.js 的主版本寫在 [desktop/.node-version](../../desktop/.node-version)，fnm 等版本管理工具可以讀取；介面測試使用的 Python 寫在 [desktop/.python-version](../../desktop/.python-version)。

| 測試 | 執行 |
|---|---|
| 介面 | `tests/test_desktop.py`，用假的後端在 Chromium 操作；先執行 `npm run build`，並安裝 `playwright` |
| Rust | `cargo test --manifest-path desktop/src-tauri/Cargo.toml`，在 Windows 執行 |

- 文字放在 `desktop/src/locales/`。新增語言時複製 `en.ts`，缺少任何一句都無法編譯。語言名稱寫在 `desktop/src/i18n.ts` 的 `LANGUAGES`，用該語言自己的寫法。
- 環境變數 `OUTPOST_REPO` 可指定其他 git 來源，供測試與 fork 使用。版本查詢與下載頁都用這個來源；不是 GitHub 時沒有下載頁，設定頁不顯示按鈕。
- `desktop/static/curio/` 是 [curiobox](https://github.com/xjin9612/curiobox) 的元件，為了多語系修改過。

## 發佈

推送正式版的 tag 後，[release.yml](../../.github/workflows/release.yml) 建置安裝程式 `outpost-setup.exe`，版本號取自 tag。安裝程式只裝給目前的使用者，沒有數位簽章，第一次執行時 Windows SmartScreen 會顯示警告。移除桌面版時，刪除 Ubuntu 映像檔，保留環境的資料與歷史紀錄，也不影響已建立的 WSL。
