#!/usr/bin/env bash
. "$(dirname "${BASH_SOURCE[0]}")/../lib/common.sh"

export SDKMAN_DIR=$HOME/.sdkman
CANDIDATES=$SDKMAN_DIR/candidates

apt_install curl zip unzip

install_sdkman() {
    # rcupdate=false：shell 設定由 shell 步驟統一寫入
    curl -fsSL --retry 3 'https://get.sdkman.io?ci=true&rcupdate=false' -o "$WORK/sdkman.sh" || die 'SDKMAN 下載失敗'
    quiet bash "$WORK/sdkman.sh"
}

# sdk 是 shell 函式，且不相容 set -eu
sdk_run() (
    set +eu
    # shellcheck source=/dev/null
    . "$SDKMAN_DIR/bin/sdkman-init.sh"
    sdk "$@" < /dev/null
)

if [[ -s $SDKMAN_DIR/bin/sdkman-init.sh ]]; then
    skip SDKMAN
else
    log '安裝 SDKMAN'
    run install_sdkman
fi

sdk_fetch() { sdk_run install "$1" "$2" && [[ -d $CANDIDATES/$1/$2 ]]; }

sdk_install() {
    if [[ -d $CANDIDATES/$1/$2 ]]; then
        skip "$1 $2"
        return
    fi
    log "安裝 $1 $2"
    run quiet retry sdk_fetch "$1" "$2"
}

# 目前的預設版本；沒有設定或版本已移除時為空
sdk_current() { [[ ! -d $CANDIDATES/$1/current ]] || basename "$(readlink -f "$CANDIDATES/$1/current")"; }

# sdk_default <名稱> <要採用的版本> <outpost 的預設>
sdk_default() {
    if [[ $(sdk_current "$1") == "$2" ]]; then
        skip "預設 $1 $2"
    else
        run quiet sdk_run default "$1" "$2"
    fi
    if [[ $2 == "$3" ]]; then record_default "$1" "$3"; else keep "預設 $1 $2：outpost 的預設是 $3"; fi
}

# sdk install 會順便改掉預設版本，要在安裝前先決定
java_default=$(choose_default java "$(sdk_current java)" "$JAVA_DEFAULT")
maven_default=$(choose_default maven "$(sdk_current maven)" "$MAVEN_VERSION")
for version in $JAVA_VERSIONS; do sdk_install java "$version"; done
sdk_default java "$java_default" "$JAVA_DEFAULT"
sdk_install maven "$MAVEN_VERSION"
sdk_default maven "$maven_default" "$MAVEN_VERSION"
