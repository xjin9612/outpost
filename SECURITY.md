# Security policy

Only the latest release receives security fixes.

Report privately through [GitHub's private vulnerability reporting](https://github.com/xjin9612/outpost/security/advisories/new). Do not open a public issue. Chinese and English are both fine.

Please include:

- The outpost version in WSL: `version` in the output of `outpost status`
- The desktop app version, if you use it: shown on its settings page. It can differ from the version in WSL
- The WSL version: `wsl --version`
- The steps to reproduce the problem
- What an attacker can do with it

Remove account names, paths and tokens from logs before you attach them.

In scope: anything that lets a website, a backup file or another local user run code through outpost, read your passwords, SSH keys or Telegram token, write files outside the restored folders, or make an update install something other than the release you confirmed.

Problems in the tools that outpost installs belong to those projects. If outpost pins a version with a known vulnerability, please do report it here.
