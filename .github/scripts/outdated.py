#!/usr/bin/env python3
"""列出可以更新的固定版本，以 Markdown 輸出；沒有時不輸出。只採用發佈滿 14 天的版本。

來源查不到或格式不同時結束碼是 1，表示這支腳本或上游有變動，需要處理。
"""
import json
import os
import re
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WAIT_DAYS = 14
RELEASES = {
    "FNM": "Schniz/fnm", "UV": "astral-sh/uv", "YQ": "mikefarah/yq", "RCLONE": "rclone/rclone", "GH": "cli/cli", "STARSHIP": "starship/starship",
}
NPM = {"COREPACK": "corepack", "CF": "cf"}
MANIFEST = "https://raw.githubusercontent.com/microsoft/WSL/master/distributions/DistributionInfo.json"
DISTRO = "Ubuntu-26.04"


def key(version: str) -> tuple[tuple[int, ...], int] | None:
    """正式版的版本號與 + 後面的建置編號；預覽版與認不出的寫法是 None。"""
    m = re.fullmatch(r"v?(\d+(?:\.\d+)*)(?:\+(\d+))?(?:-tem)?", version)
    return (tuple(map(int, m[1].split("."))), int(m[2] or 0)) if m else None


def newest(candidates: dict[str, str | None], now: float) -> str | None:
    """發佈滿 14 天的最新正式版。candidates 是版本與發佈時間，時間是 None 表示來源沒有提供。"""
    def settled(published: str | None) -> bool:
        if published is None:
            return True
        at = datetime.fromisoformat(published)
        return now - (at if at.tzinfo else at.replace(tzinfo=timezone.utc)).timestamp() >= WAIT_DAYS * 86400
    return max((v for v, at in candidates.items() if key(v) and settled(at)), key=key, default=None)


def major(version: str) -> str:
    return version.removeprefix("v").split(".")[0]


def newer(current: str, found: str | None) -> bool:
    """found 比 current 新。來源一個版本都沒有時，視為格式有變動。"""
    if found is None:
        raise ValueError(f"{current}：來源沒有可用的版本")
    return key(found) > key(current)


def read_versions(text: str) -> dict[str, str]:
    return {m[1]: m[2].strip('"') for m in re.finditer(r"^(\w+)=(.+)$", text, re.MULTILINE)}


def by_line(current: list[str], candidates: dict[str, str | None], now: float) -> list[tuple[str, str]]:
    """同時安裝多個主版本時，各自和同一個主版本比較。"""
    pairs = [(v, newest({c: at for c, at in candidates.items() if major(c) == major(v)}, now)) for v in current]
    return [(old, new) for old, new in pairs if newer(old, new)]


def fetch(url: str) -> str:
    headers = {"User-Agent": "outpost-monthly-check"}
    if url.startswith("https://api.github.com/") and os.environ.get("GH_TOKEN"):
        headers["Authorization"] = f"Bearer {os.environ['GH_TOKEN']}"
    with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=30) as response:
        return response.read().decode()


def releases(repo: str) -> dict[str, str]:
    """GitHub Release 的正式版與發佈時間。"""
    found = json.loads(fetch(f"https://api.github.com/repos/{repo}/releases?per_page=50"))
    return {r["tag_name"]: r["published_at"] for r in found if not r["draft"] and not r["prerelease"]}


def check_manifest(text: str) -> None:
    """桌面版依這份清單下載 Ubuntu，格式和 image.rs 讀取的相同。"""
    entries = [e for group in json.loads(text)["ModernDistributions"].values() for e in group]
    source = next(e for e in entries if e["Name"] == DISTRO)["Amd64Url"]
    if not source["Url"].startswith("https://") or not re.fullmatch(r"(0x)?[0-9a-fA-F]{64}", source["Sha256"]):
        raise ValueError(f"{DISTRO} 的下載位置或 SHA256 格式不同：{source}")


def collect(now: float) -> list[tuple[str, str, str]]:
    """每一項是名稱、目前的版本、可以更新到的版本。"""
    versions = read_versions((ROOT / "versions.env").read_text())
    found = []

    def compare(name: str, current: str, candidates: dict[str, str | None]) -> None:
        new = newest(candidates, now)
        if newer(current, new):
            found.append((name, current, new.removeprefix("v")))

    for name, repo in RELEASES.items():
        compare(f"{name}_VERSION", versions[f"{name}_VERSION"], releases(repo))
    for name, package in NPM.items():
        times = json.loads(fetch(f"https://registry.npmjs.org/{package}"))["time"]
        compare(f"{name}_VERSION", versions[f"{name}_VERSION"], times)
    node = {r["version"]: r["date"] for r in json.loads(fetch("https://nodejs.org/dist/index.json"))}
    found += [("NODE_VERSIONS", old, new.removeprefix("v")) for old, new in by_line(versions["NODE_VERSIONS"].split(), node, now)]
    java = dict.fromkeys(v for v in fetch("https://api.sdkman.io/2/candidates/java/linuxx64/versions/all").split(",") if v.endswith("-tem"))
    found += [("JAVA_VERSIONS", old, new) for old, new in by_line(versions["JAVA_VERSIONS"].split(), java, now)]
    compare("MAVEN_VERSION", versions["MAVEN_VERSION"], dict.fromkeys(fetch("https://api.sdkman.io/2/candidates/maven/linuxx64/versions/all").split(",")))
    rust = re.search(r'^channel = "([\d.]+)"$', (ROOT / "rust-toolchain.toml").read_text(), re.MULTILINE)[1]
    compare("rust-toolchain.toml", rust, releases("rust-lang/rust"))
    playwright = re.search(r"PLAYWRIGHT_VERSION: '([\d.]+)'", (ROOT / ".github/workflows/ci.yml").read_text())[1]
    files = json.loads(fetch("https://pypi.org/pypi/playwright/json"))["releases"]
    compare("ci.yml 的 PLAYWRIGHT_VERSION", playwright, {v: f[0]["upload_time_iso_8601"] for v, f in files.items() if f})
    return found


def report(found: list[tuple[str, str, str]]) -> str:
    rows = "\n".join(f"| `{name}` | {old} | {new} |" for name, old, new in found)
    return f"""| 項目 | 目前 | 可以更新到 |
|---|---|---|
{rows}

- 修改 `versions.env` 的版本與 SHA256，CI 的安裝測試通過後合併。SHA256 取自各專案 GitHub Release 的 asset digest。
- 改 `CF_VERSION` 時一併更新 `CF_BEFORE`；改 `NODE_VERSIONS`、`JAVA_VERSIONS` 時確認 `NODE_DEFAULT`、`JAVA_DEFAULT`。
- 改 `rust-toolchain.toml` 時修改 `channel`，CI 的 clippy 與 Rust 測試通過後合併。
- Java 與 Maven 的來源沒有提供發佈日期，請自行確認發佈已滿 {WAIT_DAYS} 天。
"""


def main() -> None:
    check_manifest(fetch(MANIFEST))
    found = collect(time.time())
    if found:
        print(report(found))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError, StopIteration) as e:
        sys.exit(f"檢查沒有完成：{type(e).__name__}: {e}")
