#!/usr/bin/env bash
. "$(dirname "${BASH_SOURCE[0]}")/../lib/common.sh"

apt_install curl python3 python3-venv

if has_version "$UV_VERSION" /usr/local/bin/uv --version && [[ -x /usr/local/bin/uvx ]]; then
    skip "uv $UV_VERSION"
else
    log "安裝 uv $UV_VERSION"
    run fetch "https://github.com/astral-sh/uv/releases/download/$UV_VERSION/uv-x86_64-unknown-linux-gnu.tar.gz" "$UV_SHA256" "$WORK/uv.tgz"
    run tar -xzf "$WORK/uv.tgz" -C "$WORK" --strip-components=1
    run sudo install -m 0755 "$WORK/uv" "$WORK/uvx" /usr/local/bin/
fi

if ! exists /etc/uv/uv.toml; then
    install_file "$ROOT/config/uv.toml" /etc/uv/uv.toml 0644
elif cmp -s "$ROOT/config/uv.toml" /etc/uv/uv.toml; then
    skip /etc/uv/uv.toml
else
    keep '已有的 /etc/uv/uv.toml；outpost 的設定是 python-preference = "only-managed"'
fi
