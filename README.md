# GMM Gitea & Forgejo Issues — Orca Plugin

[![CI](https://github.com/JuanTorchia/gmm-gitea-orca/actions/workflows/ci.yml/badge.svg)](https://github.com/JuanTorchia/gmm-gitea-orca/actions/workflows/ci.yml)
[![Star on GitHub](https://img.shields.io/github/stars/JuanTorchia/gmm-gitea-orca?style=social&label=Star%20on%20GitHub)](https://github.com/JuanTorchia/gmm-gitea-orca)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

Bring **Gitea**, **Forgejo**, and **Codeberg** issues into [Orca](https://orca.dev) as tasks: browse and filter issues in the right sidebar, read full Markdown details, comment or close/reopen issues, and start a new Orca worktree/workspace with an agent straight from any issue.

Open source on [GitHub](https://github.com/JuanTorchia/gmm-gitea-orca). If it helps you, a star helps others find it.

Built and maintained by [Juan Torchia](https://github.com/JuanTorchia) as part of [GMM Software Solutions](https://gmmhub.net/). Unofficial community plugin — not affiliated with Gitea, Forgejo, Codeberg, or Stably AI.

![GMM Gitea & Forgejo Issues overview](assets/cover.png)

---

## Why

Orca already handles Gitea pull requests, reviews, and cloning natively, but Gitea and Forgejo issues are still missing as a task source — one of the most-voted open requests in Orca ([stablyai/orca#4703](https://github.com/stablyai/orca/issues/4703)). Teams hosting their code on self-hosted Gitea, self-hosted Forgejo, or Codeberg can use this plugin today to go straight from an issue to an isolated Orca workspace and coding agent, including across multiple instances at once.

---

## Features

- **Multiple Gitea & Forgejo instances** — connect as many servers as you work with (including subpath installs such as `https://git.example.com/gitea` and custom SSH hosts/ports).
- **Codeberg out of the box** — browse public Codeberg repositories with zero configuration, or add a personal access token for private repositories, **Assigned to me**, and commenting.
- **Automatic workspace remote detection** — detects the focused workspace's Git remotes (`origin`, `upstream`, or additional remotes), matches them to your connected servers, and offers a one-click **Connect** prefilled with the host when an unknown self-hosted server is detected.
- **Repository issues & filters** — filter by **Open / Closed**, **Assigned to me**, multiple **labels** (including organization-level labels), **milestone**, and full-text search, with pagination.
- **All my issues across repositories** — switch to the **My issues** tab to see issues **Assigned to me**, **Created by me**, or **Mentioning me** across every repository on a server.
- **Issue details & quick actions** — render Markdown bodies, view labels, milestone, assignees, and comment count, open the issue in your browser, post comments, and close or reopen issues directly from the sidebar.
- **Start workspace from an issue** — auto-matches the repository to your Orca Git project, generates a clean workspace name (e.g. `12-fix-login-timeout`), prepares an editable prompt with the issue title, body, link, labels, and milestone inside a safe Markdown fence, and launches your preferred agent (or opens a workspace without an agent). Started issues show a **Workspace started** badge and jump straight to **Open workspace**.

| Repository issues & My issues | Issue details & Start workspace | Multi-instance servers |
| --- | --- | --- |
| ![Repository issues and My issues views](docs/images/panel-issues.png) | ![Issue details and Start workspace flow](docs/images/start-workspace.png) | ![Servers connection view](docs/images/servers.png) |

---

## Install

Requires **Orca 1.4.259** or newer.

### From the Orca plugin catalog (once listed)

1. Open **Settings → Plugins** in Orca (or browse the [Orca Plugin Directory](https://onorca.dev/plugins)).
2. Search for **GMM Gitea & Forgejo Issues**, install, and review the requested capabilities.

Or from a terminal (on Linux, use `orca-ide` outside Orca-managed terminals):

```sh
orca plugin install juantorchia.gmm-gitea --catalog community
```

Orca prints the capabilities the plugin requests and an approval fingerprint; re-run with `--approve <fingerprint>` to complete installation.

### From a Git URL

1. In Orca, go to **Settings → Plugins → Add plugin → From a Git URL…**
2. Enter:
   ```text
   https://github.com/JuanTorchia/gmm-gitea-orca
   ```
3. Review and approve the requested capabilities.

Or from a terminal:

```sh
orca plugin install https://github.com/JuanTorchia/gmm-gitea-orca
```

---

## Quick start

1. Open the **Gitea Issues** panel in Orca's right sidebar.
2. Click the gear icon (**Servers**) to connect a Gitea or Forgejo server (or click **Add a token** next to `codeberg.org`).
3. Create a personal access token at `<your-server>/user/settings/applications` (the panel links directly to it once you type your server URL) with these scopes:
   - `read:user` — verify your login for **Assigned to me** and **My issues**
   - `read:repository` — read repositories and discover custom SSH clone hosts
   - `read:issue` (or `write:issue` to comment and close/reopen issues)
   - `read:organization` *(optional)* — include organization-level labels in the label filter
4. Focus any workspace whose Git remote points to a connected server (or Codeberg) to browse its issues, or open **My issues** to see tasks across all repositories.
5. Select an issue, review its description, and click **Start workspace** to create a worktree and launch an agent with the issue prompt.

> **WSL hosts and paired servers**: Orca does not list their projects to plugins, so **Start workspace** cannot offer them. Create those workspaces from Orca's sidebar.

---

## Security & permissions

This plugin runs with the `trusted-worker` execution profile so its Node.js worker can talk to your Gitea/Forgejo servers, read local Git remotes, and start Orca workspaces.

- **Tokens stay in Orca's OS keyring** (`secrets:own`). The plugin refuses to save tokens when no system keyring is available, never puts tokens in plugin storage or logs, never sends them to the UI panel, and uses `redirect: 'manual'` so tokens are never forwarded to unexpected hosts.
- **Custom CA certificates**: for self-hosted instances behind a private CA, start Orca with `NODE_EXTRA_CA_CERTS` or `NODE_USE_SYSTEM_CA=1`.
- **Prompt safety**: issue titles and bodies are wrapped in a dynamically sized Markdown fence and editable before launching an agent.

| Capability | Why it is requested |
| --- | --- |
| `storage:own` | Save connected server metadata (URLs, usernames, SSH hosts — never tokens) and issue-to-workspace links |
| `secrets:own` | Store and read personal access tokens in Orca's encrypted secret store |
| `workspace:read` | Detect the focused workspace's Git remotes and match Orca Git projects |
| `workspace:write` | Open an already-started workspace from an issue |
| `workspace:create` | Create a new worktree/workspace from an issue |
| `agent:launch` | Start your chosen coding agent with the issue prompt when starting a workspace |

---

## Development & testing

No build step or `npm install` is required — Orca transpiles TypeScript and TSX plugin files directly.

```sh
# Generate Orca plugin TypeScript typings in .orca/types/
orca plugin types .

# Run unit, worker, and panel tests
orca plugin test .

# Validate manifest, capabilities, and static panel checks
orca plugin validate .
orca plugin check .
orca plugin inspect .
```

To test locally inside Orca while developing:

```sh
orca plugin dev watch .
```

---

## License

[MIT](LICENSE) © 2026 Juan Torchia
