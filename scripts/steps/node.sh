#!/usr/bin/env bash
. "$(dirname "${BASH_SOURCE[0]}")/../lib/common.sh"

FNM=/usr/local/bin/fnm
export FNM_DIR=$HOME/.local/share/fnm

apt_install curl unzip jq

if has_version "$FNM_VERSION" "$FNM" --version; then
    skip "fnm $FNM_VERSION"
else
    log "安裝 fnm $FNM_VERSION"
    run fetch "https://github.com/Schniz/fnm/releases/download/v$FNM_VERSION/fnm-linux.zip" "$FNM_SHA256" "$WORK/fnm.zip"
    run unzip -q "$WORK/fnm.zip" -d "$WORK"
    run sudo install -m 0755 "$WORK/fnm" "$FNM"
fi

# npm 套件目錄裡的版本；沒有安裝時為空
package_version() { jq -r .version "$1/package.json" 2>/dev/null || true; }

# 第一次 fnm install 會順便設定預設版本，要在安裝前先決定
node_current=
[[ ! -d $FNM_DIR/aliases/default ]] || node_current=$(basename "$(dirname "$(readlink -f "$FNM_DIR/aliases/default")")")
node_default=$(choose_default node "${node_current#v}" "$NODE_DEFAULT")
for version in $NODE_VERSIONS; do
    bin=$FNM_DIR/node-versions/v$version/installation/bin
    if [[ -x $bin/node ]]; then
        skip "Node $version"
    else
        log "安裝 Node $version"
        run quiet "$FNM" install "$version"
    fi
    if [[ $(package_version "$bin/../lib/node_modules/corepack") == "$COREPACK_VERSION" ]]; then
        skip "Node $version 的 Corepack $COREPACK_VERSION"
    else
        log "Node $version：安裝 Corepack $COREPACK_VERSION"
        run quiet "$FNM" exec --using="$version" npm install -g "corepack@$COREPACK_VERSION"
    fi
    if [[ -e $bin/yarn ]]; then
        skip "Node $version 的 yarn"
    else
        run "$FNM" exec --using="$version" corepack enable yarn
    fi
done

if [[ ${node_current#v} == "$node_default" ]]; then
    skip "預設 Node $node_default"
else
    run quiet "$FNM" default "$node_default"
fi
if [[ $node_default == "$NODE_DEFAULT" ]]; then
    record_default node "$NODE_DEFAULT"
else
    keep "預設 Node $node_default：outpost 的預設是 $NODE_DEFAULT"
fi

# cf 裝在自己的目錄並固定用預設 Node，切換專案的 Node 版本時仍可使用
CF_DIR=$HOME/.local/share/cf
if [[ $(package_version "$CF_DIR/lib/node_modules/cf") == "$CF_VERSION" ]]; then
    skip "cf $CF_VERSION"
else
    log "安裝 cf $CF_VERSION"
    run quiet "$FNM" exec --using="$NODE_DEFAULT" npm install -g --prefix "$CF_DIR" --before="$CF_BEFORE" "cf@$CF_VERSION"
fi
# Cloud Foundry 的 CLI 也叫 cf
other=$(type -aP cf | grep -vE '^(/usr/local/bin/cf$|/mnt/)' | head -1 || true)
if [[ -n $other ]]; then
    keep "已有的 $other，不建立 Cloudflare 的 cf 指令"
else
    install_file "$ROOT/lib/cf" /usr/local/lib/outpost/cf 0755
    link_file /usr/local/lib/outpost/cf /usr/local/bin/cf
fi
