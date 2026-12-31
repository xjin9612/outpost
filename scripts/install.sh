#!/usr/bin/env bash
# 把 outpost 的工具與設定裝到目前的 Ubuntu 26.04。可重複執行，已完成的項目會跳過。
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
STEPS=(base cli git python node java db sync fonts shell monitor docker)
FINISHED=$HOME/.local/state/outpost/steps

usage() {
    cat <<EOF
用法：install.sh [選項]

  --only <步驟,...>   只執行指定步驟
  --skip <步驟,...>   跳過指定步驟
  --dry-run           只列出會做的事
  -h, --help          顯示說明

步驟：${STEPS[*]}
EOF
}

die() { echo "錯誤：$*" >&2; exit 2; }

# parse_steps <清單>：印出「,步驟,步驟,」；每一項都要是存在的步驟
parse_steps() {
    local name names
    [[ $1 != *, ]] || die "步驟清單的結尾多了逗號：$1"
    IFS=, read -ra names <<< "$1"
    for name in "${names[@]}"; do
        read -r name <<< "$name"
        [[ -n $name && " ${STEPS[*]} " == *" $name "* && $name != *' '* ]] || die "沒有「$name」這個步驟；可用：${STEPS[*]}"
        printf ',%s' "$name"
    done
    echo ,
}

only='' skip='' DRY_RUN=0
rerun=
for arg in "$0" "$@"; do
    # %q 會把逗號也跳脫，一般的參數原樣顯示
    if [[ $arg =~ ^[A-Za-z0-9_./,=~-]+$ ]]; then rerun+="$arg "; else rerun+="$(printf '%q ' "$arg")"; fi
done
while (( $# )); do
    case $1 in
        --only|--skip)
            [[ -n ${2:-} ]] || die "$1 需要步驟名稱"
            list=$(parse_steps "$2")
            if [[ $1 == --only ]]; then only=$list; else skip=$list; fi
            shift 2 ;;
        --dry-run) DRY_RUN=1; shift ;;
        -h|--help) usage; exit 0 ;;
        *) usage >&2; die "不認得的參數：$1" ;;
    esac
done
export ROOT DRY_RUN

(( EUID != 0 )) || die '請用一般帳號執行，需要時會自動呼叫 sudo'
[[ $(uname -m) == x86_64 ]] || die '只支援 x86_64'
# shellcheck source=/dev/null
. /etc/os-release
[[ $ID == ubuntu && $VERSION_ID == 26.04 ]] || die "只支援 Ubuntu 26.04，目前是 ${PRETTY_NAME:-不明}"
# Docker 容器與 systemd 服務沒有 WSL_DISTRO_NAME，從核心名稱判斷。OUTPOST_WSL=1 或 0 指定結果，供測試使用
wsl=0
[[ -z ${WSL_DISTRO_NAME:-} && $(< /proc/sys/kernel/osrelease) != *[Mm]icrosoft* ]] || wsl=1
(( ${OUTPOST_WSL:-$wsl} )) || die '只支援 WSL。開啟檔案、通知等功能由 Windows 處理，在其他環境會失效'
(( DRY_RUN )) || sudo true

for step in "${STEPS[@]}"; do
    [[ -z $only || $only == *",$step,"* ]] || continue
    [[ $skip != *",$step,"* ]] || continue
    echo "== $step"
    if ! bash "$ROOT/scripts/steps/$step.sh"; then
        echo "步驟 $step 失敗。修正後重新執行：$rerun" >&2
        exit 1
    fi
    # outpost status 依這個記號分辨裝過的步驟
    if (( ! DRY_RUN )) && [[ ! -e $FINISHED/$step ]]; then mkdir -p "$FINISHED" && : > "$FINISHED/$step"; fi
done

(( DRY_RUN )) || cat <<EOF

完成。接下來：
1. 在 PowerShell 執行 wsl --terminate ${WSL_DISTRO_NAME:-<名稱>}，再重開終端機，讓 /etc/wsl.conf 生效
2. git config --global user.name "<名字>"
   git config --global user.email "<email>"
EOF
