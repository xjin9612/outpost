# 在自己才能讀的位置暫存加密檔：put 從標準輸入寫入並印出路徑，get 輸出內容，drop 刪除
import os, shutil, sys, tempfile

folder = os.path.expanduser('~/.local/state/outpost')
os.makedirs(folder, exist_ok=True)
if j['action'] == 'put':
    fd, path = tempfile.mkstemp(dir=folder, prefix='desktop-', suffix='.age')
    with os.fdopen(fd, 'wb') as f:
        shutil.copyfileobj(sys.stdin.buffer, f)
    print(path)
elif j['action'] == 'get':
    with open(j['path'], 'rb') as f:
        shutil.copyfileobj(f, sys.stdout.buffer)
elif os.path.exists(j['path']):
    os.unlink(j['path'])
