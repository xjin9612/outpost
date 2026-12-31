#!/usr/bin/env bash
. "$(dirname "${BASH_SOURCE[0]}")/../lib/common.sh"

apt_install ca-certificates gnupg lsb-release locales tzdata less man-db bash-completion \
    openssh-client iputils-ping iproute2 bind9-dnsutils netcat-openbsd mtr-tiny \
    rsync file curl wget zip unzip xz-utils 7zip build-essential

missing=()
for name in zh_TW en_US; do
    locale -a 2>/dev/null | grep -qix "$name.utf8" || missing+=("$name.UTF-8")
done
if (( ${#missing[@]} )); then
    log "產生語系：${missing[*]}"
    run quiet sudo locale-gen "${missing[@]}"
else
    skip '語系已產生'
fi

ini_set /etc/wsl.conf boot systemd true
# 預設只等 systemd 10 秒，逾時就不會建立登入 session，/run/user/<uid> 也不存在
if ini_has /etc/wsl.conf boot initTimeout; then
    skip '/etc/wsl.conf 已有 initTimeout'
else
    ini_set /etc/wsl.conf boot initTimeout 60000
fi
