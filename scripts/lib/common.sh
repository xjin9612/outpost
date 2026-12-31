# shellcheck shell=bash
# 由 scripts/steps/*.sh 載入。所有會改動系統的動作都經過 run，--dry-run 才能只列出不執行。
set -euo pipefail

ROOT=${ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}
DRY_RUN=${DRY_RUN:-0}
# shellcheck source=versions.env
. "$ROOT/versions.env"

log()  { printf '   %s\n' "$*"; }
skip() { printf '   ✓ %s\n' "$*"; }
keep() { printf '   ! 保留 %s\n' "$*"; }
# 沒有安裝，但不算失敗；outpost status 依這個格式回報為略過
omit() { printf '   - 略過：%s\n' "$*"; }
die()  { printf '   ✗ %s\n' "$*" >&2; exit 1; }

run() {
    if [[ $DRY_RUN == 1 ]]; then
        printf '   [dry-run] %s\n' "$*"
    else
        "$@"
    fi
}

# 收起指令輸出，失敗時才顯示
quiet() {
    "$@" > "$WORK/output" 2>&1 || { cat "$WORK/output" >&2; die "失敗：$*"; }
}

# retry <指令...>：最多執行 3 次，成功就停止
retry() {
    local wait
    for wait in 5 10 0; do
        if "$@"; then return 0; fi
        sleep "$wait"
    done
    return 1
}

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

