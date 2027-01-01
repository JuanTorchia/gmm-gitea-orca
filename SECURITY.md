# Security Policy

This document describes the security-relevant behavior verified in GMM Gitea & Forgejo `v0.2.0` and the current `main` branch. The manifest and requested capabilities are identical in those two revisions. This is a description of the present implementation, not a guarantee that the software is free of defects.

For what data the plugin handles, where it is kept, and how to remove it, see [PRIVACY.md](PRIVACY.md).

## Reporting a vulnerability

Do not put vulnerability details, reproduction steps, proof of concept, affected repository or server names, logs, screenshots, personal data, or secrets in a public issue, discussion, pull request, or attachment.

First open this repository's **Security** tab and look for **Report a vulnerability**. GitHub private vulnerability reporting was checked through GitHub's read-only public API on 2027-01-01, without changing the repository setting, and returned `enabled: false`. No private security address or other private reporting channel is published by this project.

If the Security tab still offers no private reporting method, open the [Private security contact request](https://github.com/JuanTorchia/gmm-gitea-orca/issues/new?template=security_contact.yml) form. That issue is public: use it only to ask which private channel the maintainer prefers, and wait for a verified answer before sharing any security information. The project does not promise a response time or embargo period.

If a credential has already been exposed, revoke or rotate it at its issuer first. Deleting a public post, disconnecting a server from this plugin, or removing a local secret does not revoke the credential and cannot remove copies from notifications, caches, or mirrors.

Ordinary bugs and feature requests belong in the repository's public issue forms after all private information has been removed. Conduct and abuse reports follow the process in [CONTRIBUTING.md](CONTRIBUTING.md#community-standards).

## Execution and trust boundary

The manifest uses Orca's `trusted-worker` execution mode. Orca runs `src/worker.ts` in a separate Node.js process with the operating-system account's access on the Orca host. The declared capabilities govern calls into Orca, but they do not sandbox Node.js file, process, or network access.

The verified worker behavior is narrower than that general authority:

- It makes HTTP API requests to the Gitea, Forgejo, or Codeberg server selected by the user. The panel does not make those API requests itself.
- It invokes `git -C <workspace-or-project-path> remote -v` with `execFile`, without a shell, to recognize repositories. Each call has a five-second timeout and at most eight project reads run concurrently.
- It asks Orca for project and workspace lists, creates or opens workspaces, launches a selected agent, updates the plugin's status-bar item, and shows opt-in desktop notifications.
- It uses only plugin-owned storage and secret namespaces through Orca.

Because it is a trusted worker, review changes to network destinations, child processes, filesystem access, capabilities, storage formats, and agent prompts as security-sensitive changes. [CONTRIBUTING.md](CONTRIBUTING.md) requires prior discussion for those changes.

## Declared capabilities

Every capability declared in `orca-plugin.json` has a corresponding use in 0.2.0 and `main`; none is currently removable without dropping or redesigning a documented feature. Orca may describe broader authority for a capability than the calls this plugin currently makes.

| Capability | Verified use | Relevant limit |
| --- | --- | --- |
| `storage:own` | Stores server metadata, watched-repository state, issue/run-to-workspace links, and persisted panel preferences in the plugin's own storage. | The worker uses only its own namespace. Tokens and access-header values are not put there. |
| `secrets:own` | Reads, writes, and deletes server tokens and access-header values using Orca's plugin-owned encrypted secret storage. | A new token or access header is refused unless Orca reports `os-keyring` protection. The plugin never sends saved secret values to the panel. |
| `workspace:read` | Lists projects and workspaces, reads their paths and branches, and inspects local Git remotes to match a repository. | Remote-host workspace paths are not inspected. Only `git remote -v` is run; remote credentials, if present in a URL, are discarded by parsing and are not intentionally stored. |
| `workspace:write` | Opens a workspace previously linked to an issue or run, and opens a current workspace after launching an agent. | The present code does not rename workspaces, hide projects, edit files, run Orca commands, or manipulate terminals through this capability, although Orca's capability description may authorize more. |
| `workspace:create` | Creates a worktree/workspace from a selected project, optional base branch, name, and optional reviewed agent prompt. | Workspace creation can run setup behavior configured for the selected Orca project; that behavior belongs to the project/Orca configuration, not this repository. |
| `agent:launch` | Starts the selected agent in a new workspace or in a current workspace that is rechecked to be on the requested repository and branch. | Launching is a user action from an editable form. Agent behavior and further network/tool access are controlled by Orca and the selected agent, not by this plugin. |
| `notifications:show` | Shows failure and recovery notifications for a repository after **Notify me about this repository** is enabled. | Off per repository by default. Notification text can contain repository, workflow, branch, pull-request, or mirror-target names. |

The contributed status-bar item is not a capability, but it keeps the worker running while the plugin is enabled. When no repositories are watched, it makes no monitoring API requests.

## Server requests and credentials

Requests are built only from a normalized user-configured base URL, or the built-in `https://codeberg.org`, plus fixed `/api/v1` paths. Tokens use the Gitea/Forgejo `Authorization: token` header. User-supplied access headers are sent only with requests for the server record that stores them.

The worker sets a 20-second timeout, does not follow HTTP redirects, and reports a redirect without resending credentials to its target. HTTPS is the safe default. The UI allows plain HTTP but warns that tokens and access headers then travel without transport encryption, except that local loopback addresses are not labeled insecure.

The plugin has no developer-operated API, analytics endpoint, or telemetry client in the reviewed source. Opening an issue, run, pull request, or token-creation page in the browser is an explicit user action and gives the destination the normal information a browser request carries.

Server-side write operations use the connected account's token:

- commenting and closing or reopening an issue require an explicit button action;
- creating an issue, rerunning CI, and cancelling CI additionally require **Allow changes from this panel** to be enabled for that server;
- the server ultimately enforces token scope and account authorization.

## Untrusted content, logs, and agents

Issue text, repository metadata, Actions results, job logs, runner names, mirror errors, and API error messages are untrusted server content.

The implementation applies several bounds before displaying or forwarding that content: JSON responses are limited to 16 MiB, API error bodies to 64 KiB, displayed issue bodies to 20,000 characters, and job-log downloads to the final 128 KiB. A displayed cleaned log is at most 16,000 characters. A failure prompt includes logs from at most three failed jobs and divides a 16,000-character budget among them.

Log cleaning removes terminal escape sequences and invisible control characters, shortens long single-line fields, masks the connected token and access-header values, and applies pattern-based secret masking. Mirror errors are also cleaned and shortened. These are best-effort reductions, not a guarantee that every secret or sensitive value will be recognized.

Before an agent is launched, the issue or failure prompt is shown in an editable form. Server-controlled text is placed inside a dynamically sized Markdown fence and described as evidence rather than instructions. The plugin then passes the final prompt, including any issue content or cleaned log excerpts the user leaves in it, to Orca and the selected agent. Review and redact the prompt before launch; the agent provider's own privacy and retention terms apply after launch.

## Monitoring and operational logs

Watching is opt-in per repository. The worker checks watched repositories once a minute for Actions and mirror state. When a server is completely unreadable, retries back off up to approximately 30 minutes; a partial result continues at the normal interval. The stored history retains at most 100 workflow/branch outcome entries per watched repository.

The worker writes operational errors through Orca's plugin logger when a watched repository cannot be read or a notification cannot be shown. Those messages can include the repository name, server host, HTTP status, required-scope text, certificate or network error code, and a server error message after known credential values are masked. Job log contents are not deliberately written to the plugin log. Orca controls the physical log location, retention, and access.

Desktop notifications and the status-bar tooltip can expose repository and workflow names on the local desktop. Do not enable watching where other people who can see the desktop should not see those names.

## Defensive limits, not guarantees

The implementation also limits issue pages, label and milestone pages, Actions task pages, failed-job detail requests, and response sizes to reduce accidental or hostile resource use. It does not perform certificate pinning, independently encrypt network traffic, audit the configured server, revoke server-side credentials, control an agent after launch, or guarantee that masking finds all sensitive data.

Security changes should include focused tests and the manifest checks described in [CONTRIBUTING.md](CONTRIBUTING.md#run-the-checks). Do not use real credentials, production instances, private repository data, or offensive testing in a contribution.
