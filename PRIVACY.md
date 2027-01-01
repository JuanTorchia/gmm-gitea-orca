# Privacy Policy

This policy describes the behavior verified in GMM Gitea & Forgejo `v0.2.0` and the current `main` branch. The plugin runs locally inside Orca and connects directly to services the user selects. The reviewed source contains no developer-operated collection service, analytics client, advertising SDK, or telemetry endpoint.

This policy covers the plugin code. Orca, the operating system, a selected Gitea/Forgejo/Codeberg server, an access proxy, a browser, and any selected coding agent are separate systems with their own administrators and policies.

## Data the plugin accesses

Depending on the features used, the worker can access:

- Orca project and workspace identifiers, names, local paths, host identifiers, branches, and workspace existence;
- local Git remote names and fetch URLs from `git remote -v`;
- configured server URLs, signed-in user names, server-advertised SSH clone hosts, and whether server-side changes are allowed;
- repository full names, issues, issue bodies, authors, assignees, labels, milestones, comments count, and issue state;
- Actions runs, branches, pull-request references, commit identifiers, jobs, steps, runner names and states, and the tail of requested failed-job logs;
- push-mirror destinations, last update times, and shortened error text;
- text the user enters for a server URL, token, access headers, issue, comment, workspace name, or agent prompt.

The worker does not inspect remote-host workspace paths. When reading a local Git remote, parsing keeps the host, repository path, remote name, and transport information needed for matching; user names and passwords embedded in an HTTP URL are not intentionally retained.

## Where data goes

### Gitea, Forgejo, Codeberg, and access proxies

The worker sends API requests directly to the configured server base URL. `codeberg.org` is a built-in anonymous option and receives requests only when the user views or watches a matching Codeberg repository, uses the cross-repository Codeberg view, connects an account, or otherwise invokes a Codeberg-backed feature.

Requests can contain the repository or issue identifiers needed for the operation, filters and search terms, issue or comment text, and write commands selected by the user. If configured, the server token is sent in the authorization header and access-header values are sent to that same server origin. Redirects are not followed, so the worker does not resend those headers to a redirect target.

With HTTPS, transport encryption is provided by the connection to the server or proxy. The UI permits plain HTTP and warns that tokens and access headers then travel unencrypted. Server and proxy operators control their own logs, retention, and further processing.

### Orca and the local operating system

The worker sends data to Orca only to provide the requested UI and integrations: plugin storage and secrets, project/workspace matching, workspace creation/opening, agent launch, the status bar, desktop notifications, and plugin operational logs. Orca and the operating system determine the physical locations, encryption implementation, retention, backups, desktop visibility, and access controls for those facilities.

The panel can explicitly open server-provided issue, run, and pull-request URLs, or a token-creation page derived from the configured server URL, in the default browser. Those requests are made by the browser after the user activates the link or button.

### Coding agents

The plugin does not silently launch an agent. It builds a prompt from an issue or failed run, displays it in an editable form, and launches the selected agent only after a user action.

An issue prompt can contain the repository name, issue number, title, URL, labels, milestone, and up to 16,000 characters of its body. A failure prompt can contain repository and run metadata and cleaned log excerpts from at most three failed jobs within a shared 16,000-character budget. The plugin places external content in Markdown fences and masks likely secrets in logs, but neither mechanism guarantees that all sensitive data is removed. Review and redact the prompt before launch.

After Orca gives the prompt to the selected agent, the agent and its provider may process, transmit, log, or retain it according to their own configuration and terms. The plugin does not control that processing.

## Persistent storage

The `storage:own` capability gives the plugin its own Orca storage namespace. The implementation persists:

| Record | Contents |
| --- | --- |
| Connected servers | Random or built-in identifier, normalized URL, display label, signed-in login, server-advertised SSH host, access-header names (not values), and the **Allow changes** setting. |
| Watched repositories | Server identifier, repository full name, the last observed CI outcomes and failing mirror targets needed to detect changes. At most 100 workflow/branch outcomes are retained per watched repository. |
| Workspace links | Server and repository-derived issue/run key, Orca workspace identifier, and workspace name, so the panel can reopen a workspace it started. |
| Panel preferences | Selected tab, issue state, **Assigned to me**, selected server and cross-repository scope, selected agent name, and Actions branch/failure filters. |

