# 已知風險

| 風險 | 說明 | 緩解 |
|---|---|---|
| 供應鏈攻擊 | 工具新版被植入惡意程式 | 只採用發佈滿 14 天的版本；GitHub Release 的下載核對 SHA256 |
| 下載來源失效 | 安裝當下才下載，任一來源中斷就無法完成 | GitHub Release、SDKMAN、JDK 與 Maven 下載失敗時自動重試；步驟可重跑，已完成的會跳過 |
| WSL 版本不足 | `--name`、`--location` 需要新版 WSL | `outpost.cmd` 先檢查並提示 `wsl --update` |
| Ubuntu 套件改名 | 新版 Ubuntu 會改套件或指令名稱 | `install.sh` 只接受 26.04；冒煙測試逐一執行指令 |
| 個人資料外洩 | repo 公開 | 每次提交前檢查個人資料與祕密；設定檔不放 token |
| 匯出檔外洩 | 內容可能有 token 與 SSH 金鑰 | 一律以密碼加密；SSH 金鑰要另外指定 |
| 搬移檔外洩 | 內容是整個環境，包括 SSH 金鑰與 token，而且沒有加密 | 匯出前後都提醒只放在自己的裝置，用完就刪除 |
| Docker 服務衝突 | 多個發行版共用同一個網路 | 偵測到其他發行版的 Docker 服務、Docker Desktop 的整合或已有的 Docker 時跳過 |
