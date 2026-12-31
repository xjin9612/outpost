#!/usr/bin/env bash
. "$(dirname "${BASH_SOURCE[0]}")/../lib/common.sh"

apt_install curl git git-lfs lazygit git-delta

# gh --version 會在家目錄寫入 device-id，改查套件版本
gh_current=$(dpkg-query -W -f='${Version}' gh 2>/dev/null || true)
if [[ $gh_current == "$GH_VERSION" ]]; then
    skip "gh $GH_VERSION"
elif [[ -n $gh_current ]] && dpkg --compare-versions "$gh_current" gt "$GH_VERSION"; then
    keep "gh $gh_current：比 outpost 的 $GH_VERSION 新"
else
    log "安裝 gh $GH_VERSION"
    run fetch "https://github.com/cli/cli/releases/download/v$GH_VERSION/gh_${GH_VERSION}_linux_amd64.deb" "$GH_SHA256" "$WORK/gh.deb"
    run quiet sudo dpkg -i "$WORK/gh.deb"
fi

git_system() {
    local current
    if current=$(git config --system --get "$1" 2>/dev/null); then
        if [[ $current == "$2" ]]; then skip "/etc/gitconfig：$1"; else keep "/etc/gitconfig 的 $1=$current"; fi
    else
        log "/etc/gitconfig：$1=$2"
        run backup_once /etc/gitconfig
        run sudo git config --system "$1" "$2"
    fi
}
git_system core.pager delta
git_system interactive.diffFilter 'delta --color-only'
git_system merge.conflictStyle zdiff3
