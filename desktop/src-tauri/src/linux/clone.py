# 取得原始碼；取出完整的檔案後才放到正式位置，中斷後可以重做
import os, subprocess, sys, tempfile

target = os.path.expanduser('~/.local/share/outpost')
if not os.path.isdir(f'{target}/.git'):
    os.makedirs(os.path.dirname(target), exist_ok=True)
    with tempfile.TemporaryDirectory(dir=os.path.dirname(target), prefix='.outpost-') as folder:
        code = subprocess.run(['git', 'clone', '--quiet', j['repo'], f'{folder}/outpost']).returncode
        if code:
            sys.exit(code)
        os.rename(f'{folder}/outpost', target)
