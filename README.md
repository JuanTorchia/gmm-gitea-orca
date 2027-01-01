# GMM Gitea & Forgejo — Orca Plugin

[![CI](https://github.com/JuanTorchia/gmm-gitea-orca/actions/workflows/ci.yml/badge.svg)](https://github.com/JuanTorchia/gmm-gitea-orca/actions/workflows/ci.yml)
[![Star on GitHub](https://img.shields.io/github/stars/JuanTorchia/gmm-gitea-orca?style=social&label=Star%20on%20GitHub)](https://github.com/JuanTorchia/gmm-gitea-orca)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

Work with **Gitea**, **Forgejo**, and **Codeberg** from [Orca](https://orca.dev)'s right sidebar:

- **Issues** — browse and filter them, read, comment, close or reopen, and start a workspace with an agent straight from one.
- **Actions** — follow the CI runs of your branch, read the log of a failed job, and start an agent to fix it.

Open source on [GitHub](https://github.com/JuanTorchia/gmm-gitea-orca). If it helps you, a star helps others find it.

Built and maintained by [Juan Torchia](https://github.com/JuanTorchia) as part of [GMM Software Solutions](https://gmmhub.net/). Unofficial community plugin — not affiliated with Gitea, Forgejo, Codeberg, or Stably AI.

![GMM Gitea & Forgejo overview](assets/cover.png)

---

## Why

Orca already handles Gitea pull requests, reviews, and cloning natively, but Gitea and Forgejo issues are still missing as a task source — one of the most-voted open requests in Orca ([stablyai/orca#4703](https://github.com/stablyai/orca/issues/4703)). Teams hosting their code on self-hosted Gitea, self-hosted Forgejo, or Codeberg can use this plugin today to go straight from an issue to an isolated Orca workspace and coding agent, including across multiple instances at once.

---

## Features

- **Multiple Gitea & Forgejo instances** — connect as many servers as you work with (including subpath installs such as `https://git.example.com/gitea` and custom SSH hosts/ports).
- **Servers behind an access proxy** — add the headers that Cloudflare Access or another proxy asks for; they are kept in the system keyring and sent only to that server.
- **Codeberg out of the box** — browse public Codeberg repositories with zero configuration, or add a personal access token for private repositories, **Assigned to me**, and commenting.
- **Automatic workspace remote detection** — detects the focused workspace's Git remotes (`origin`, `upstream`, or additional remotes), matches them to your connected servers, and offers a one-click **Connect** prefilled with the host when an unknown self-hosted server is detected.
- **Repository issues & filters** — filter by **Open / Closed**, **Assigned to me**, multiple **labels** to include or exclude (including organization-level labels), **milestone**, and full-text search, with pagination.
- **All my issues across repositories** — switch to the **My issues** tab to see issues **Assigned to me**, **Created by me**, or **Mentioning me** across every repository on a server.
- **Issue details & quick actions** — render Markdown bodies, view labels, milestone, assignees, and comment count, open the issue in your browser, create issues once you allow changes for that server, post comments, and close or reopen issues directly from the sidebar.
- **Actions** — see the CI runs of the focused branch and its open pull request, or of the whole repository, with their jobs, the log of a failed one and the state of the runners. Run them again or cancel them once you allow changes for that server.
- **Mirrors** — see when the server last pushed the repository to its mirrors, such as GitHub, and why a push failed.
- **Notifications** *(opt-in, per repository)* — get told when CI or a mirror starts failing and when it works again, with the count of what fails in Orca's status bar.
- **Fix a failed run with an agent** — start an agent with the failed jobs and the end of their logs, in the current workspace when it is on that branch, or in a new workspace from it. You read and edit the prompt first.
- **Start workspace from an issue** — auto-matches the repository to your Orca Git project, generates a clean workspace name (e.g. `12-fix-login-timeout`), prepares an editable prompt with the issue title, body, link, labels, and milestone inside a safe Markdown fence, and launches your preferred agent (or opens a workspace without an agent). Started issues show a **Workspace started** badge and jump straight to **Open workspace**.

| Repository issues & My issues | Issue details & Start workspace | Actions & failed runs | Multi-instance servers |
| --- | --- | --- | --- |
| ![Repository issues and My issues views](docs/images/panel-issues.png) | ![Issue details and Start workspace flow](docs/images/start-workspace.png) | ![Actions runs and a failed run with its log](docs/images/actions.png) | ![Servers connection view](docs/images/servers.png) |

---

## Community

Ask questions and shape larger ideas in [Discussions](https://github.com/JuanTorchia/gmm-gitea-orca/discussions), start with a [good first issue](https://github.com/JuanTorchia/gmm-gitea-orca/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22), or see the [community board](https://github.com/JuanTorchia/gmm-gitea-orca/issues/15) for the maintained work list. Read the [contribution guide](CONTRIBUTING.md) before claiming a task or opening a pull request.

---

## Install

Requires **Orca 1.4.259** or newer.

### From the Orca Plugin Directory

The plugin is listed in the [Orca Plugin Directory](https://www.onorca.dev/plugins/JuanTorchia/gmm-gitea-orca) as a reviewed catalog release.

1. Open **Settings → Plugins** in Orca.
2. On a fresh profile where no plugin catalogs are configured yet, add the **Community** marketplace/catalog first so directory plugins appear in search.
3. Search for **GMM Gitea & Forgejo** and click **Install**.
4. Before approving, review the **source** (`JuanTorchia/gmm-gitea-orca`), **version**, **worker access** (`trusted-worker`), and **requested capabilities** (listed under [Security & permissions](#security--permissions)).

Or from a terminal (on Linux, use `orca-ide` outside Orca-managed terminals):

```sh
orca plugin install juantorchia.gmm-gitea --catalog community
```

If a fresh profile does not have the `community` catalog yet, add it in **Settings → Plugins** before running the command above. Orca prints the requested capabilities, source, version, worker profile, and an approval fingerprint; re-run with `--approve <fingerprint>` to complete installation.

### From a Git URL (unreleased `main` or direct install)

Use the Git URL only when you want to install directly from GitHub or test unreleased changes on `main` that are not yet in the catalog release:

1. In Orca, go to **Settings → Plugins → Add plugin → From a Git URL…**
2. Enter:
   ```text
   https://github.com/JuanTorchia/gmm-gitea-orca
   ```
3. Review the source, version, `trusted-worker` profile, and requested capabilities before approving.

Or from a terminal:

```sh
orca plugin install https://github.com/JuanTorchia/gmm-gitea-orca
```

### Updating from 0.1

Orca asks you to approve the update because it adds desktop notifications and a status bar item, and keeps the old version running until you do. Notifications are off until you turn them on for a repository in **Actions**. Your servers and tokens are kept.

---

## Quick start

1. Open the **Gitea & Forgejo** panel in Orca's right sidebar.
2. Click the gear icon (**Servers**) to connect a Gitea or Forgejo server (or click **Add a token** next to `codeberg.org`).
3. Create a personal access token at `<your-server>/user/settings/applications` (the panel links directly to it once you type your server URL) with these scopes:
   - `read:user` — verify your login for **Assigned to me** and **My issues**
   - `read:repository` — read repositories and discover custom SSH clone hosts
   - `read:issue` (or `write:issue` to create, comment and close/reopen issues)
   - `read:organization` *(optional)* — include organization-level labels in the label filter
4. Focus any workspace whose Git remote points to a connected server (or Codeberg) and use **Issues** and **Actions** for that repository, or open **My issues** to see tasks across all repositories.
5. Select an issue, review its description, and click **Start workspace** to create a worktree and launch an agent with the issue prompt.

> **WSL hosts and paired servers**: Orca does not list their projects to plugins, so **Start workspace** cannot offer them. Create those workspaces from Orca's sidebar.

### Servers behind Cloudflare Access or another proxy

If your server sits behind a proxy that asks for sign-in, API calls get its sign-in page instead of an answer. There are two ways in:

- **Access headers.** When you connect the server, open **Access headers** and add what the proxy asks for. For Cloudflare Access, create a service token, allow it with a policy whose action is **Service Auth**, and fill in `CF-Access-Client-Id` and `CF-Access-Client-Secret`. You still need a Gitea or Forgejo token.
- **An SSH tunnel**, when you would rather not create a service token and can reach the server's machine over SSH. Forward a local port to the server's HTTP port, then connect `http://127.0.0.1:3000` in the panel:

  ```sh
  ssh -N -L 127.0.0.1:3000:127.0.0.1:3000 you@server.example.com
  ```

  The panel works while the tunnel is up. Workspaces with SSH remotes are still recognized, because the server says which SSH host it uses.

### What Actions needs from the server

The panel asks the server for its version and shows only what that version can answer:

| | Forgejo | Gitea |
| --- | --- | --- |
| Runs of a branch, pull request or repository | 12 | 1.25 |
| Jobs of a run | 16 (from 12, only the jobs that started) | 1.25 |
| Logs | 16 (only the failed step, from 17) | 1.25 |
| Cancel a run | 16 | 28 |
| Run again, all of it or one job | 17 | 1.26 |

`read:repository` is enough to read all of it. Runners are shown only to the owner of the repository, and mirrors to its administrators. Running again and cancelling need `write:repository`, and stay off until you turn on **Allow changes from this panel** for that server under **Servers**.

---

## Security & permissions

This plugin runs with the `trusted-worker` execution profile so its Node.js worker can talk to your Gitea/Forgejo servers, read local Git remotes, and start Orca workspaces.

- **Tokens and access headers stay in Orca's OS keyring** (`secrets:own`). The plugin refuses to save them when no system keyring is available, never puts them in plugin storage or logs, and never sends saved ones to the UI panel. They go only to the server they were saved for: redirects are not followed.
- **Custom CA certificates**: for self-hosted instances behind a private CA, start Orca with `NODE_EXTRA_CA_CERTS` or `NODE_USE_SYSTEM_CA=1`.
- **Logs**: only the end of a log is read. Terminal codes and invisible characters are removed, and what looks like a secret is masked. That is a second net under the server's own masking, not a guarantee.
- **Prompt safety**: issue titles and bodies, and the names and logs of failed runs, are wrapped in a dynamically sized Markdown fence and editable before launching an agent.

| Capability | Why it is requested |
| --- | --- |
| `storage:own` | Save connected server metadata (URLs, usernames, SSH hosts and access header names — never tokens or header values) links from issues and runs to their workspaces, and the repositories you watch with their last results |
| `secrets:own` | Store and read personal access tokens and access headers in Orca's encrypted secret store |
| `workspace:read` | Detect the focused workspace's Git remotes and match Orca Git projects |
| `workspace:write` | Open an already-started workspace from an issue or run |
| `workspace:create` | Create a new worktree/workspace from an issue or run |
| `agent:launch` | Start your chosen coding agent with the prompt you reviewed, in a new workspace or the current one |
| `notifications:show` | Tell you when CI or a mirror of a repository you chose to watch starts failing or works again. Off until you turn it on for that repository |

The status bar item makes Orca keep the plugin's worker running while the plugin is enabled, instead of stopping it when idle. It asks the servers of the repositories you watch once a minute, and nothing when you watch none.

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
