// The panel's state and what changes it. The views read it and call these actions.
import { atom, on, type PanelContext, plugin, read, set, update } from 'orca'
import {
  type Facets,
  type Header,
  type Instance,
  type Issue,
  type IssueDetail,
  type IssueQuery,
  issueKey,
  type IssueState,
  type Links,
  type ProjectOption,
  type RepoLookup,
  type RepoRef,
  type Result,
  type Scope
} from './protocol'
import { loadSurroundings, reloadRuns, runNotice, watches } from './runs'
import { isCheckout } from './remote'
import { buildPrompt, workspaceName } from './start'

export type Tab = 'repo' | 'mine' | 'actions'
export type Screen = 'list' | 'issue' | 'new' | 'run' | 'start' | 'servers'
export type Listing = { issues: Issue[]; total: number | null; nextPage: number | null; loading: boolean; error: string | null }
export type Opened = { instanceId: string; issue: Issue; detail: IssueDetail | null; error: string | null }
export type StartForm = {
  /** What the workspace is for, by `issueKey` or `runKey`. */
  key: string
  instanceId: string
  fullName: string
  subject: string
  back: Screen
  /** The branch to start from, or null for the project's default. */
  branch: string | null
  /** The focused workspace, when it is already on `branch`: an agent can work there. */
  here: string | null
  useHere: boolean
  projects: ProjectOption[] | null
  projectId: string | null
  name: string
  prompt: string
  /** Whether creating a new workspace should also launch the preferred agent. */
  withAgent: boolean
  busy: boolean
  error: string | null
}

const EMPTY: Listing = { issues: [], total: null, nextPage: null, loading: true, error: null }
const NO_FACETS: Facets = { labels: [], milestones: [] }
const START_TIMEOUT_MS = 120_000

export const instances = atom<Instance[] | null>(null)
export const links = atom<Links>({})
export const screen = atom<Screen>('screen', 'list')

export const tab = atom<Tab>('tab', 'repo', { persist: 'plugin' })
export const issueState = atom<IssueState>('issueState', 'open', { persist: 'plugin' })
export const search = atom('')
export const listing = atom<Listing>(EMPTY)

export const lookup = atom<RepoLookup | null>(null)
export const lookupError = atom<string | null>(null)
export const repo = atom<RepoRef | null>(null)
export const assignedToMe = atom('assignedToMe', false, { persist: 'plugin' })
export const labels = atom<string[]>([])
export const excludedLabels = atom<string[]>([])
export const milestone = atom<string | null>(null)
export const facets = atom<Facets>(NO_FACETS)
export const filtersOpen = atom(false)

export const mineInstanceId = atom<string | null>('mineInstance', null, { persist: 'plugin' })
export const scope = atom<Scope>('scope', 'assigned', { persist: 'plugin' })

export const opened = atom<Opened | null>(null)
export const comment = atom('')
export const issueBusy = atom(false)
export const issueNotice = atom<{ tone: 'success' | 'danger'; text: string; kind?: 'workspace' } | null>(null)

export type Draft = { title: string; body: string }
const NO_DRAFT: Draft = { title: '', body: '' }
/** What is being written for each repository, so that a draft never goes to another one. */
const drafts = atom<Record<string, Draft>>({})
/** The repository the open draft is for, whatever is focused meanwhile. */
export const draftRepo = atom<RepoRef | null>(null)
export const draftBusy = atom(false)
export const draftError = atom<string | null>(null)

export const startForm = atom<StartForm | null>(null)
export const agent = atom('agent', 'claude', {
  persist: 'plugin',
  version: 2,
  // 0.1 used `none` as a launch choice. Workspace-only is now a start mode,
  // so keep a real preferred agent for the next time that mode is selected.
  migrate: (stored) => (typeof stored === 'string' && stored !== 'none' ? stored : 'claude')
})

export const serverUrl = atom('')
export const token = atom('')
/** The header rows being typed, or null to keep what is saved for that server. */
export const headerRows = atom<Header[] | null>(null)
export const connecting = atom(false)
export const connectError = atom<string | null>(null)
export const confirmingDisconnect = atom<string | null>(null)

/** The worker answers failures as values; a rejection here means that Orca could not run the request. */
export async function ask<T>(request: Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await request
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Orca could not run the request.' }
  }
}

export const signedIn = (): Instance[] => (read(instances) ?? []).filter((instance) => instance.login !== null)
export const instanceById = (id: string): Instance | undefined => read(instances)?.find((instance) => instance.id === id)
/** The account whose issues "My issues" shows: the chosen one while it is connected, else the first. */
export const mineInstance = (): Instance | undefined => {
  const all = signedIn()
  return all.find((instance) => instance.id === read(mineInstanceId)) ?? all[0]
}

