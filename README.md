<p align="center">
  <img src="assets/icon/svg/outpost-256.svg" width="128" height="128" alt="outpost">
</p>

<h1 align="center">outpost</h1>

<p align="center">English | <a href="README.zh-TW.md">繁體中文</a></p>

<p align="center">
  <a href="https://github.com/xjin9612/outpost/actions/workflows/ci.yml"><img src="https://github.com/xjin9612/outpost/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/xjin9612/outpost/releases/latest"><img src="https://img.shields.io/github/v/release/xjin9612/outpost" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT"></a>
</p>

Turns a clean Ubuntu 26.04 WSL into a complete development environment. Use the desktop app or the scripts.

<p align="center">
  <img src="docs/screenshots/en.png" width="800" alt="The home page of the desktop app, with the version, backup status and actions of an environment">
</p>

Requirements: Windows 10 or 11, WSL 2.4.4 or later (check with `wsl --version`, update with `wsl --update`), and an x86_64 processor. outpost only supports WSL, not regular Linux machines.

The desktop app is available in English and Traditional Chinese. Messages from the scripts and commands, and the detailed docs, are in Traditional Chinese only.

## Install

### Desktop app

Download `outpost-setup.exe` from the [latest release](https://github.com/xjin9612/outpost/releases/latest), install it and press "Create environment". It also handles updates, backup, restore, moving a whole environment to another PC, disk compaction, Docker cleanup, deleting environments and creating a `.wslconfig`; see [the desktop app](docs/spec/12-desktop.md).

The installer is not signed, so Windows SmartScreen shows a warning. Click "More info", then "Run anyway".

### One-click script

If you'd rather not install an app, download `outpost.cmd` from the [latest release](https://github.com/xjin9612/outpost/releases/latest), double-click it and follow the prompts. You choose the name and the location. Your existing WSL distributions are not affected.

### Manual

1. In PowerShell, create a new WSL distribution and set the account and password when asked:

   ```powershell
   wsl --install Ubuntu-26.04 --name outpost
   ```

   To install it on another drive, add a location, for example `--location D:\WSL\outpost`.

2. Run this in the new distribution. It asks for your password along the way:

   ```bash
   git clone https://github.com/xjin9612/outpost.git ~/.local/share/outpost
   ~/.local/share/outpost/lib/outpost update
   ```

3. Run `wsl --terminate outpost` in PowerShell, then open the terminal again.

The prompt doesn't need a special font. The icons of `eza --icons` need a Nerd Font: the one-click script can install one for you, and you then select it in Windows Terminal.

## What you get

| Category | Tools |
|---|---|
| Node.js | fnm, Node 26 (default) and 24, yarn |
| Java | SDKMAN, Temurin 8, 17, 21 and 25 (default), Maven |
| Python | Python 3, uv |
| Cloud | cf (Cloudflare) |
| git | git, git-lfs, gh, lazygit, delta |
| Command line | ripgrep, fd, bat, eza, fzf, zoxide, btop, jq, yq, tmux, starship and more |
| Containers | Docker Engine, Buildx, Compose |
| Media | ffmpeg, ImageMagick, chafa |

See [the full list](docs/spec/01-tools.md). Versions of tools that don't come from apt are pinned in [versions.env](versions.env). apt packages use the version available on the day you install.

## Usage

| Command | What it does |
|---|---|
| `outpost update` | Update to the latest release |
| `outpost update --only node,java` | Update, but run only the listed steps. `--skip` leaves steps out; `--dry-run` only lists what would be done |
| `outpost export` | Export your personal settings to an encrypted file. Add `--with-ssh` to include `~/.ssh` |
| `outpost import <file>` | Restore from an exported file |
| `outpost import-ssh` | Copy SSH keys from Windows and set the right permissions |
| `outpost-tmp status` | Show how much space `/tmp` uses |
| `outpost-tmp clean` | List items in `/tmp` that haven't been used for 24 hours and delete them after you confirm. See [the full conditions](docs/spec/05-config.md#tmp-監控) |
| `outpost-docker status` | Show the space used by Docker images, volumes and the build cache |
| `outpost-docker clean` | Remove untagged images, the build cache and anonymous volumes after you confirm. See [Docker cleanup](docs/spec/05-config.md#清理-docker) |
| `notify <title> [text]` | Show a Windows notification, and also send it to Telegram when you're away from the computer |
| `shot` | Save the screenshot on the Windows clipboard to a file and print its path, ready to paste into an AI tool in WSL. `shot --last` prints the path of the newest one |
| `<command> \| wcopy`, `wpaste` | Copy text to the Windows clipboard, and print the text on it |
| `tg-bot setup outpost` | Set up a Telegram bot (optional) |

- For Python projects, use `uv venv`, `uv add` and `uv run`. uv only uses the Python versions it downloads and never touches the system `python3`. If you already have `/etc/uv/uv.toml`, your settings are kept.
- Docker can run alongside Docker Desktop, but don't turn on Docker Desktop's WSL integration for outpost.
- What gets exported is set under `[backup]` in `~/.config/outpost/config.toml`. See [updates and backup](docs/spec/11-update-backup.md).
- You get a notification when `/tmp` grows too large. The threshold, the folders and the way you're notified are set in `~/.config/outpost/config.toml`. See [the config file](docs/spec/05-config.md).
- You can run the installation again at any time. Anything already done is skipped.
- Most of your existing settings and commands with the same name are kept. The exceptions are turning on systemd, and the pinned versions of `fnm`, `uv`, `uvx`, `yq`, `rclone` and `starship`. See [the full rules](docs/spec/02-install-script.md#遇到既有內容).
- Before a settings file is changed for the first time, it is backed up as `<name>.outpost-bak`.
- In `~/.bashrc`, outpost only manages the part between `# >>> outpost >>>` and `# <<< outpost <<<`. Put your own settings outside it.

## On the Windows side

| File | Purpose |
|---|---|
| [windows/outpost.cmd](windows/outpost.cmd) | One-click installation |
| [windows/compact.cmd](windows/compact.cmd) | Compacts the WSL virtual disk and gives the space back to Windows. Download `compact.cmd` and `compact.ps1` from [Releases](https://github.com/xjin9612/outpost/releases) into the same folder, then double-click `compact.cmd` |
| [windows/wslconfig.example](windows/wslconfig.example) | Example `.wslconfig`: memory and CPU limits, network mode, background services. The desktop app can create one that suits your PC |

`install.sh` sets up `/etc/wsl.conf` inside WSL. It never changes `.wslconfig` on Windows.

## Folders

| Folder | Contents |
|---|---|
| `scripts/` | `install.sh` and the installation steps |
| `lib/` | Commands installed on the system: `outpost`, `notify`, `tg-bot`, `outpost-tmp`, `outpost-docker`, `open`, `shot`, `wcopy`, `wpaste`, `cf` |
| `config/` | Settings files that get installed |
| `windows/` | Scripts and examples for Windows |
| `desktop/` | The desktop app |
| `tests/` | Installation tests, unit tests and smoke tests |
| `docs/` | Specification and IDE setup |

Read [AGENTS.md](AGENTS.md) before you change this repo.

## Tests

You need Docker:

```bash
tests/run.sh
```

The unit tests don't need Docker: `tests/test_tools.py`. Run the tests for the Windows scripts in Windows PowerShell: `tests/test_windows.ps1`. For the desktop app, see [Development](docs/spec/12-desktop.md#開發). To check an installed environment, use `outpost status`.

## Security

See [SECURITY.md](SECURITY.md) for how to report a vulnerability.

## License

[MIT](LICENSE)
