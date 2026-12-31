#!/usr/bin/env bash
. "$(dirname "${BASH_SOURCE[0]}")/../lib/common.sh"

apt_install python3

LIB=/usr/local/lib/outpost
UNITS=/usr/local/lib/systemd/user
install_file "$ROOT/lib/outpost_common.py" "$LIB/outpost_common.py" 0644
for name in outpost notify tg-bot outpost-tmp; do
    install_file "$ROOT/lib/$name" "$LIB/$name" 0755
    link_file "$LIB/$name" "/usr/local/bin/$name"
done
reload=0
for unit in outpost-tmp.service outpost-tmp.timer; do
    cmp -s "$ROOT/config/systemd/$unit" "$UNITS/$unit" || reload=1
    install_file "$ROOT/config/systemd/$unit" "$UNITS/$unit" 0644
done

if [[ -L /etc/systemd/user/timers.target.wants/outpost-tmp.timer ]]; then
    skip 'outpost-tmp.timer 已啟用'
else
    log '啟用 outpost-tmp.timer'
    run quiet sudo systemctl --global enable outpost-tmp.timer
fi
# 目前的登入 session 不會自動載入新的單元
if [[ $(systemctl --user is-enabled outpost-tmp.timer 2>/dev/null) == masked* ]]; then
    keep '已停用的 outpost-tmp.timer'
elif systemctl --user is-active --quiet default.target 2>/dev/null; then
    (( ! reload )) || run systemctl --user daemon-reload
    if (( reload )) || ! systemctl --user is-active --quiet outpost-tmp.timer; then
        run systemctl --user restart outpost-tmp.timer
    fi
fi