function currentQuery(page: number): IssueQuery | null {
  const shared = { state: read(issueState), search: read(search).trim(), page }
  if (read(tab) === 'mine') {
    const instance = mineInstance()
    return instance ? { ...shared, instanceId: instance.id, scope: read(scope) } : null
  }
  const ref = read(repo)
  if (!ref) return null
  return {
    ...shared,
    instanceId: ref.instanceId,
    repo: ref.fullName,
    mine: read(assignedToMe) && Boolean(instanceById(ref.instanceId)?.login),
    labels: read(labels),
    excludedLabels: read(excludedLabels),
    milestone: read(milestone)
  }
}

// Only the newest question may answer: a slow reply must not replace what was asked after it.
let listAsk = 0

export async function reload(): Promise<void> {
  const mine = ++listAsk
  const query = currentQuery(1)
  if (!query) return set(listing, { ...EMPTY, loading: false })
  // The old rows stay while new ones load, so the list does not flicker on each filter.
  update(listing, (old) => ({ ...old, loading: true, error: null }))
  const answer = await ask(plugin.request('issues.list', query))
  if (mine !== listAsk) return
  set(listing, answer.ok ? { ...answer.value, loading: false, error: null } : { ...EMPTY, loading: false, error: answer.error })
}

export async function loadMore(): Promise<void> {
  const { nextPage } = read(listing)
  const query = nextPage && currentQuery(nextPage)
  if (!query) return
  const mine = ++listAsk
  update(listing, (old) => ({ ...old, loading: true, error: null }))
  const answer = await ask(plugin.request('issues.list', query))
  if (mine !== listAsk) return
  update(listing, (old) => {
    if (!answer.ok) return { ...old, loading: false, error: answer.error }
    // An issue updated meanwhile can move between pages and come twice.
    const known = new Set(old.issues.map((issue) => `${issue.repo}#${issue.number}`))
    const added = answer.value.issues.filter((issue) => !known.has(`${issue.repo}#${issue.number}`))
    return { ...answer.value, issues: [...old.issues, ...added], loading: false, error: null }
  })
}

/** Changes what is listed, and lists it from the start. */
function relist(change: () => void): void {
  change()
  set(listing, EMPTY)
  void reload()
}

export function showTab(next: Tab): void {
  if (next !== 'actions') return relist(() => set(tab, next))
  set(tab, next)
  void reloadRuns()
  void loadSurroundings()
}

export function refresh(): void {
  // Also finds a remote added since the workspace was focused.
  if (read(tab) === 'mine') void reload()
  else void lookUpRepo()
}

async function loadFacets(ref: RepoRef): Promise<void> {
  set(facets, NO_FACETS)
  const answer = await ask(plugin.request('issues.facets', ref))
  // The filters are a help: without them the list still works, and shows its own error.
  if (answer.ok && read(repo) === ref) set(facets, answer.value)
}

export function chooseRepo(ref: RepoRef | null): void {
  const change = () => {
    set(repo, ref)
    set(labels, [])
    set(excludedLabels, [])
    set(milestone, null)
  }
  if (read(tab) === 'repo') relist(change)
  else change()
  if (read(tab) === 'actions') showTab('actions')
  if (ref) void loadFacets(ref)
}

let workspaceId: string | null = null
let lookupAsk = 0
/** The workspace `lookup` is about, which trails the focused one while Git is read. */
let lookedUp: string | null = null

async function lookUpRepo(): Promise<void> {
  const mine = ++lookupAsk
  const asked = workspaceId
  const answer = await ask(plugin.request('repo.lookup', { workspaceId }))
  if (mine !== lookupAsk) return
  lookedUp = asked
  set(lookupError, answer.ok ? null : answer.error)
  set(lookup, answer.ok ? answer.value : null)
  const found = answer.ok && answer.value.kind === 'found' ? answer.value.repos : []
  const current = read(repo)
  // Keeps the filters while the same repository is still there.
  const same = found.some((ref) => ref.instanceId === current?.instanceId && ref.fullName === current.fullName)
  if (!same) chooseRepo(found[0] ?? null)
  else if (read(tab) === 'repo') void reload()
  else if (read(tab) === 'actions') showTab('actions')
}

export function toggleLabel(name: string): void {
  update(labels, (all) => (all.includes(name) ? all.filter((label) => label !== name) : [...all, name]))
  void reload()
}

export function toggleExcludedLabel(name: string): void {
  update(excludedLabels, (all) => (all.includes(name) ? all.filter((label) => label !== name) : [...all, name]))
  void reload()
}

export function clearFilters(): void {
  set(search, '')
  set(assignedToMe, false)
  set(labels, [])
  set(excludedLabels, [])
  set(milestone, null)
  void reload()
}

