#!/usr/bin/env bash
. "$(dirname "${BASH_SOURCE[0]}")/../lib/common.sh"

apt_install curl vim tmux btop tree ncdu jq sqlite3 ripgrep fd-find bat eza fzf zoxide shellcheck \
    dos2unix bubblewrap socat poppler-utils opencc chafa ffmpeg imagemagick

# Ubuntu 為避免撞名改了指令名稱，補回原名
for pair in bat:batcat fd:fdfind; do
    link_file "/usr/bin/${pair##*:}" "/usr/local/bin/${pair%%:*}"
done

if has_version "$YQ_VERSION" /usr/local/bin/yq --version; then
    skip "yq $YQ_VERSION"
else
    log "安裝 yq $YQ_VERSION"
    run fetch "https://github.com/mikefarah/yq/releases/download/v$YQ_VERSION/yq_linux_amd64" "$YQ_SHA256" "$WORK/yq"
    run sudo install -m 0755 "$WORK/yq" /usr/local/bin/yq
fi

install_file "$ROOT/lib/open" /usr/local/lib/outpost/open 0755
link_file /usr/local/lib/outpost/open /usr/local/bin/open
link_file /usr/local/lib/outpost/open /usr/local/bin/xdg-open
for name in shot wcopy wpaste; do
    install_file "$ROOT/lib/$name" "/usr/local/lib/outpost/$name" 0755
    link_file "/usr/local/lib/outpost/$name" "/usr/local/bin/$name"
done
