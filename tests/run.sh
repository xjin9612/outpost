#!/usr/bin/env bash
# 在乾淨的 ubuntu:26.04 容器測試 install.sh。需要 Docker；DOCKER 可指定執行檔，KEEP=1 保留容器供除錯。
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
DOCKER=${DOCKER:-docker}
# shellcheck source=../versions.env
. "$ROOT/versions.env"
SRC=/opt/outpost

in_box() { "$DOCKER" exec -i -u ubuntu -e HOME=/home/ubuntu -e USER=ubuntu -e OUTPOST_WSL=1 -w /home/ubuntu "$BOX" "$@"; }
fail() { echo "✗ $*" >&2; exit 1; }

cleanup() {
    if [[ -n ${KEEP:-} ]]; then echo "保留容器 $BOX"; else "$DOCKER" rm -f "$BOX" > /dev/null 2>&1 || true; fi
}
BOX=$("$DOCKER" run -d ubuntu:26.04 sleep infinity | tr -d '\r')
trap cleanup EXIT
"$DOCKER" exec "$BOX" bash -c '
    apt-get update -qq && apt-get install -y -qq sudo systemd > /dev/null 2>&1
    echo "ubuntu ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/ubuntu
    printf "[boot]\nsystemd=false\ninitTimeout=120000\n\n[user]\ndefault=ubuntu\n" > /etc/wsl.conf
    printf "[merge]\n\tconflictStyle = diff3\n" > /etc/gitconfig'
tar -C "$ROOT" --exclude=.git -cf - . | "$DOCKER" exec -i "$BOX" bash -c "mkdir -p $SRC && tar -xf - -C $SRC"

snapshot() { in_box bash -c 'dpkg -l; sudo find /etc /usr/local /home -xdev \( -type d -printf "%p %m %u:%g\n" -o -printf "%p %m %u:%g %s %T@ %l\n" \) | sort'; }
unchanged() { diff <(echo "$1") <(snapshot) || fail "$2"; }

echo '## --dry-run 不改動任何東西'
before=$(snapshot)
in_box $SRC/scripts/install.sh --dry-run
unchanged "$before" '--dry-run 改動了檔案'

echo '## 參數檢查'
rejects() { if in_box $SRC/scripts/install.sh "$@" > /dev/null 2>&1; then fail "應該拒絕：$*"; fi; }
rejects --unknown
rejects --only
if in_box env OUTPOST_WSL=0 $SRC/scripts/install.sh --dry-run > /dev/null 2>&1; then fail '不是 WSL 時應該停止'; fi
for list in nope ',' 'node,' 'node,,java' 'node java'; do rejects --only "$list"; done

steps() { in_box $SRC/scripts/install.sh --dry-run "$@" | sed -n 's/^== //p' | paste -sd,; }
[[ $(steps --only git,db) == git,db ]] || fail '--only 執行了其他步驟'
[[ $(steps --only 'node, java') == node,java ]] || fail '--only 不接受逗號後的空白'
[[ $(steps --skip 'base, java') == cli,git,python,node,db,sync,fonts,shell,monitor,docker ]] || fail '--skip 沒有跳過指定步驟'

echo '## 單元測試'
in_box $SRC/tests/test_tools.py

echo '## 第一次安裝'
in_box $SRC/scripts/install.sh

echo '## 第二次安裝全部跳過'
before=$(snapshot)
second=$(in_box $SRC/scripts/install.sh)
extra=$(sed '/^完成/,$d' <<< "$second" | grep -vE '^(== |   ✓ |   ! 保留 |$)' || true)
[[ -z $extra ]] || fail "第二次仍有動作：$extra"
unchanged "$before" '第二次安裝改動了檔案'

echo '## 冒煙測試'
in_box bash -lic "$SRC/tests/smoke.sh"
in_box test -x /usr/bin/docker || fail '沒有安裝 docker'

echo '## 保留既有設定'
in_box grep -qx initTimeout=120000 /etc/wsl.conf || fail '改掉了 initTimeout'
[[ $(in_box git config --system merge.conflictStyle) == diff3 ]] || fail '改掉了 /etc/gitconfig'
in_box grep -q diff3 /etc/gitconfig.outpost-bak || fail '沒有備份 /etc/gitconfig'

echo '## 補回缺少或版本不同的工具'
corepack=/home/ubuntu/.local/share/fnm/node-versions/v${NODE_VERSIONS%% *}/installation/lib/node_modules/corepack/package.json
in_box bash -c "sudo rm /usr/local/bin/uvx && sed -i 's/\"version\": .*/\"version\": \"0.0.1\",/' $corepack"
in_box $SRC/scripts/install.sh --only python,node > /dev/null
in_box test -x /usr/local/bin/uvx || fail '沒有補回 uvx'
in_box grep -q "\"version\": \"$COREPACK_VERSION\"" "$corepack" || fail 'Corepack 沒有更新'

echo '## 保留使用者選的版本與已有的軟體'
fake_package() { in_box bash -c "mkdir -p /tmp/$1/DEBIAN && printf 'Package: $1\nVersion: 99.0.0\nArchitecture: amd64\nMaintainer: t <t@t>\nDescription: t\n' > /tmp/$1/DEBIAN/control &&
    dpkg-deb -b /tmp/$1 /tmp/$1.deb > /dev/null && sudo dpkg -i /tmp/$1.deb > /dev/null 2>&1"; }
# shellcheck disable=SC2016 # 由容器內的 shell 與 dpkg-query 展開
versions() { in_box bash -lic 'node -v; basename "$(readlink -f ~/.sdkman/candidates/java/current)"; dpkg-query -W -f="\${Version}\n" gh' 2> /dev/null; }
in_box sudo apt-get remove -y -qq docker.io > /dev/null 2>&1
fake_package gh
fake_package docker-ce
in_box bash -lic "fnm default ${NODE_VERSIONS##* }; sdk default java ${JAVA_VERSIONS##* }" > /dev/null 2>&1
before=$(versions)
[[ $before == "v${NODE_VERSIONS##* }"$'\n'"${JAVA_VERSIONS##* }"$'\n'99.0.0 ]] || fail "沒有改成測試用的版本：$before"
# 移除一個 JDK 再補裝：sdk install 會順便改掉預設版本
in_box bash -c "rm -r ~/.sdkman/candidates/java/${JAVA_VERSIONS%% *}"
in_box $SRC/scripts/install.sh --only git,node,java,docker > /dev/null
[[ $(versions) == "$before" ]] || fail "改掉了使用者選的版本：$(versions)"
in_box test -d "/home/ubuntu/.sdkman/candidates/java/${JAVA_VERSIONS%% *}" || fail '沒有補回 JDK'
# shellcheck disable=SC2016
in_box dpkg-query -W -f='${db:Status-Status}' docker.io 2> /dev/null | grep -qx installed && fail '在已有 docker-ce 時安裝了 docker.io'

echo '## 空的目錄清單'
in_box bash -c 'printf "[dirs]\ncreate = []\n" > ~/.config/outpost/config.toml'
in_box $SRC/scripts/install.sh --only shell > /dev/null

echo '## 失敗時提示重跑原本的範圍，且不動原檔'
in_box sed -i '/^# <<< outpost <<<$/d' .bashrc
before=$(in_box sha256sum .bashrc)
if out=$(in_box $SRC/scripts/install.sh --only shell,monitor 2>&1); then fail '標記不成對時應該失敗'; fi
[[ $out == *'--only shell,monitor'* ]] || fail "提示不正確：$out"
[[ $(in_box sha256sum .bashrc) == "$before" ]] || fail '改動了 .bashrc'
echo '全部通過'