const refOf = ({ instanceId, issue }: Opened) => ({ instanceId, fullName: issue.repo, number: issue.number })
export const keyOf = ({ instanceId, issue }: Pick<Opened, 'instanceId' | 'issue'>): string => issueKey(instanceId, issue)
const isOpened = (target: Opened): boolean => {
  const current = read(opened)
  return current !== null && keyOf(current) === keyOf(target)
}

/** The focused workspace's branch, or null on a detached commit. */
export function focusedBranch(): string | null {
  const found = read(lookup)
  return found?.kind === 'found' ? found.branch : null
}

export function listedInstanceId(): string | null {
  return read(tab) === 'mine' ? (mineInstance()?.id ?? null) : (read(repo)?.instanceId ?? null)
}

export async function openIssue(instanceId: string, issue: Issue): Promise<void> {
  const target: Opened = { instanceId, issue, detail: null, error: null }
  set(opened, target)
  set(comment, '')
  set(issueNotice, null)
  set(screen, 'issue')
  const answer = await ask(plugin.request('issue.get', refOf(target)))
  if (isOpened(target)) set(opened, answer.ok ? { ...target, issue: answer.value, detail: answer.value } : { ...target, error: answer.error })
}

const draftKey = ({ instanceId, fullName }: RepoRef) => `${instanceId}:${fullName}`
export const draftFor = (ref: RepoRef): Draft => read(drafts)[draftKey(ref)] ?? NO_DRAFT
export const updateDraft = (ref: RepoRef, change: Partial<Draft>): void => update(drafts, (all) => ({ ...all, [draftKey(ref)]: { ...draftFor(ref), ...change } }))

/** The draft stays when the person leaves, until it is sent. */
export function newIssue(): void {
  const ref = read(repo)
  if (!ref) return
  set(draftRepo, ref)
  set(draftError, null)
  set(screen, 'new')
}

export async function createIssue(): Promise<void> {
  const ref = read(draftRepo)
  if (!ref) return
  const draft = draftFor(ref)
  const title = draft.title.trim()
  if (!title || read(draftBusy)) return
  set(draftBusy, true)
  set(draftError, null)
  const answer = await ask(plugin.request('issue.create', { instanceId: ref.instanceId, fullName: ref.fullName, title, body: draft.body.trim() }))
  set(draftBusy, false)
  if (!answer.ok) return set(draftError, answer.error)
  updateDraft(ref, NO_DRAFT)
  void reload()
  if (read(screen) !== 'new') return
  set(opened, { instanceId: ref.instanceId, issue: answer.value, detail: answer.value, error: null })
  set(comment, '')
  set(issueNotice, { tone: 'success', text: 'Issue created.' })
  set(screen, 'issue')
}

export async function sendComment(): Promise<void> {
  const target = read(opened)
  const body = read(comment).trim()
  if (!target || !body) return
  set(issueBusy, true)
  const answer = await ask(plugin.request('issue.comment', { ...refOf(target), body }))
  set(issueBusy, false)
  if (!isOpened(target)) return
  if (!answer.ok) return set(issueNotice, { tone: 'danger', text: answer.error })
  set(comment, '')
  set(issueNotice, { tone: 'success', text: 'Comment added.' })
  update(opened, (now) => now && { ...now, issue: { ...now.issue, comments: now.issue.comments + 1 } })
}

export async function changeIssueState(state: IssueState): Promise<void> {
  const target = read(opened)
  if (!target) return
  set(issueBusy, true)
  const answer = await ask(plugin.request('issue.setState', { ...refOf(target), state }))
  set(issueBusy, false)
  if (answer.ok) void reload()
  if (!isOpened(target)) return
  set(issueNotice, answer.ok ? { tone: 'success', text: state === 'closed' ? 'Issue closed.' : 'Issue reopened.' } : { tone: 'danger', text: answer.error })
  if (answer.ok) set(opened, { ...target, issue: answer.value, detail: answer.value })
}

export const updateStart = (change: Partial<StartForm>): void => update(startForm, (form) => form && { ...form, ...change })

export async function prepareStart(): Promise<void> {
  const target = read(opened)
  if (!target?.detail) return
  await openStart(target.instanceId, {
    key: keyOf(target),
    fullName: target.issue.repo,
    subject: `#${target.issue.number} ${target.issue.title}`,
    back: 'issue',
    branch: null,
    name: workspaceName(target.detail),
    prompt: buildPrompt(target.detail)
  })
}

type StartSubject = Pick<StartForm, 'key' | 'fullName' | 'subject' | 'back' | 'branch' | 'name' | 'prompt'>

