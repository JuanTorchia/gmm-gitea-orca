// Everything with access: the servers, the tokens, Git and Orca's workspaces. Panels only ask.
import { execFile } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import * as actions from './actions'
import * as gitea from './gitea'
import { listMirrors } from './mirrors'
import type { AgentInput, ConnectInput, Header, Instance, Links, ProjectOption, RepoLookup, Result, StartInput, WorkspaceLink } from './protocol'
import { cleanHeaders, CODEBERG, gitRemoteArgs, guessUrl, isCheckout, isOtherForge, labelOf, matchRemotes, normalizeBaseUrl, ownRemote, parseRemote, parseRemotes, type Remote, sameRepo } from './remote'
import { createWatcher } from './watcher'

const INSTANCES = 'instances'
const LINKS = 'links'
const GIT_TIMEOUT_MS = 5_000
const GIT_AT_ONCE = 8
/** A server updated meanwhile is noticed after this long. */
const VERSION_TTL_MS = 10 * 60_000

const tokenKey = (id: string) => `token.${id}`
const headersKey = (id: string) => `headers.${id}`
const LEGACY_KEYS = ['tab', 'issueState', 'assignedToMe', 'mineInstance', 'scope', 'agent', 'runsThisBranch', 'runsFailed'] as const

/** The components panel kept these in panel-state.json; read them once so an update keeps them. */
async function legacyChoices(): Promise<Record<string, string | boolean | null>> {
  const userData = process.env.ORCA_USER_DATA_PATH
  if (!userData) return {}
  const root = join(userData, 'plugins-data')
  const folders = (await readdir(root, { withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isDirectory() && entry.name.endsWith('.gmm-gitea'))
    .map((entry) => entry.name)
    .sort((one, other) => one.localeCompare(other))
  const choices: Record<string, string | boolean | null> = {}
  for (const folder of folders) {
    const text = await readFile(join(root, folder, 'panel-state.json'), 'utf8').catch(() => null)
    if (!text) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      continue
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) continue
    for (const [stored, entry] of Object.entries(parsed)) {
      if (!stored.startsWith('plugin/')) continue
      const key = stored.slice('plugin/'.length)
      const known = LEGACY_KEYS.find((candidate) => candidate === key)
      if (!known) continue
      if (typeof entry !== 'object' || entry === null || !('value' in entry)) continue
      const value = entry.value
      if (typeof value === 'string' || typeof value === 'boolean' || value === null) choices[known] = value
    }
  }
  return choices
}

/** Never rejects: a folder without Git, or one that is gone, has no remotes. */
function readRemotes(path: string): Promise<Remote[]> {
  return new Promise((resolve) => {
    execFile('git', gitRemoteArgs(path), { timeout: GIT_TIMEOUT_MS }, (error, stdout) =>
      resolve(error ? [] : parseRemotes(stdout))
    )
  })
}

async function mapLimited<T, R>(items: T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let next = 0
  const lane = async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await run(items[index])
    }
  }
  await Promise.all(Array.from({ length: limit }, lane))
  return results
}

const isLocal = (hostId: string | null | undefined) => !hostId || hostId === 'local'

const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong.')

async function settle<T>(run: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await run() }
  } catch (error) {
    return { ok: false, error: messageOf(error) }
  }
}

