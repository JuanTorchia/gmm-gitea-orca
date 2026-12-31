// The panel and worker contract, declared once. Types only: both sides import it.

/** A Gitea or Forgejo server. The token is never here: only the worker reads it, from Orca's secrets. */
export type Instance = {
  id: string
  /** Web address without a trailing slash, subpath included: `https://git.example.com/gitea`. */
  url: string
  /** `url` without the scheme, for display. */
  label: string
  /** The signed-in user, or null for anonymous access to public repositories. */
  login: string | null
  /** Where the server says SSH clones go, `host` or `host:port`, when it differs from the web host. */
  sshHost: string | null
  /** Names of the headers sent to pass a proxy in front of the server. Their values stay with the token. */
  headerNames?: string[]
  /** Whether the person lets the panel change things on this server beyond comments and closing issues. */
  allowChanges?: boolean
}

export type Header = { name: string; value: string }

/** `headers` replaces the saved ones; without it they stay as they are. So does a saved token when `token` is empty. */
export type ConnectInput = { url: string; token: string; headers?: Header[] }

export type RepoRef = { instanceId: string; fullName: string }

/** What the focused workspace's Git remotes point at. */
export type RepoLookup =
  /** `own` is the remote the folder is a checkout of, or null when it is a fork of what was found. */
  | { kind: 'found'; repos: (RepoRef & { remote: string })[]; own: string | null; branch: string | null }
  /** A remote exists, but no connected server has its host. `url` is a guess to prefill the form. */
  | { kind: 'unmatched'; host: string; url: string }
  | { kind: 'no-remote' }
  /** The workspace is on another machine, where the worker cannot read its Git remotes. */
  | { kind: 'remote-host' }
  | { kind: 'no-workspace' }

export type IssueState = 'open' | 'closed'

export type Label = {
  name: string
  /** Normalized `#rrggbb`, or null when the server gave none. */
  color: string | null
}

export type Issue = {
  number: number
  title: string
  state: IssueState
  url: string
  author: string
  labels: Label[]
  milestone: string | null
  assignees: string[]
  comments: number
  /** Milliseconds since the epoch. */
  updatedAt: number
  repo: string
}

/** The text comes only with a single issue: a page of long ones would not fit in one answer. */
export type IssueDetail = Issue & { body: string }

export type IssueRef = RepoRef & { number: number }

export type Scope = 'assigned' | 'created' | 'mentioned'

/** One repository's issues, or with `scope` the signed-in user's issues across the server. */
export type IssueQuery = {
  instanceId: string
  state: IssueState
  search: string
  page: number
} & ({ repo: string; mine: boolean; labels: string[]; excludedLabels: string[]; milestone: string | null } | { scope: Scope })

export type IssuePage = {
  issues: Issue[]
  /** The server's count, or null when it cannot be trusted for this query. */
  total: number | null
  nextPage: number | null
}

export type Facets = { labels: Label[]; milestones: string[] }

export type RunStatus = 'success' | 'failure' | 'cancelled' | 'skipped' | 'waiting' | 'running' | 'unknown'

export type Run = {
  id: number
  /** The number the server's pages show, counted per repository. */
  number: number
  title: string
  /** The workflow's file name. */
  workflow: string
  /** Null for a pull request's run. */
  branch: string | null
  pull: number | null
  event: string
  sha: string
  status: RunStatus
  url: string
  startedAt: number | null
  stoppedAt: number | null
}

/** A repository's runs, or with `branch` those of that branch and of its open pull request. */
export type RunQuery = RepoRef & { branch: string | null; failed: boolean; page: number }

export type Pull = { number: number; title: string; url: string }
export type RunPage = { runs: Run[]; nextPage: number | null; pull: Pull | null }

export type Step = { number: number; name: string; status: RunStatus }
export type Job = { id: number; name: string; status: RunStatus; steps: Step[] }

/** What the server's version can answer about Actions. */
export type ActionsFeatures = { runs: boolean; jobs: boolean; logs: boolean; cancel: boolean; rerun: boolean }

export type JobList = {
  run: Run
  jobs: Job[]
  /** Jobs that never started are missing: this server only lists the ones a runner took. */
  partial: boolean
  /** Name and version, for messages about what it lacks. */
  server: string
  features: ActionsFeatures
}

