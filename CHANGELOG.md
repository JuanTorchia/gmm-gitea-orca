# Changelog

All notable changes to **GMM Gitea & Forgejo** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2026-12-29

### Updating from 0.1.0

Orca asks you to approve this update, and keeps 0.1.0 running until you do. It adds two things:

- **Show desktop notifications** (`notifications:show`), to tell you when CI or a mirror starts failing and when it works again.
- **A status bar item**, which shows how many of the workflows and mirrors you watch are failing. It appears once you watch a repository.

**Notifications are off.** You turn them on for each repository in **Actions**, with **Notify me about this repository**. Until then the plugin shows none and makes no periodic requests. The rest of the plugin works the same without them. Because of the status bar item, Orca keeps the plugin's worker running while the plugin is enabled.

Your servers, tokens and started workspaces are kept.

### Added

- **Access headers** per server, for instances behind Cloudflare Access or another proxy that asks for sign-in. Their values are kept in the system keyring and sent only to that server. A redirect to a sign-in page now says what to add.
- **Actions** tab with the runs of the focused branch and its pull request, or of the whole repository, their jobs, and the runners. It works with Forgejo 12, Gitea 1.25 and newer.
- Job logs, with what looks like a secret masked, and buttons to run again or cancel, on servers that offer them. The buttons stay off until you allow changes for that server.
- **Fix with an agent** on a failed run: starts an agent with the failed jobs and their logs, in the current workspace or in a new one from the run's branch.
- The state of the repository's push mirrors, with the error of one that fails.
- **New issue**, on servers where you allow changes.
- **Notify me about this repository**, off by default: a notification when CI or a mirror starts failing and when it works again, and the count in the status bar.

### Changed

- The plugin is now called **GMM Gitea & Forgejo**, since it does more than issues. Its panel is **Gitea & Forgejo**, with **Issues**, **My issues** and **Actions**. The identifier is the same, so saved servers and tokens stay.
- Connecting a server again with the token left empty keeps its token. To read it without an account, disconnect it first.

### Fixed

- Read the remotes of projects opened through a `\\wsl.localhost\` or `\\wsl$\` path on Windows, where Git can refuse the folder because another user owns it.
- When no project matches, **Start workspace** now says that Orca does not show plugins the projects on WSL hosts or paired servers.

## [0.1.0] - 2026-12-16

### Added

- Sidebar panel (`Gitea Issues`) for Gitea, Forgejo, and Codeberg issues.
- Multi-instance support with base URL normalization, subpath handling, custom SSH host/port matching, and encrypted token storage via Orca's OS keyring (`orca.secrets`).
- Out-of-the-box Codeberg support for browsing public repositories without an account, plus optional token sign-in.
- Focused workspace Git remote detection (`origin`, `upstream`, and other remotes) with one-click server connection for unknown hosts.
- Repository issue list with Open/Closed filter, Assigned to me, label (repository + organization labels), milestone, full-text search, and pagination.
- Cross-repository **My issues** tab (`Assigned to me`, `Created by me`, `Mentioning me`) across all repositories of a connected server.
- Issue details view with Markdown rendering, labels, milestone, assignees, comment count, browser link, adding comments, and closing/reopening issues.
- **Start workspace** flow that matches the repository to an Orca Git project, generates a clean workspace name from the issue, builds a prompt with issue title/body/link/labels/milestone inside a safe fence, and launches the chosen agent (or starts a workspace without an agent).
- Workspace link tracking so started issues show a **Workspace started** badge and offer **Open workspace**.
