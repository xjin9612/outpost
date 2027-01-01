# 列出連到不存在位置的 Windows 資料夾連結。由 shell 步驟建立，換電腦後使用者名稱或磁碟可能不同
import os

for name in ("win", "Downloads", "Screenshots"):
    path = os.path.expanduser("~/" + name)
    if os.path.islink(path) and not os.path.exists(path):
        print("broken: ~/" + name)
