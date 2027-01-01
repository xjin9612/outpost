#!/usr/bin/env bash
. "$(dirname "${BASH_SOURCE[0]}")/../lib/common.sh"

apt_install curl python3

if has_version "$STARSHIP_VERSION" /usr/local/bin/starship --version; then
    skip "starship $STARSHIP_VERSION"
else
    log "安裝 starship $STARSHIP_VERSION"
    run fetch "https://github.com/starship/starship/releases/download/v$STARSHIP_VERSION/starship-x86_64-unknown-linux-gnu.tar.gz" "$STARSHIP_SHA256" "$WORK/starship.tgz"
    run tar -xzf "$WORK/starship.tgz" -C "$WORK" starship
    run sudo install -m 0755 "$WORK/starship" /usr/local/bin/starship
fi

if exists "$HOME/.config/outpost/config.toml"; then
    skip '已有 ~/.config/outpost/config.toml，不覆蓋'
else
    log '寫入 ~/.config/outpost/config.toml'
    run install -D -m 0644 "$ROOT/config/config.toml" "$HOME/.config/outpost/config.toml"
fi

# ~/.profile 只在 ~/.local/bin 存在時才把它加進 PATH
dirs=$("$ROOT/lib/outpost_common.py" dirs)
while IFS= read -r dir; do
    [[ -z $dir || -d $dir ]] || run mkdir -p "$dir"
done <<< "$HOME/.local/bin"$'\n'"$dirs"

# windows_dir <PowerShell 運算式>：印出對應的 WSL 路徑
windows_dir() {
    local path
    path=$(cd / && powershell.exe -NoProfile -NonInteractive -Command \
        "[Console]::OutputEncoding = [Text.Encoding]::UTF8; $1" < /dev/null 2>/dev/null | tr -d '\r')
    [[ -n $path ]] && wslpath -u "$path"
}
# link_windows <連結> <PowerShell 運算式> [create]：create 時先建立不存在的資料夾，上層必須存在
link_windows() {
    local link=$1 target
    if [[ -L $link && ! -e $link ]]; then
        keep "$link：它連到不存在的 $(readlink "$link")。Windows 的資料夾搬走時，執行 rm $link，再執行 outpost update --only shell"
    elif exists "$link"; then
        skip "$link"
    elif target=$(windows_dir "$2") && [[ -e $target && ! -d $target ]]; then
        log "$target 不是資料夾，跳過 $link"
    elif [[ -n $target && ( -d $target || ${3:-} == create && -d $(dirname "$target") ) ]]; then
        [[ -d $target ]] || run mkdir "$target"
        log "連結 $link 到 $target"
        run ln -s "$target" "$link"
    else
        log "查不到 Windows 的資料夾，跳過 $link"
    fi
}
if ! "$ROOT/lib/outpost_common.py" windows-links; then
    skip '設定為不建立 Windows 連結'
elif command -v powershell.exe > /dev/null; then
    link_windows "$HOME/win" "[Environment]::GetFolderPath('UserProfile')"
    link_windows "$HOME/Downloads" "(New-Object -ComObject Shell.Application).NameSpace('shell:Downloads').Self.Path"
    # 搬移過才有這個登錄值。沒有搬移時，Windows 第一次截圖才建立預設的資料夾
    link_windows "$HOME/Screenshots" "\$path = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders').'{B7BEDE81-DF94-4682-A7D8-57A52620B86F}'
        if (!\$path) { \$path = Join-Path ([Environment]::GetFolderPath('MyPictures')) 'Screenshots' }; \$path" create
else
    skip '找不到 powershell.exe，不建立 ~/win、~/Downloads 與 ~/Screenshots'
fi

if exists "$HOME/.config/starship.toml"; then
    skip '已有 ~/.config/starship.toml，不覆蓋'
else
    log '寫入 starship 設定'
    run cp "$ROOT/config/starship.toml" "$HOME/.config/starship.toml"
fi

put_block "$HOME/.bashrc" "$ROOT/config/bashrc.sh"
