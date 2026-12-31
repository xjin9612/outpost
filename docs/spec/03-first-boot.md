# 安裝後

## 家目錄

| 路徑 | 用途 |
|---|---|
| `~/projects/` | git repo |
| `~/scripts/` | 自己的小腳本；已加進 PATH |
| `~/win` | 連結到 Windows 家目錄 |
| `~/Downloads` | 連結到 Windows 的「下載」資料夾 |

- 目錄清單可在 [設定檔](05-config.md) 修改。
- Windows 資料夾的位置向 Windows 查詢，移到其他磁碟時也正確；查不到時跳過。
- 同名的檔案或目錄已存在時不處理。

## 後續步驟

1. 設定 git 身分：`git config --global user.name`、`user.email`。
2. 登入需要的服務：`gh auth login`、`cf auth login`。
3. 設定 Telegram 通知（選用）：`tg-bot setup outpost`。
4. 設定 IDE：見 [wsl-ide-setup.md](../wsl-ide-setup.md)。
