# Changelog

All notable changes to outpost are documented here.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.3.1] - 2027-01-02

### Desktop app
- Buttons in the same group have the same width when there is room. Less common actions are on the left
- Compacting, exporting, deleting, cleaning up Docker and reading an environment show how long they have taken
- The commands to install, update or repair WSL, to copy SSH keys and to restore folder links have a copy button
- The update page has a cancel button
- The download button in the settings shows the new version and the red dot, instead of a separate text
- An environment that is not ready no longer has the green dot of a running one
- More consistent spacing and alignment, and titles stay in place when you switch tabs or steps
- The dot for a new version and the check boxes are visible in the high contrast mode of Windows

### Fixed
- After you start an installation or an update, you can no longer cancel or go back while it is starting. It looked cancelled but still ran

## [1.3.0] - 2027-01-01

### Desktop app
- Shows a red dot on the settings button when a new version of the app can be downloaded
- Recommends turning off sparse mode when you compact a sparse disk. Shows the command and how much space the disk takes up until you compact it

## [1.2.0] - 2027-01-01

### Desktop app
- Keeps the downloaded Ubuntu image, about 400 MB, so that new environments don't download it again. You can delete it in the settings
- Continues an interrupted Ubuntu download, and shows the size and the percentage
- Moves a whole environment to another PC: export it to one file under "Backup and restore", then choose "Create from a file" on the other PC. The file is not encrypted

### Fixed
- Stopping while an environment is being created never deletes another WSL with the same name. If Windows is still importing, the home page shows it, and you can continue or delete it afterwards
- When the app was closed by force while creating an environment, creating another one no longer makes it forget the first

## [1.1.0] - 2027-01-01

### Commands
- `shot` saves the screenshot on the Windows clipboard to `~/Screenshots` and prints its path. `~/Screenshots` links to the Windows screenshots folder
- `wcopy` and `wpaste` copy text to and from the Windows clipboard

### Desktop app
- Deletes an environment after you type its name, and tells you when its files could not be deleted
- Turns off the browser's right-click menu and the shortcuts for reload and print
- Shows a progress bar with the number of steps done
- Shows how much of Ubuntu has been downloaded while the WSL environment is being created
- Marks Docker as skipped when another WSL already runs a Docker service, and explains how to install it later
- Renames the two logs to "Log of this run" and "Log history". The history opens the current run when you come from the progress page
- The `.wslconfig` page shows what WSL and Windows get with each choice, and leaves out choices that make no difference on your PC

### Fixed
- The log history opens while a backup, a cleanup or another task is still running
- When a linked Windows folder has moved, the installer says how to recreate the link
- The environment details no longer list fnm's download folder as a Node.js version
- Docker cleanup says that Docker is not installed, instead of unreachable, when only the Windows command of Docker Desktop is found

## [1.0.0] - 2027-01-01

First release.

### Installation
- Turns a clean Ubuntu 26.04 WSL into a development environment: Node.js, Java, Python, git, Docker and common command-line tools
- Three ways to install: the desktop app, the one-click script `outpost.cmd`, or by hand
- Every step can run again. What is already done is skipped, and most of your existing settings are kept
- Versions that don't come from apt are pinned. Downloads from GitHub Releases are checked against their SHA256

### Commands
- `outpost update` installs the latest release, and `outpost status` shows what is installed and what is missing
- `outpost export` and `outpost import` back up and restore your personal settings in an encrypted file
- `outpost import-ssh` copies SSH keys from Windows and sets the right permissions
- `outpost-docker` removes unused Docker data, and `outpost-tmp` cleans up `/tmp`, after you confirm
- `notify` shows a Windows notification, and can send it to Telegram while you are away

### Desktop app
- Creates, updates, backs up, restores and compacts environments, and cleans up Docker, in English and Traditional Chinese
- An installation that stops halfway can be continued
- Suggests a `.wslconfig` that suits your PC and how you use it. It never changes your existing file
- Every operation keeps a log that you can read in the app

[Unreleased]: https://github.com/xjin9612/outpost/compare/v1.3.1...HEAD
[1.3.1]: https://github.com/xjin9612/outpost/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/xjin9612/outpost/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/xjin9612/outpost/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/xjin9612/outpost/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/xjin9612/outpost/releases/tag/v1.0.0
