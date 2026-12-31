# 這個區塊由 outpost 的 install.sh 管理，重跑時整段替換；自己的設定請寫在區塊外
case ":$PATH:" in
    *":$HOME/scripts:"*) ;;
    *) PATH="$HOME/scripts:$PATH" ;;
esac
export BROWSER=open

command -v fzf > /dev/null && eval "$(fzf --bash)"
command -v zoxide > /dev/null && eval "$(zoxide init bash)"
command -v starship > /dev/null && eval "$(starship init bash)"

# 進入有 .nvmrc 或 .node-version 的目錄時自動切換 Node
if command -v fnm > /dev/null; then
    if [ -d "${XDG_RUNTIME_DIR:-}" ]; then
        eval "$(fnm env --use-on-cd --version-file-strategy=recursive --shell bash)"
    else
        # XDG_RUNTIME_DIR 指向不存在的目錄時 fnm 會失敗，移除後改用家目錄
        eval "$(env -u XDG_RUNTIME_DIR fnm env --use-on-cd --version-file-strategy=recursive --shell bash)"
    fi
    # zoxide 的 z 不經過 fnm 包裝的 cd，要另外觸發切換
    if declare -F __zoxide_cd __fnm_use_if_file_found > /dev/null; then
        __zoxide_cd() { \builtin cd -- "$@" && __fnm_use_if_file_found; }
    fi
fi

export SDKMAN_DIR="$HOME/.sdkman"
[ -s "$SDKMAN_DIR/bin/sdkman-init.sh" ] && . "$SDKMAN_DIR/bin/sdkman-init.sh"
