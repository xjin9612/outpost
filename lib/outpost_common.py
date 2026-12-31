#!/usr/bin/python3
"""讀取 ~/.config/outpost/config.toml；沒寫的項目用 DEFAULTS。

供 shell 腳本查詢：
  outpost_common.py dirs           每行印出一個要建立的目錄
  outpost_common.py windows-links  要建立 Windows 連結時結束碼為 0，否則為 1
"""
import copy
import math
import os
import sys
import tomllib
from pathlib import Path

DEFAULTS = {
    "dirs": {
        "create": ["~/projects", "~/scripts"],
        "windows_links": True,
    },
    "notify": {
        "telegram_profile": "outpost",
        "idle_minutes": 5,
    },
    "monitor": {
        "tmp": {
            "max_percent": 50,
        },
    },
    "backup": {
        "include": ["~/.config/outpost", "~/.config/tg-bots", "~/.gitconfig", "~/scripts"],
        "exclude": [
            "node_modules", "target", ".venv", "venv", "__pycache__", ".gradle", ".next", ".nuxt", ".turbo",
            ".cache", ".pytest_cache", ".mypy_cache", ".ruff_cache", ".tox",
        ],
    },
}


# 型別正確之外的限制；不符時顯示的說明
LIMITS = {
    "dirs.create": (lambda v: all(p.startswith(("/", "~/")) for p in v), "要以 / 或 ~/ 開頭"),
    "notify.idle_minutes": (lambda v: v > 0 and math.isfinite(v * 60), "要大於 0"),
    "monitor.tmp.max_percent": (lambda v: 0 < v <= 100, "要大於 0，最多 100"),
    "backup.include": (
        lambda v: all(p.startswith("~/") and not {"", ".", ".."} & {*p[2:].removesuffix("/").split("/")} for p in v),
        "要以 ~/ 開頭，不能是整個家目錄，也不能有 .、.. 或連續的 /",
    ),
    "backup.exclude": (lambda v: all(p and "/" not in p for p in v), "只能是名稱，不能有 /"),
}


def config_path() -> Path:
    return Path.home() / ".config" / "outpost" / "config.toml"


def same_kind(default: object, value: object) -> bool:
    # bool 是 int 的子類別，要先分開
    if isinstance(default, bool) or isinstance(value, bool):
        return isinstance(default, bool) and isinstance(value, bool)
    if isinstance(default, int):
        return isinstance(value, (int, float))
    if isinstance(default, list):
        return isinstance(value, list) and all(isinstance(v, str) for v in value)
    return isinstance(value, type(default))


def merge(base: dict, override: dict, where: str = "") -> None:
    for key, value in override.items():
        name = f"{where}{key}"
        if key not in base:
            sys.exit(f"{config_path()}：不認得的設定 {name}")
        if not same_kind(base[key], value):
            sys.exit(f"{config_path()}：{name} 的值不正確：{value!r}")
        if name in LIMITS and not LIMITS[name][0](value):
            sys.exit(f"{config_path()}：{name} 的值不正確：{value!r}，{LIMITS[name][1]}")
        if isinstance(value, dict):
            merge(base[key], value, f"{name}.")
        else:
            base[key] = value


def check_limits(section: str, values: dict) -> None:
    for key, value in values.items():
        limit = LIMITS.get(f"{section}.{key}")
        if limit and not limit[0](value):
            sys.exit(f"{key} 的值不正確：{value!r}，{limit[1]}")


def load_config() -> dict:
    config = copy.deepcopy(DEFAULTS)
    try:
        text = config_path().read_text(encoding="utf-8")
    except FileNotFoundError:
        return config
    try:
        merge(config, tomllib.loads(text))
    except tomllib.TOMLDecodeError as e:
        sys.exit(f"{config_path()}：格式錯誤：{e}")
    return config


if __name__ == "__main__":
    dirs = load_config()["dirs"]
    if sys.argv[1:] == ["dirs"]:
        for path in dirs["create"]:
            print(os.path.expanduser(path))
    elif sys.argv[1:] == ["windows-links"]:
        sys.exit(0 if dirs["windows_links"] else 1)
    else:
        sys.exit(__doc__)
