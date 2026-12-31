# 專案放在 WSL 時的 IDE 設定

專案放在 WSL 的 Linux 檔案系統（例如 `~/projects`），IDE 裝在 Windows。不要把專案放在 `/mnt/c`、`/mnt/d` 等 Windows 磁碟：Linux 工具讀寫 Windows 磁碟的速度慢很多（[Working across file systems](https://learn.microsoft.com/en-us/windows/wsl/filesystems)）。

## VS Code

| 位置 | 安裝 |
|---|---|
| Windows | VS Code；安裝時勾選「Add to PATH」 |
| VS Code 擴充 | WSL（`ms-vscode-remote.remote-wsl`） |
| WSL | 不需要另外安裝 |

使用：

1. 在 WSL 進入專案目錄。
2. 執行 `code .`。

第一次執行時，VS Code 自動在 WSL 安裝 VS Code Server（`~/.vscode-server`），需要能連到 `update.code.visualstudio.com`、`marketplace.visualstudio.com` 等網址。

語言相關的擴充（Java、ESLint 等）要在擴充頁選「Install in WSL」，裝在 WSL 端才會作用在專案上。

出處：[Developing in WSL](https://code.visualstudio.com/docs/remote/wsl)。

## JetBrains IDE（IntelliJ IDEA、WebStorm 等）

| 位置 | 安裝 |
|---|---|
| Windows | IDE；建議用 JetBrains Toolbox 安裝與更新 |
| WSL | 不需要另外安裝；JDK、Maven、Node、git 由 outpost 提供 |

### 開啟專案

從 Windows 的 IDE 開啟：

```
\\wsl.localhost\<發行版名稱>\home\<帳號>\projects\<專案>
```

outpost 的發行版名稱預設是 `outpost`。

### JDK

Project Structure → SDK → Add JDK，選 WSL 內的路徑：

```
~/.sdkman/candidates/java/current
```

`current` 跟著 SDKMAN 的預設版本切換，換版本不用重新設定。需要固定版本時，改選 `~/.sdkman/candidates/java/<版本>`。

### Maven

Settings → Build Tools → Maven → Maven home path，選 WSL 內的：

```
~/.sdkman/candidates/maven/current
```

### Node.js

Settings → Languages & Frameworks → JavaScript Runtime → 瀏覽 → Add → Add WSL，選發行版並指定 node 路徑：

```
~/.local/share/fnm/aliases/default/bin/node
```

`default` 跟著 `fnm default` 設定的版本切換。需要固定版本時，改選 `~/.local/share/fnm/node-versions/v<版本>/installation/bin/node`。

出處：[IntelliJ IDEA: WSL](https://www.jetbrains.com/help/idea/how-to-use-wsl-development-environment-in-product.html)、[Node.js on WSL](https://www.jetbrains.com/help/idea/developing-node-js-applications.html)。

### 大型專案

專案很大、索引很慢時，改用 Remote Development：File → Remote Development → WSL。IDE 後端改跑在 WSL 內。

- 代價：WSL 內多佔約 2 GB，記憶體用量較高。
- 一般專案直接開啟即可。

### 不建議

- 在 WSL 內安裝 Linux 版 IDE 並透過 WSLg 顯示：JetBrains 不建議，原生 WSL 整合是首選做法。

## 已知問題

| 問題 | 處理 |
|---|---|
| Windows Defender 即時掃描 WSL 內的檔案，開啟與索引變慢 | 把 `\\wsl.localhost\<發行版名稱>` 加入 Defender 排除項目；公司電腦需要 IT 同意 |
