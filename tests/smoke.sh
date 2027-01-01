#!/usr/bin/env bash
# 安裝完成後的檢查。要從互動登入 shell 執行：bash -lic tests/smoke.sh
set -uo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
# shellcheck source=../versions.env
. "$ROOT/versions.env"

failed=0
ok()  { printf '   ✓ %s\n' "$*"; }
bad() { printf '   ✗ %s\n' "$*"; failed=1; }
# expect <說明> <預期子字串> <實際>
expect() { if [[ $3 == *"$2"* ]]; then ok "$1"; else bad "$1：預期含「$2」，實際「$3」"; fi; }
# 在新的互動登入 shell 執行，stderr 一併檢查
fresh() { bash -lic "$1" 2>&1 | grep -vE 'cannot set terminal process group|no job control in this shell'; }

for cmd in gpg lsb_release less man ssh ping ip dig nc mtr rsync file curl wget zip unzip xz 7z gcc make \
    vim tmux btop tree ncdu jq sqlite3 rg fd bat eza fzf zoxide shellcheck dos2unix bwrap socat pdftotext opencc \
    chafa ffmpeg magick \
    git git-lfs lazygit delta gh yq open xdg-open shot wcopy wpaste python3 uv uvx fnm node npm yarn cf java mvn psql age rclone starship notify tg-bot outpost outpost-tmp; do
    path=$(type -P "$cmd")
    case $path in
        '') bad "找不到 $cmd" ;;
        /mnt/*) bad "$cmd 是 Windows 端的程式：$path" ;;
    esac
done
(( failed )) || ok '所有指令都在 Linux 端'

expect gh "$GH_VERSION" "$(gh --version | head -1)"
expect uv "$UV_VERSION" "$(uv --version)"
expect yq "$YQ_VERSION" "$(yq --version)"
expect fnm "$FNM_VERSION" "$(fnm --version)"
expect cf "$CF_VERSION" "$(cf --version 2>&1)"
expect starship "$STARSHIP_VERSION" "$(starship --version | head -1)"
expect rclone "$RCLONE_VERSION" "$(rclone version | head -1)"
expect '預設 Node' "v$NODE_DEFAULT" "$(node -v)"
expect Maven "$MAVEN_VERSION" "$(mvn -v | head -1)"
expect '預設 Java' "version \"${JAVA_DEFAULT%%.*}." "$(java -version 2>&1 | head -1)"
for v in $JAVA_VERSIONS; do
    major=${v%%.*}
    [[ $major != 8 ]] || major=1.8
    expect "Java $v" "version \"$major." "$("$HOME/.sdkman/candidates/java/$v/bin/java" -version 2>&1 | head -1)"
done
for v in $NODE_VERSIONS; do
    expect "Node $v 的 yarn" '1.' "$(COREPACK_ENABLE_DOWNLOAD_PROMPT=0 fnm exec --using="$v" yarn -v 2>&1)"
done

work='' deep=''
trap 'rm -rf "$work" "$deep"' EXIT
work=$(mktemp -d) || exit 1
other=${NODE_VERSIONS##* }
mkdir -p "$work/proj/sub" && echo "${other%%.*}" > "$work/proj/.nvmrc"
expect 'cd 自動切換 Node' "v$other" "$(fresh "cd '$work/proj/sub' && node -v")"
expect 'z 自動切換 Node' "v$other" "$(fresh "z '$work/proj' && node -v")"
expect '離開專案回到預設 Node' "v$NODE_DEFAULT" "$(fresh "cd '$work/proj' && cd ~ && node -v" | tail -1)"
expect 'XDG_RUNTIME_DIR 不存在時仍有 node' "v$NODE_DEFAULT" "$(XDG_RUNTIME_DIR=/run/user/none fresh 'node -v')"

out=$(fresh true)
if [[ -z $out ]]; then ok '開新 shell 沒有錯誤訊息'; else bad "開新 shell 有輸出：$out"; fi
# shellcheck disable=SC2016
dup=$(env -i HOME="$HOME" USER="${USER:-}" TERM=xterm PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
    bash -lic 'tr : "\n" <<< "$PATH" | sort | uniq -d' 2> /dev/null)
if [[ -z $dup ]]; then ok 'PATH 沒有重複'; else bad "PATH 重複：$dup"; fi

if ffmpeg -loglevel error -f lavfi -i color=red:size=64x64 -frames:v 1 "$work/a.png" &&
    magick "$work/a.png" "$work/a.webp" && [[ -n $(chafa -f symbols "$work/a.webp") ]]; then
    ok '圖片轉檔與終端機顯示'
else
    bad '圖片轉檔或終端機顯示失敗'
fi

expect 'wsl.conf initTimeout' 'initTimeout=' "$(cat /etc/wsl.conf)"
expect 'wsl.conf systemd' 'systemd=true' "$(cat /etc/wsl.conf)"
expect 'git pager' delta "$(git config --system --get core.pager)"
expect 中文語系 zh_TW.utf8 "$(locale -a)"
expect '系統 python3' '/usr/bin/python3' "$(type -P python3)"
uv venv -q "$work/venv"
expect 'uv 不使用系統的 Python' "$HOME/.local/share/uv/python/" "$(readlink -f "$work/venv/bin/python")"

git init -q -b demo "$work/repo" && touch "$work/repo/new"
prompt=$(cd "$work/repo" && starship prompt)
expect '提示列顯示分支' demo "$prompt"
expect '提示列顯示未追蹤檔案' '?1' "$prompt"
deep=$(mktemp -d -p "$HOME") || exit 1
mkdir -p "$deep/a/b/c/d"
expect '提示列顯示完整路徑' "${deep/#$HOME/\~}/a/b/c/d" "$(cd "$deep/a/b/c/d" && starship prompt)"
# 圖示字型用的是私有區字元；沒有 UTF-8 語系時 grep 會出錯，出錯也算失敗
LC_ALL=C.UTF-8 grep -qP '[\x{E000}-\x{F8FF}\x{F0000}-\x{FFFFD}]' <<< "$prompt"
case $? in
    0) bad '提示列含有 Nerd Font 圖示' ;;
    1) ok '提示列不需要 Nerd Font' ;;
    *) bad '無法檢查提示列的字元' ;;
esac
expect '/tmp 監控' '/tmp（' "$(outpost-tmp status)"
expect '/tmp 監控的 timer 已啟用' 'enabled' "$(systemctl --global is-enabled outpost-tmp.timer)"
if ! type -P docker > /dev/null; then
    echo '   - 沒有安裝 docker，略過'
elif [[ $(readlink -f "$(type -P docker)") != /mnt/* ]]; then
    expect outpost-docker /usr/local/bin/outpost-docker "$(type -P outpost-docker)"
    expect 'Docker Compose' 'version 2.' "$(docker compose version)"
    expect 'Docker Buildx' buildx "$(docker buildx version)"
    expect 'docker 群組' docker "$(getent group docker | grep -w "$(id -un)")"
fi
expect 'scripts 目錄在 PATH' ":$HOME/scripts:" ":$PATH:"

exit "$failed"