export default function activate(orca: OrcaWorkerApi): void {
  const starting = new Map<string, Promise<WorkspaceLink>>()
  const versions = new Map<string, { version: actions.Version; at: number }>()

  async function saved(): Promise<Instance[]> {
    return ((await orca.storage.get(INSTANCES)) as Instance[] | null) ?? []
  }

  /** Codeberg is always there: its public repositories need no account. */
  async function instances(): Promise<Instance[]> {
    const list = await saved()
    return list.some((instance) => instance.url === CODEBERG.url) ? list : [...list, CODEBERG]
  }

  async function saveInstances(list: Instance[]): Promise<void> {
    await orca.storage.set(INSTANCES, list)
    orca.panels.post('instances.changed', await instances())
  }

  async function open(id: string): Promise<{ instance: Instance; server: gitea.Server }> {
    const instance = (await instances()).find((entry) => entry.id === id)
    if (!instance) throw new Error('That server is no longer connected.')
    const token = instance.login ? await orca.secrets.get(tokenKey(id)) : null
    return { instance, server: { url: instance.url, token, headers: await savedHeaders(instance) } }
  }

  async function openActions(id: string): Promise<{ server: gitea.Server; version: actions.Version }> {
    const { server } = await open(id)
    const known = versions.get(id)
    if (known && Date.now() - known.at < VERSION_TTL_MS) return { server, version: known.version }
    const version = await actions.getVersion(server)
    versions.set(id, { version, at: Date.now() })
    return { server, version }
  }

  async function savedHeaders(instance: Instance | undefined): Promise<Header[]> {
    if (!instance?.headerNames?.length) return []
    return JSON.parse((await orca.secrets.get(headersKey(instance.id))) ?? '[]')
  }

  async function connect(input: ConnectInput): Promise<Instance> {
    const url = normalizeBaseUrl(input.url)
    const known = (await saved()).find((instance) => instance.url === url)
    const token = input.token.trim() || (known?.login ? await orca.secrets.get(tokenKey(known.id)) : null)
    const headers = input.headers ? cleanHeaders(input.headers) : await savedHeaders(known)
    const server = { url, token, headers }
    let login: string | null = null
    if (token || headers.length > 0) {
      const { status } = await orca.host.call('secrets.protection')
      if (status !== 'os-keyring') {
        throw new Error('Orca found no system keyring to encrypt the token and headers with. On Linux, install and unlock GNOME Keyring or KWallet, then restart Orca.')
      }
    }
    if (token) login = await gitea.getLogin(server)
    else await gitea.checkVersion(server)
    // Only helps to recognize SSH remotes on another host name, so a token without the scope still connects.
    const sshUrl = await gitea.getSshUrl(server).catch(() => null)
    const id = known?.id ?? (url === CODEBERG.url ? CODEBERG.id : crypto.randomUUID())
    const instance: Instance = { id, url, label: labelOf(url), login, sshHost: (sshUrl && parseRemote('', sshUrl)?.host) || null, headerNames: headers.map(({ name }) => name), ...(known?.allowChanges && known.login === login ? { allowChanges: true } : {}) }
    if (token) await orca.secrets.set(tokenKey(id), token)
    else await orca.secrets.delete(tokenKey(id))
    if (headers.length > 0) await orca.secrets.set(headersKey(id), JSON.stringify(headers))
    else await orca.secrets.delete(headersKey(id))
    versions.delete(id)
    watcher.retry(id)
    const list = await saved()
    await saveInstances(known ? list.map((entry) => (entry.id === id ? instance : entry)) : [...list, instance])
    return instance
  }

  async function disconnect(id: string): Promise<null> {
    await orca.secrets.delete(tokenKey(id))
    await orca.secrets.delete(headersKey(id))
    await watcher.forgetServer(id)
    await saveInstances((await saved()).filter((instance) => instance.id !== id))
    return null
  }

  async function allowChanges(id: string, allow: boolean): Promise<null> {
    await saveInstances((await saved()).map((instance) => (instance.id === id ? { ...instance, allowChanges: allow } : instance)))
    return null
  }

  /** For what changes a server: refuses until the person allows it there. */
  async function openForChanges(id: string): Promise<{ server: gitea.Server }> {
    const { instance, server } = await open(id)
    if (!instance.allowChanges) throw new Error(`Changes are off for ${instance.label}. Turn them on under Servers.`)
    return { server }
  }

  async function lookup(workspaceId: string | null): Promise<RepoLookup> {
    if (!workspaceId) return { kind: 'no-workspace' }
    const { workspaces } = await orca.host.call('workspace.list')
    const workspace = workspaces.find((row) => row.id === workspaceId)
    if (!workspace) return { kind: 'no-workspace' }
    if (!isLocal(workspace.hostId)) return { kind: 'remote-host' }
    const remotes = await readRemotes(workspace.path)
    if (remotes.length === 0) return { kind: 'no-remote' }
    const repos = matchRemotes(remotes, await instances())
    if (repos.length > 0) return { kind: 'found', repos, own: ownRemote(remotes, repos), branch: workspace.branch }
    const remote = remotes.find((entry) => !isOtherForge(entry.hostname)) ?? remotes[0]
    return { kind: 'unmatched', host: remote.hostname, url: guessUrl(remote) }
  }

  /** Git projects to start from, those with the repository among their remotes first. */
  async function projects(instanceId: string, fullName: string): Promise<ProjectOption[]> {
    const [{ projects: rows }, servers] = await Promise.all([orca.host.call('project.list'), instances()])
    const options = await mapLimited(
      rows.filter((row) => row.kind === 'git'),
      GIT_AT_ONCE,
      async (row) => {
        const repos = isLocal(row.hostId) ? matchRemotes(await readRemotes(row.path), servers) : []
        const known = repos.find((repo) => repo.instanceId === instanceId && sameRepo(repo.fullName, fullName))
        return { id: row.id, name: row.name, hostId: row.hostId, remote: known?.remote ?? null }
      }
    )
    return options.sort((a, b) => Number(b.remote !== null) - Number(a.remote !== null) || a.name.localeCompare(b.name))
  }

  async function storedLinks(): Promise<Links> {
    return ((await orca.storage.get(LINKS)) as Links | null) ?? {}
  }

  // Read and write in turn, so two starts that end together both keep their link.
  let linkQueue: Promise<unknown> = Promise.resolve()
  function changeLinks(change: (links: Links) => Links): Promise<Links> {
    const run = linkQueue.then(async () => {
      const before = await storedLinks()
      const after = change(before)
      if (after !== before) {
        await orca.storage.set(LINKS, after)
        orca.panels.post('links.changed', after)
      }
      return after
    })
    linkQueue = run.catch(() => undefined)
    return run
  }

  /** The links whose workspace still exists. */
  async function links(): Promise<Links> {
    const { workspaces, truncated } = await orca.host.call('workspace.list')
    const alive = new Set(workspaces.map((row) => row.id))
    return changeLinks((all) => {
      const kept = Object.entries(all).filter(([, link]) => alive.has(link.workspaceId))
      // A cut list does not prove that a workspace is gone.
      return truncated || kept.length === Object.keys(all).length ? all : Object.fromEntries(kept)
    })
  }

  async function create({ key, projectId, hostId, name, base, agent, prompt }: StartInput): Promise<WorkspaceLink> {
    const { workspaceId } = await orca.host.call('workspace.create', {
      projectId,
      ...(hostId ? { hostId } : {}),
      name,
      ...(base ? { baseBranch: base } : {}),
      ...(agent ? { agent, prompt } : {}),
      open: true
    })
    const link = { workspaceId, name }
    await changeLinks((all) => ({ ...all, [key]: link }))
    return link
  }

  /** A second press while the first one runs gets the same workspace. */
  function start(input: StartInput): Promise<WorkspaceLink> {
    const running = starting.get(input.key)
    if (running) return running
    const run = create(input).finally(() => starting.delete(input.key))
    starting.set(input.key, run)
    return run
  }

  /** Checked here because the person can focus or switch something else while the form is open. */
  async function startAgent({ instanceId, fullName, branch, workspaceId, agent, prompt }: AgentInput): Promise<null> {
    if (!isCheckout(await lookup(workspaceId), { instanceId, fullName }, branch)) {
      throw new Error(`That workspace is not on ${branch} of ${fullName}. Start the agent in a new workspace.`)
    }
    await orca.host.call('agent.launch', { workspaceId, agent, prompt })
    await orca.host.call('workspace.open', { workspaceId })
    return null
  }

  async function openWorkspace(key: string): Promise<null> {
    const link = (await links())[key]
    if (!link) throw new Error('That workspace no longer exists. You can start a new one.')
    await orca.host.call('workspace.open', { workspaceId: link.workspaceId })
    return null
  }

  const watcher = createWatcher(orca, async ({ instanceId, fullName }) => {
    const { server, version } = await openActions(instanceId)
    const [runs, mirrors] = await Promise.allSettled([
      actions.listRuns(server, version, { instanceId, fullName, branch: null, failed: false, page: 1 }),
      listMirrors(server, fullName)
    ])
    return {
      runs: runs.status === 'fulfilled' ? runs.value.runs : null,
      mirrors: mirrors.status === 'fulfilled' ? mirrors.value : null,
      problems: [runs, mirrors].flatMap((part) => (part.status === 'rejected' ? [messageOf(part.reason)] : []))
    }
  })

  orca.panels.handle('watch.list', () => settle(watcher.list))
  orca.panels.handle('watch.set', ({ instanceId, fullName, on }) => settle(() => watcher.set({ instanceId, fullName }, on)))
  orca.panels.handle('instances.list', () => settle(instances))
  orca.panels.handle('instances.connect', (input) => settle(() => connect(input)))
  orca.panels.handle('instances.disconnect', ({ id }) => settle(() => disconnect(id)))
  orca.panels.handle('instances.allowChanges', ({ id, allow }) => settle(() => allowChanges(id, allow)))
  orca.panels.handle('repo.lookup', ({ workspaceId }) => settle(() => lookup(workspaceId)))
  orca.panels.handle('issues.list', (query) =>
    settle(async () => {
      const { instance, server } = await open(query.instanceId)
      return gitea.listIssues(server, instance.login, query)
    })
  )
  orca.panels.handle('issues.facets', ({ instanceId, fullName }) =>
    settle(async () => gitea.listFacets((await open(instanceId)).server, fullName))
  )
  orca.panels.handle('issue.get', ({ instanceId, fullName, number }) =>
    settle(async () => gitea.getIssue((await open(instanceId)).server, fullName, number))
  )
  orca.panels.handle('issue.create', ({ instanceId, fullName, title, body }) =>
    settle(async () => gitea.createIssue((await openForChanges(instanceId)).server, fullName, title, body))
  )
  orca.panels.handle('issue.comment', ({ instanceId, fullName, number, body }) =>
    settle(async () => {
      await gitea.addComment((await open(instanceId)).server, fullName, number, body)
      return null
    })
  )
  orca.panels.handle('issue.setState', ({ instanceId, fullName, number, state }) =>
    settle(async () => gitea.setState((await open(instanceId)).server, fullName, number, state))
  )
  orca.panels.handle('runs.list', (query) =>
    settle(async () => {
      const { server, version } = await openActions(query.instanceId)
      return actions.listRuns(server, version, query)
    })
  )
  orca.panels.handle('run.get', ({ instanceId, fullName, id }) =>
    settle(async () => {
      const { server, version } = await openActions(instanceId)
      return actions.getRun(server, version, fullName, id)
    })
  )
  orca.panels.handle('run.failure', ({ instanceId, fullName, id }) =>
    settle(async () => {
      const { server, version } = await openActions(instanceId)
      return actions.getFailure(server, version, fullName, id)
    })
  )
  orca.panels.handle('job.log', ({ instanceId, fullName, jobId }) =>
    settle(async () => {
      const { server, version } = await openActions(instanceId)
      return actions.getLog(server, version, fullName, jobId)
    })
  )
  orca.panels.handle('run.rerun', ({ instanceId, fullName, id, jobId }) =>
    settle(async () => {
      await openForChanges(instanceId)
      const { server, version } = await openActions(instanceId)
      await actions.rerun(server, version, fullName, id, jobId)
      return null
    })
  )
  orca.panels.handle('run.cancel', ({ instanceId, fullName, id }) =>
    settle(async () => {
      const { server } = await openForChanges(instanceId)
      await actions.cancel(server, fullName, id)
      return null
    })
  )
  orca.panels.handle('runners.list', ({ instanceId, fullName }) => settle(async () => actions.listRunners((await open(instanceId)).server, fullName)))
  orca.panels.handle('mirrors.list', ({ instanceId, fullName }) => settle(async () => listMirrors((await open(instanceId)).server, fullName)))
  orca.panels.handle('projects.list', ({ instanceId, fullName }) => settle(() => projects(instanceId, fullName)))
  orca.panels.handle('links.list', () => settle(links))
  orca.panels.handle('state.legacy', () => settle(legacyChoices))
  orca.panels.handle('workspace.start', (input) => settle(() => start(input)))
  orca.panels.handle('agent.start', (input) => settle(() => startAgent(input)))
  orca.panels.handle('workspace.open', ({ key }) => settle(() => openWorkspace(key)))
  watcher.start()
}
