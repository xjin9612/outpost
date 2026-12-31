#!/usr/bin/env bash
. "$(dirname "${BASH_SOURCE[0]}")/../lib/common.sh"

apt_install curl unzip age

if has_version "$RCLONE_VERSION" /usr/local/bin/rclone version; then
    skip "rclone $RCLONE_VERSION"
else
    log "安裝 rclone $RCLONE_VERSION"
    run fetch "https://github.com/rclone/rclone/releases/download/v$RCLONE_VERSION/rclone-v$RCLONE_VERSION-linux-amd64.zip" "$RCLONE_SHA256" "$WORK/rclone.zip"
    run unzip -q -j "$WORK/rclone.zip" '*/rclone' -d "$WORK"
    run sudo install -m 0755 "$WORK/rclone" /usr/local/bin/rclone
fi