export async function openStart(instanceId: string, subject: StartSubject): Promise<void> {
  const { fullName, branch } = subject
  const here = lookedUp === workspaceId && isCheckout(read(lookup), { instanceId, fullName }, branch) ? workspaceId : null
  set(startForm, {
    ...subject,
    instanceId,
    here,
    useHere: here !== null,
    projects: null,
    projectId: null,
    withAgent: subject.back === 'run',
    busy: false,
    error: null
  })
  set(screen, 'start')
  const answer = await ask(plugin.request('projects.list', { instanceId, fullName }, { timeoutMs: START_TIMEOUT_MS }))
  if (read(startForm)?.key !== subject.key) return
  if (!answer.ok) return updateStart({ projects: [], error: answer.error })
  updateStart({ projects: answer.value, projectId: answer.value.find((project) => project.remote !== null)?.id ?? null })
}

export async function startWorkspace(): Promise<void> {
  const form = read(startForm)
  if (!form || form.busy) return
  const chosen = form.withAgent ? read(agent) : null
  const project = form.projects?.find((entry) => entry.id === form.projectId)
  let request: Promise<Result<unknown>>
  if (form.useHere && form.here && form.branch && chosen) {
    const { instanceId, fullName, branch } = form
    request = plugin.request('agent.start', { instanceId, fullName, branch, workspaceId: form.here, agent: chosen, prompt: form.prompt }, { timeoutMs: START_TIMEOUT_MS })
  } else if (project) {
    request = plugin.request(
      'workspace.start',
      {
        key: form.key,
        projectId: project.id,
        hostId: project.hostId,
        name: form.name.trim(),
        // Orca fetches a remote branch before it starts from it.
        base: form.branch && project.remote ? `${project.remote}/${form.branch}` : null,
        agent: chosen,
        prompt: form.prompt
      },
      { timeoutMs: START_TIMEOUT_MS }
    )
  } else return
  updateStart({ busy: true, error: null })
  const answer = await ask(request)
  if (read(startForm)?.key !== form.key) return
  if (!answer.ok) return updateStart({ busy: false, error: answer.error })
  set(startForm, null)
  const notice = {
    tone: 'success' as const,
    text: form.useHere ? 'Agent started in this workspace.' : `Workspace ${form.name.trim()} started.`,
    ...(form.back === 'issue' ? { kind: 'workspace' as const } : {})
  }
  set(form.back === 'run' ? runNotice : issueNotice, notice)
  set(screen, form.back)
}

export async function openWorkspace(key: string): Promise<void> {
  const answer = await ask(plugin.request('workspace.open', { key }))
  if (!answer.ok) set(read(screen) === 'run' ? runNotice : issueNotice, { tone: 'danger', text: answer.error })
}

/** `url` fills the form for a server the person is about to connect. */
export function showServers(url = ''): void {
  set(serverUrl, url)
  set(token, '')
  set(headerRows, null)
  set(connectError, null)
  set(confirmingDisconnect, null)
  set(screen, 'servers')
}

export async function connect(): Promise<void> {
  if (read(connecting)) return
  set(connecting, true)
  set(connectError, null)
  const headers = read(headerRows)
  const answer = await ask(plugin.request('instances.connect', { url: read(serverUrl), token: read(token), ...(headers ? { headers } : {}) }, { timeoutMs: 60_000 }))
  set(connecting, false)
  if (!answer.ok) return set(connectError, answer.error)
  set(serverUrl, '')
  set(token, '')
  set(headerRows, null)
  set(screen, 'list')
}

export async function disconnect(id: string): Promise<void> {
  set(confirmingDisconnect, null)
  const answer = await ask(plugin.request('instances.disconnect', { id }))
  if (!answer.ok) set(connectError, answer.error)
}

export async function allowChanges(id: string, allow: boolean): Promise<void> {
  const answer = await ask(plugin.request('instances.allowChanges', { id, allow }))
  if (!answer.ok) set(connectError, answer.error)
}

function useInstances(list: Instance[]): void {
  set(instances, list)
  // A server that came or went changes what both tabs can show.
  void lookUpRepo()
  if (read(tab) === 'mine') relist(() => undefined)
}

export function setup(ctx: PanelContext): void {
  workspaceId = null
  listAsk = 0
  lookupAsk = 0
  lookedUp = null
  ctx.subscriptions.push(
    plugin.on('instances.changed', useInstances),
    plugin.on('links.changed', (all) => set(links, all)),
    plugin.on('watches.changed', (all) => set(watches, all)),
    on('workspace.changed', ({ context }) => {
      // Also sent when terminals open or close, which changes nothing here.
      const next = context?.workspaceId ?? null
      if (next === workspaceId && read(lookup)) return
      workspaceId = next
      if (read(instances)) void lookUpRepo()
    })
  )
  void ask(plugin.request('instances.list')).then((answer) => {
    if (answer.ok) useInstances(answer.value)
    else set(lookupError, answer.error)
  })
  void ask(plugin.request('watch.list')).then((answer) => answer.ok && set(watches, answer.value))
  void ask(plugin.request('links.list')).then((answer) => answer.ok && set(links, answer.value))
}