Search text, selected labels and milestones, issue and comment drafts, server forms, loaded issues, loaded logs, and edited agent prompts are held in plugin or panel memory but are not marked for persistent storage by this implementation.

The source does not define the physical path, backup policy, or retention period for Orca plugin storage. It does not send this stored data to the plugin author.

## Credentials and secret storage

The `secrets:own` capability gives the worker access to its plugin-owned encrypted secret store. It stores:

- one personal access token per signed-in server; and
- one serialized list of access-header names and values per server when configured.

Before saving either kind of credential, the worker asks Orca for the secret-protection status and refuses the connection unless Orca reports `os-keyring`. Credential values are not placed in ordinary plugin storage and are not returned to the panel after saving. The exact encrypted-file and keyring locations depend on Orca and the operating system and are not known to this plugin.

Leaving the token field empty while reconnecting an already signed-in server keeps the saved token. Leaving saved access headers untouched keeps them; choosing **Remove** and reconnecting deletes them. Replacing a token or headers overwrites the value used for later requests.

Local deletion does not revoke a token or access-proxy credential at its issuer. Revoke or rotate it on the Gitea, Forgejo, Codeberg, or proxy service when it may be compromised or should no longer work.

## Deletion and retention limits

The plugin provides these code-level deletion behaviors:

- **Disconnect** deletes that server's saved token and access-header values, removes its server metadata, and removes all watched-repository records for that server.
- Turning **Notify me about this repository** off removes that repository's watch record.
- Saved workspace links are pruned when Orca returns a complete workspace list that no longer contains the linked workspace.
- Reconnecting with an explicit empty access-header list deletes the saved headers for that server.

Disconnecting a server does not delete issue/run-to-workspace links immediately, panel preferences, Orca operational logs, desktop notification history, browser history, data already sent to a server or agent, or copies held in backups. The plugin has no **erase all plugin data** command and sets no time-based expiry for server metadata, workspace links, preferences, or credentials. Orca controls what uninstalling a plugin does with its storage, secrets, and logs; this repository does not verify or promise that uninstall alone erases them.

## Monitoring, notifications, and logs

Repository monitoring is off until the user enables **Notify me about this repository** for a repository. A status-bar contribution keeps the worker running while the plugin is enabled. With watches present, it checks Actions and push-mirror state once per minute; complete read failures back off up to approximately 30 minutes. With no watched repositories, the monitor makes no server requests.

The stored watch state contains CI workflow/branch descriptions, run identifiers and failure state, plus failing mirror targets. Desktop notifications and the status-bar tooltip can show repository names, workflow names, branches, pull-request numbers, and mirror targets to anyone who can see the desktop.

The worker writes operational failures through Orca's logger. Messages can include a repository name, server host, HTTP status, required permission text, network or certificate error code, and server-returned error text. Known connected tokens and access-header values are masked before a server error is used, and job log contents are not intentionally written to the plugin logger. Masking is best effort; do not treat plugin logs as safe to publish without review. Orca controls their location and retention.

## Data and request limits

The plugin uses bounded reads to reduce collection and resource use:

- API requests time out after 20 seconds and JSON responses are limited to 16 MiB;
- server error bodies are limited to 64 KiB;
- issue lists normally request 30 entries, Actions lists 20, and several compatibility filters read no more than ten pages;
- displayed issue bodies are limited to 20,000 characters;
- a requested job log reads only the final 128 KiB and displays at most 16,000 cleaned characters;
- failure prompts include at most three failed-job logs in a shared 16,000-character budget;
- local Git remote reads time out after five seconds and run at most eight at a time.

These are implementation limits, not privacy guarantees. Server operators, Orca, the operating system, browsers, proxies, and agents can retain data independently.

## User choices

You can use public Codeberg repositories without a token, connect a server anonymously when it permits public API access, choose token scopes on the server, leave monitoring off, keep **Allow changes from this panel** off, edit or remove content from an agent prompt, stop watching a repository, and disconnect a server.

Use the least server-token scope needed for the features you select. The recommended scopes and their feature effects are documented in [README.md](README.md#quick-start). Do not use production credentials or private data in tests or public reports; follow [CONTRIBUTING.md](CONTRIBUTING.md#privacy-and-security).

## Changes to this policy

Changes to capabilities, execution mode, network destinations, stored fields, credentials, monitoring, logging, or agent prompts should update this policy in the same contribution. Repository history records policy changes; the plugin does not provide a separate notification mechanism for policy updates.
