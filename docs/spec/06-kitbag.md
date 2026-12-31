# 與 kitbag 的整合

outpost 自行安裝，不經過 kitbag。kitbag 負責 outpost 之外的 Windows 端軟體。

## kitbag 負責的 Windows 端軟體

| 軟體 | 用途 | 必要 |
|---|---|---|
| WSL | outpost 的執行環境 | 是 |
| Windows Terminal | 使用 outpost 的終端機 | 建議 |
| VS Code、JetBrains Toolbox | 開發 WSL 內的專案，見 [wsl-ide-setup.md](../wsl-ide-setup.md) | 選用 |
| Docker Desktop 或 Rancher Desktop | 在 Windows 端提供 Docker；可與 outpost 內的 Docker 並存 | 選用 |

Nerd Font 由 `outpost.cmd` 安裝，見 [04-windows.md](04-windows.md#nerd-font)。
