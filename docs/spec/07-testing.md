# 測試

| 測試 | 內容 | 執行 |
|---|---|---|
| 單元測試 | 設定檔解析、匯出與匯入、通知管道的選擇、`/tmp` 門檻與清理條件、Docker 的清理範圍、`common.sh` 修改檔案的函式；不真的發通知 | `tests/test_tools.py` |
| 安裝測試 | 在乾淨的 `ubuntu:26.04` 容器執行以下項目 | `tests/run.sh`，需要 Docker |
| 冒煙測試 | 逐一確認指令、版本與設定 | `bash -lic tests/smoke.sh`，安裝後的 WSL 也能執行；只用在剛完成的完整安裝：用過 `--skip`、改過預設版本或保留既有工具時，會列為失敗，改用 `outpost status` 檢查；沒有安裝 docker 時略過 |
| Windows 測試 | `outpost.cmd` 的輸入檢查、WSL 狀態判斷、傳給 `wsl.exe` 的參數與各步驟失敗時的處理、`compact.ps1` 的確認流程，以及 `shot`、`wcopy`、`wpaste` 的編碼；以替身執行，不動到真正的 WSL 與剪貼簿 | `tests/test_windows.ps1`，在 Windows PowerShell 5.1 執行 |
| 安裝程式測試 | 安裝新版時保留 Ubuntu 映像檔，移除時刪除 | `tests/test_installer.ps1`，只在 [release.yml](../../.github/workflows/release.yml) 執行，因為它會移除桌面版 |
| 桌面版測試 | 介面與 Rust，見 [12-desktop.md](12-desktop.md#開發) | `tests/test_desktop.py`、`cargo test` |
| 靜態檢查 | shell 腳本沒有警告 | `shellcheck` |

[CI](../../.github/workflows/ci.yml) 在 `main` 更新時與每個 PR 執行安裝程式測試以外的測試，[monthly.yml](../../.github/workflows/monthly.yml) 每月再執行一次，及早發現上游的變動；冒煙測試包含在安裝測試裡。

安裝測試依序確認：

1. `--dry-run` 不改動任何檔案。
2. 不存在的步驟與參數、WSL 以外的環境會被拒絕；`--only`、`--skip` 選到正確的步驟。
3. 完整安裝成功。
4. 再執行一次時全部跳過，檔案沒有變動。
5. 冒煙測試通過。
6. 保留既有的 `initTimeout` 與 git 設定。
7. 補回缺少的 `uvx` 與版本不同的 Corepack。
8. 保留使用者選的預設 Node 與 Java、較新的 `gh`；已有 `docker-ce` 時不安裝 `docker.io`。
9. 以真正的 `age` 匯出與匯入；密碼不一致時不留下檔案。
10. 從舊版更新到新版，不採用預覽版。
11. 目錄清單可以是空的。
12. 步驟失敗時提示重跑原本的範圍，`~/.bashrc` 不變。

「沒有變動」比對套件清單，以及 `/etc`、`/usr/local`、`/home` 內所有項目的路徑、權限、擁有者；檔案與連結另外比對大小、修改時間與連結目標。

容器以環境變數 `OUTPOST_WSL=1` 視為 WSL。裡面沒有 systemd 與 Windows，以下項目要在真正的 WSL 確認：

- 以 `systemctl --user mask` 停用 `outpost-tmp.timer` 後，更新不會重新啟用。
- `outpost-tmp.timer` 定時執行並跳出 Windows 通知。
- `windows/outpost.cmd` 從建立 WSL 到冒煙測試全部完成。
- `~/win`、`~/Downloads`、`~/Screenshots` 連到正確位置。
- 截圖後執行 `shot`，印出的路徑可以開啟；`wcopy` 與 `wpaste` 來回的中文與換行不變。
- `windows/compact.cmd` 分別對一般與稀疏的虛擬硬碟執行，資料沒有遺失。
- 匯出整個環境，再從搬移檔建立：帳號、專案與 Docker 資料相同，原本的環境可以再啟動。
- Docker 服務可以執行容器，Windows 能連到容器的連接埠。