/** `step` names the step it belongs to, or is null for the whole job's. */
export type JobLog = { text: string; cut: boolean; step: string | null }

/** What an agent gets to fix a failed run. `log` is null when the server does not give logs, or not this one. */
export type FailureReport = {
  run: Run
  /** The branch to fix, of the pull request when it is one; null when it is in a fork. */
  branch: string | null
  jobs: { name: string; log: JobLog | null }[]
}

export type RunRef = RepoRef & { id: number }

/** A copy of the repository that the server pushes elsewhere. `syncedAt` is its last try, which failed when there is an `error`. */
export type Mirror = { target: string; syncedAt: number | null; error: string | null }

export type Runner = { name: string; status: 'idle' | 'busy' | 'offline' }

/** `remote` is the name the project's Git has for the repository, or null when it does not have it. */
export type ProjectOption = { id: string; name: string; hostId: string | null; remote: string | null }

/** A workspace this plugin started, by `issueKey` or `runKey`. */
export type WorkspaceLink = { workspaceId: string; name: string }
export type Links = Record<string, WorkspaceLink>

/** An agent in an open workspace, which must still be on `branch` of that repository. */
export type AgentInput = RepoRef & { workspaceId: string; branch: string; agent: string; prompt: string }

export type StartInput = {
  /** What it is for, by `issueKey` or `runKey`. */
  key: string
  projectId: string
  hostId: string | null
  name: string
  /** The branch or ref to start from, or null for the project's default. */
  base: string | null
  agent: string | null
  prompt: string
}

/** Failures travel as values, so the panel always gets the message written for a person. */
export type Result<T> = { ok: true; value: T } | { ok: false; error: string }

export const issueKey = (instanceId: string, issue: Pick<Issue, 'repo' | 'number'>): string =>
  `${instanceId}:${issue.repo}#${issue.number}`

export const runKey = (instanceId: string, fullName: string, run: Pick<Run, 'id'>): string => `${instanceId}:${fullName}!run${run.id}`

declare module 'orca' {
  interface PluginRequests {
    'instances.list': { output: Result<Instance[]> }
    'instances.connect': { input: ConnectInput; output: Result<Instance> }
    'instances.disconnect': { input: { id: string }; output: Result<null> }
    'instances.allowChanges': { input: { id: string; allow: boolean }; output: Result<null> }
    'repo.lookup': { input: { workspaceId: string | null }; output: Result<RepoLookup> }
    'issues.list': { input: IssueQuery; output: Result<IssuePage> }
    'issues.facets': { input: RepoRef; output: Result<Facets> }
    'issue.get': { input: IssueRef; output: Result<IssueDetail> }
    'issue.create': { input: RepoRef & { title: string; body: string }; output: Result<IssueDetail> }
    'issue.comment': { input: IssueRef & { body: string }; output: Result<null> }
    'issue.setState': { input: IssueRef & { state: IssueState }; output: Result<IssueDetail> }
    'runs.list': { input: RunQuery; output: Result<RunPage> }
    'run.get': { input: RunRef; output: Result<JobList> }
    'run.failure': { input: RunRef; output: Result<FailureReport> }
    'job.log': { input: RepoRef & { jobId: number }; output: Result<JobLog> }
    'run.rerun': { input: RunRef & { jobId: number | null }; output: Result<null> }
    'run.cancel': { input: RunRef; output: Result<null> }
    'runners.list': { input: RepoRef; output: Result<Runner[]> }
    'watch.list': { output: Result<RepoRef[]> }
    /** Answers with what cannot be watched right now, if anything. */
    'watch.set': { input: RepoRef & { on: boolean }; output: Result<string | null> }
    'mirrors.list': { input: RepoRef; output: Result<Mirror[] | null> }
    'projects.list': { input: RepoRef; output: Result<ProjectOption[]> }
    'links.list': { output: Result<Links> }
    'state.legacy': { output: Result<Record<string, string | boolean | null>> }
    'workspace.start': { input: StartInput; output: Result<WorkspaceLink> }
    'workspace.open': { input: { key: string }; output: Result<null> }
    'agent.start': { input: AgentInput; output: Result<null> }
  }
  interface PluginPanelEvents {
    'instances.changed': Instance[]
    'links.changed': Links
    'watches.changed': RepoRef[]
  }
}
