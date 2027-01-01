# 修改這個 repo 的規則

## 對象

outpost 是公開的通用專案，使用者可能是同事、陌生人，或自己的另一台裝置。

- 預設值、範例與文件不以開發者的電腦為準。不假設有 D 槽、Windows 11、Docker Desktop、特定的記憶體大小或個人目錄。
- 個人偏好寫在使用者自己的 `~/.config/outpost/config.toml`，不改成預設值。
- 會影響整台電腦的設定（例如 Windows 的 `.wslconfig`）只提供範例，不自動修改。
- 不放個人資料、公司內容、token 或本機絕對路徑。
- 工具不屬於特定公司或特定工作才收錄，見 [收錄原則](docs/spec/README.md#收錄原則)。

## 安裝腳本

- 每個步驟可以重複執行：已完成的跳過，第二次執行不改動任何檔案。
- 會改動系統的動作都經過 `run`，`--dry-run` 才不會誤改。
- 不覆蓋使用者已有的設定；第一次修改設定檔前先備份。例外要列在 [遇到既有內容](docs/spec/02-install-script.md#遇到既有內容)。
- 遇到衝突時跳過並說明原因，不強迫使用者移除其他軟體。
- 刪除使用者的檔案前，先列出並取得確認。
- 不在 apt 的工具固定完整版本，只採用發佈滿 14 天的版本，見 [版本](docs/spec/02-install-script.md#版本)。

## 測試

| 時機 | 執行 |
|---|---|
| 每次修改 | `shellcheck scripts/install.sh scripts/lib/*.sh scripts/steps/*.sh tests/*.sh lib/open lib/cf lib/shot lib/wcopy lib/wpaste`、`tests/test_tools.py` |
| 改到 `windows/`、`lib/shot`、`lib/wcopy`、`lib/wpaste` | `tests/test_windows.ps1`，在 Windows PowerShell 5.1 執行 |
| 改到 `desktop/` | `npm run build`、`tests/test_desktop.py`，以及 `cargo fmt --check`、`cargo clippy`、`cargo test`（在 Windows 執行） |
| 改到安裝步驟、版本或設定檔 | `tests/run.sh`，在 Docker 容器執行 |

- 不要在開發用的 WSL 執行 `install.sh` 來測試，它會改動系統與 `~/.bashrc`。
- 新增指令時，同時加進 `tests/smoke.sh`。
- 新增安裝步驟時，同時加進 `desktop/src/app.ts`、`desktop/src-tauri/src/engine.rs` 的步驟清單與語言檔。

## 文件

- 行為有變就同步修改 `docs/spec/`；尚未實作的功能只寫在 [09-roadmap.md](docs/spec/09-roadmap.md)，或明確標示尚未實作。
- 使用台灣繁體中文與全形標點，描述現況，不寫修改過程。
- `README.md` 是英文，`README.zh-TW.md` 是繁體中文，兩份內容要相同。`SECURITY.md` 只有英文。
- `.cmd`、`.ps1` 用 CRLF。`.ps1` 存成 UTF-8 with BOM，否則 Windows PowerShell 5.1 會讀成亂碼；`.cmd` 不能有 BOM。