apt_install() {
    local pkg missing=()
    for pkg in "$@"; do
        [[ $(dpkg-query -W -f='${Status}' "$pkg" 2>/dev/null) == 'install ok installed' ]] || missing+=("$pkg")
    done
    if (( ${#missing[@]} == 0 )); then
        skip "apt 套件都已安裝（$# 個）"
        return
    fi
    log "安裝 apt 套件：${missing[*]}"
    # 上次安裝中斷時，apt 會要求先執行這個指令
    if compgen -G '/var/lib/dpkg/updates/*' > /dev/null; then run quiet sudo dpkg --configure -a; fi
    run quiet sudo apt-get update
    run quiet sudo DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a \
        apt-get install -y -o DPkg::Lock::Timeout=300 --no-install-recommends --no-remove "${missing[@]}"
}

# fetch <網址> <SHA256> <存檔路徑>
fetch() {
    curl -fsSL --retry 3 -o "$3" "$1" || die "下載失敗：$1"
    echo "$2  $3" | sha256sum -c --quiet - || die "SHA256 不符：$1"
}

# has_version <版本> <指令...>：指令輸出的第一行含有完全相同的版本號
has_version() {
    local want=${1//./\\.} out
    shift
    [[ -x $1 ]] || return 1
    # starship、rclone 查版本時也會在家目錄建立目錄
    out=$(env -u XDG_CONFIG_HOME -u XDG_CACHE_HOME HOME="$WORK" "$@" 2>/dev/null) || return 1
    [[ ${out%%$'\n'*} =~ (^|[^0-9.])$want([^0-9.]|$) ]]
}

# 設定檔首次修改前備份成 <檔案>.outpost-bak；程式檔不備份
backup_once() {
    [[ $1 == /etc/* || $1 == "$HOME"/* ]] || return 0
    [[ -e $1 && ! -e $1.outpost-bak ]] || return 0
    if [[ -w $(dirname "$1") ]]; then cp -p "$1" "$1.outpost-bak"; else sudo cp -p "$1" "$1.outpost-bak"; fi
}

# replace_file <內容檔> <目的地>：整份寫好才換上，中途失敗時原檔不變。沿用原檔的權限；目的地是連結時換掉實際檔案
replace_file() {
    local target temporary
    target=$(readlink -m -- "$2")
    temporary=$(mktemp "$target.XXXXXX")
    { if [[ -e $target ]]; then chmod --reference="$target" "$temporary"; else chmod 0644 "$temporary"; fi &&
        cat "$1" > "$temporary" && mv -f "$temporary" "$target"; } ||
        { rm -f "$temporary"; die "寫入 $2 失敗，原檔沒有修改"; }
}

# exists <路徑>：目標不存在的連結也算存在
exists() { [[ -e $1 || -L $1 ]]; }

# install_file <來源> <目的地> <權限>：內容或權限不同就覆蓋，目的地只能是 outpost 自己的檔案
install_file() {
    if cmp -s "$1" "$2" && [[ $(stat -Lc %a "$2") == "${3#0}" ]]; then
        skip "$2"
        return
    fi
    log "安裝 $2"
    run sudo install -D -m "$3" "$1" "$2"
}

# link_file <目標> <連結>：同名的其他檔案或連結保留不動
link_file() {
    if [[ $(readlink "$2" 2>/dev/null) == "$1" ]]; then
        skip "$2"
    elif exists "$2"; then
        keep "$2：不是 outpost 建立的"
    else
        log "連結 $2"
        run sudo ln -s "$1" "$2"
    fi
}

# 區段名稱的比對忽略前後空白與 CRLF 的 \r
INI_SECTION='function section(line) { gsub(/^[ \t]+|[ \t\r]+$/, "", line); return line }'

# ini_has <設定檔> <區段> <鍵>
ini_has() {
    [[ -e $1 ]] && awk -v sec="[$2]" -v key="$3" "$INI_SECTION"'
        /^[ \t]*\[/ { insec = (section($0) == sec) }
        insec && $0 ~ ("^[ \t]*" key "[ \t]*=") { found = 1 }
        END { exit !found }' "$1"
}

# ini_set <系統設定檔> <區段> <鍵> <值>：保留其他內容
ini_set() {
    local file=$1 out=$WORK/ini
    [[ -e $file || ! -L $file ]] || die "$file 連到不存在的檔案，沒有修改。請修正或刪除這個連結後重跑"
    { [[ ! -e $file ]] || cat "$file"; } | awk -v sec="[$2]" -v key="$3" -v val="$4" "$INI_SECTION"'
        function flush() { printf "%s", blank; blank = "" }
        /^[ \t\r]*$/ { blank = blank $0 "\n"; next }
        /^[ \t]*\[/ {
            if (insec && !done) { print key "=" val; done = 1 }
            flush(); insec = (section($0) == sec); print; next
        }
        insec && $0 ~ ("^[ \t]*" key "[ \t]*=") {
            flush(); if (!done) { print key "=" val; done = 1 }; next
        }
        { flush(); print }
        END {
            if (!done) {
                if (!insec) { if (NR) print ""; print sec }
                print key "=" val
            }
        }' > "$out"
    if [[ -e $file ]] && cmp -s "$file" "$out"; then
        skip "$file：$3=$4"
        return
    fi
    log "$file：設定 $3=$4"
    run backup_once "$file"
    if [[ -L $file ]]; then
        # install 會把連結換成一般檔案；cp 寫入連結的目標，沿用它的擁有者與權限
        run sudo cp "$out" "$file"
    else
        run sudo install -m 0644 -o root -g root "$out" "$file"
    fi
}

# put_block <檔案> <內容檔>：以標記包住內容；已有標記時整段替換，沒有就附加在最後，標記不成對時停止
put_block() {
    local file=$1 content=$2 out=$WORK/block
    local begin='# >>> outpost >>>' end='# <<< outpost <<<'
    if [[ -e $file ]]; then
        case $(grep -xF -e "$begin" -e "$end" "$file" || true) in
            ''|"$begin"$'\n'"$end") ;;
            *) die "$file 的 outpost 標記不成對，沒有修改。請保留一組「$begin」與「$end」，或全部刪除後重跑" ;;
        esac
    fi
    { [[ ! -e $file ]] || cat "$file"; } | awk -v b="$begin" -v e="$end" -v src="$content" '
        function emit(  line) { print b; while ((getline line < src) > 0) print line; print e; done = 1 }
        $0 == b { emit(); inside = 1; next }
        $0 == e { inside = 0; next }
        !inside { print }
        END { if (!done) { if (NR) print ""; emit() } }' > "$out"
    if [[ -e $file ]] && cmp -s "$file" "$out"; then
        skip "$file 的 outpost 區塊已是最新"
        return
    fi
    log "$file：寫入 outpost 區塊"
    run backup_once "$file"
    run replace_file "$out" "$file"
}

# 記錄 outpost 設定的預設版本，才能分辨使用者有沒有自己改過
DEFAULTS_DIR=$HOME/.local/state/outpost/defaults

# choose_default <名稱> <目前的預設> <outpost 的預設>：印出要採用的版本，使用者自己選過的優先
choose_default() {
    local recorded=
    [[ ! -e $DEFAULTS_DIR/$1 ]] || recorded=$(< "$DEFAULTS_DIR/$1")
    if [[ -n $2 && $2 != "$recorded" ]]; then echo "$2"; else echo "$3"; fi
}

# record_default <名稱> <版本>
record_default() {
    [[ $(cat "$DEFAULTS_DIR/$1" 2>/dev/null) == "$2" ]] || run write_default "$1" "$2"
}
write_default() {
    mkdir -p "$DEFAULTS_DIR"
    echo "$2" > "$DEFAULTS_DIR/$1"
}
