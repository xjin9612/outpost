# 安裝後

## 家目錄

| 路徑 | 用途 |
|---|---|
| `~/projects/` | git repo |
| `~/scripts/` | 自己的小腳本；已加進 PATH |
| `~/win` | 連結到 Windows 家目錄 |
| `~/Downloads` | 連結到 Windows 的「下載」資料夾 |
| `~/Screenshots` | 連結到 Windows 存放截圖的資料夾；資料夾還不存在時先建立。`shot` 也存在這裡 |

- 目錄清單可在 [設定檔](05-config.md) 修改。
- Windows 資料夾的位置向 Windows 查詢，移到其他磁碟時也正確；查不到時跳過。
- 同名的檔案或目錄已存在時不處理。Windows 的資料夾搬走後，原本的連結會失效；重跑時說明怎麼重建，不自行更換。

## 後續步驟

1. 設定 git 身分：`git config --global user.name`、`user.email`。
2. 沿用 Windows 的 SSH 金鑰（選用）：`outpost import-ssh`。
3. 登入需要的服務：`gh auth login`、`cf auth login`。
4. 設定 Telegram 通知（選用）：`tg-bot setup outpost`。
5. 設定 IDE：見 [wsl-ide-setup.md](../wsl-ide-setup.md)。
