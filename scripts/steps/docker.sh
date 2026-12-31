#!/usr/bin/env bash
. "$(dirname "${BASH_SOURCE[0]}")/../lib/common.sh"

# Docker Desktop 提供的 docker 也能用它清理
install_file "$ROOT/lib/outpost-docker" /usr/local/lib/outpost/outpost-docker 0755
link_file /usr/local/lib/outpost/outpost-docker /usr/local/bin/outpost-docker

if [[ $(readlink -f /usr/bin/docker 2>/dev/null) == /mnt/wsl/docker-desktop/* ]]; then
    skip '這個 WSL 已由 Docker Desktop 提供 docker，不另外安裝'
    exit 0
fi
# 所有 WSL 2 發行版共用同一個網路，兩個 Docker 服務會互相破壞網路規則。
# Docker Desktop 的服務在自己的網路裡，不受影響。
# 用 socket 判斷，因為服務停止後 docker0 網卡仍會留著
if grep -q '/run/docker/libnetwork/' /proc/net/unix && ! pgrep -x dockerd > /dev/null; then
    omit '另一個 WSL 正在執行 Docker 服務，不另外安裝。停用它之後執行 install.sh --only docker'
    exit 0
fi

# 這些套件和 Ubuntu 的 docker.io 衝突，並存時 apt 會移除其中一方
existing=$(dpkg-query -W -f='${db:Status-Status} ${Package}\n' docker-ce docker-ce-cli containerd.io \
    docker-buildx-plugin docker-compose-plugin docker-desktop moby-engine podman-docker 2>/dev/null | sed -n 's/^installed //p' || true)
if [[ -z $existing && $(dpkg-query -W -f='${db:Status-Status}' docker.io 2>/dev/null) != installed ]]; then
    # snap 或手動安裝的 docker；/mnt 底下的是 Windows 的指令
    existing=$(type -aP docker | grep -v '^/mnt/' | head -1 || true)
fi
if [[ -n $existing ]]; then
    keep "已有的 Docker（${existing//$'\n'/、}），不安裝 docker.io"
    exit 0
fi

apt_install docker.io docker-buildx docker-compose-v2

if id -nG "$USER" | tr ' ' '\n' | grep -qx docker; then
    skip "$USER 已在 docker 群組"
elif getent group docker | cut -d: -f4 | tr ',' '\n' | grep -qx "$USER"; then
    skip "$USER 已加入 docker 群組，重新登入後生效"
else
    log "把 $USER 加入 docker 群組，重新登入後生效"
    run sudo usermod -aG docker "$USER"
fi
