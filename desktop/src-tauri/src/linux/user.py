# 以 root 建立 Linux 帳號，群組與官方映像的 wsl-setup 相同
import grp, os, pwd, re, shutil, subprocess, sys

name = j['account']
if shutil.which('cloud-init'):
    subprocess.run(['cloud-init', 'status', '--wait'], stdout=subprocess.DEVNULL, timeout=300)
# 重跑時帳號可能已經建立；一般帳號的 UID 是 1000 到 59999，其他由系統使用
users = {u.pw_name: u.pw_uid for u in pwd.getpwall()}
if name in users and not 1000 <= users[name] < 60000 or name not in users and name in {g.gr_name for g in grp.getgrall()}:
    sys.exit(3)
if name not in users:
    subprocess.run(['adduser', '--quiet', '--disabled-password', '--gecos', '', name], check=True)
subprocess.run(['usermod', '-aG', 'adm,cdrom,sudo,dip,plugdev', name], check=True)
subprocess.run(['chpasswd'], input=f"{name}:{j['password']}\n", text=True, check=True)
conf = ''
if os.path.exists('/etc/wsl.conf'):
    with open('/etc/wsl.conf') as f:
        conf = f.read()
# [user] 只有 default 一個設定，整段換掉；上次可能寫入了別的帳號
conf = re.sub(r'(?ms)^[ \t]*\[user\].*?(?=^[ \t]*\[|\Z)', '', conf).rstrip()
with open('/etc/wsl.conf', 'w') as f:
    f.write(f'{conf}\n\n[user]\ndefault={name}\n'.lstrip())
