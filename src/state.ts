// The panel's state and what changes it. The views read it and call these actions.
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
  type Run,
  type Runner,
  type Scope,
  type Mirror,
  type JobList,
  type JobLog,
  type Pull,
  runKey
} from './protocol'
import { isCheckout } from './remote'
import { buildPrompt, workspaceName } from './start'
import { loadSurroundings, reloadRuns } from './runs'

export type Tab = 'repo' | 'mine' | 'actions'
export type Screen = 'list' | 'issue' | 'new' | 'run' | 'start' | 'servers'
export type Listing = { issues: Issue[]; total: number | null; nextPage: number | null; loading: boolean; error: string | null }
export type Opened = { instanceId: string; issue: Issue; detail: IssueDetail | null; error: string | null }
export type Notice = { tone: 'success' | 'danger'; text: string }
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
  busy: boolean
  error: string | null
}
export type RunListing = { runs: Run[]; pull: Pull | null; nextPage: number | null; loading: boolean; error: string | null }
export type OpenedRun = RepoRef & { run: Run; jobs: JobList | null; error: string | null }
export type LogState = { jobId: number; log: JobLog | null; error: string | null }

const EMPTY: Listing = { issues: [], total: null, nextPage: null, loading: true, error: null }
const EMPTY_RUNS: RunListing = { runs: [], pull: null, nextPage: null, loading: true, error: null }
const NO_FACETS: Facets = { labels: [], milestones: [] }
const START_TIMEOUT_MS = 120_000

export type State = {
  instances: Instance[] | null
  links: Links
  screen: Screen
  tab: Tab
  issueState: IssueState
  search: string
  listing: Listing
  lookup: RepoLookup | null
  lookupError: string | null
  repo: RepoRef | null
  assignedToMe: boolean
  labels: string[]
  excludedLabels: string[]
  milestone: string | null
  facets: Facets
  filtersOpen: boolean
  mineInstanceId: string | null
  scope: Scope
  opened: Opened | null
  comment: string
  issueBusy: boolean
  issueNotice: Notice | null
  drafts: Record<string, Draft>
  draftRepo: RepoRef | null
  draftBusy: boolean
  draftError: string | null
  startForm: StartForm | null
  agent: string
  serverUrl: string
  token: string
  headerRows: Header[] | null
  connecting: boolean
  connectError: string | null
  confirmingDisconnect: string | null
  runListing: RunListing
  runners: Runner[]
  mirrors: Mirror[]
  watches: RepoRef[]
  watchError: string | null
  thisBranchOnly: boolean
  failedOnly: boolean
  openedRun: OpenedRun | null
  openedLog: LogState | null
  runBusy: boolean
  runNotice: Notice | null
}

export const state: State = {
  instances: null,
  links: {},
  screen: 'list',
  tab: 'repo',
  issueState: 'open',
  search: '',
  listing: EMPTY,
  lookup: null,
  lookupError: null,
  repo: null,
  assignedToMe: false,
  labels: [],
  excludedLabels: [],
  milestone: null,
  facets: NO_FACETS,
  filtersOpen: false,
  mineInstanceId: null,
  scope: 'assigned',
  opened: null,
  comment: '',
  issueBusy: false,
  issueNotice: null,
  drafts: {},
  draftRepo: null,
  draftBusy: false,
  draftError: null,
  startForm: null,
  agent: 'claude',
  serverUrl: '',
  token: '',
  headerRows: null,
  connecting: false,
  connectError: null,
  confirmingDisconnect: null,
  runListing: EMPTY_RUNS,
  runners: [],
  mirrors: [],
  watches: [],
  watchError: null,
  thisBranchOnly: true,
  failedOnly: false,
  openedRun: null,
  openedLog: null,
  runBusy: false,
  runNotice: null
}

type Listener = () => void
const listeners = new Set<Listener>()
let scheduled = false

export function subscribe(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function notify(): void {
  if (scheduled) return
  scheduled = true
  queueMicrotask(() => {
    scheduled = false
    for (const listener of listeners) listener()
  })
}

const PERSISTED: readonly { field: keyof State; key: string; legacy?: readonly string[] }[] = [
  { field: 'tab', key: 'tab' },
  { field: 'issueState', key: 'issueState' },
  { field: 'assignedToMe', key: 'assignedToMe' },
  { field: 'mineInstanceId', key: 'mineInstance', legacy: ['mineInstanceId'] },
  { field: 'scope', key: 'scope' },
  { field: 'agent', key: 'agent' },
  { field: 'thisBranchOnly', key: 'runsThisBranch', legacy: ['thisBranchOnly'] },
  { field: 'failedOnly', key: 'runsFailed', legacy: ['failedOnly'] }
]

export function setState<K extends keyof State>(key: K, value: State[K], redraw = true): void {
  if (Object.is(state[key], value)) return
  state[key] = value
  const stored = PERSISTED.find((entry) => entry.field === key)
  if (stored) {
    void orca.storage.set(stored.key, value as string | boolean | null).catch(() => undefined)
  }
  if (redraw) notify()
}

export function updateState<K extends keyof State>(key: K, updater: (previous: State[K]) => State[K], redraw = true): void {
  const previous = state[key]
  const next = updater(previous)
  if (!Object.is(previous, next)) setState(key, next, redraw)
}

export async function loadPersisted(): Promise<void> {
  const legacyAnswer = await ask(orca.plugin.request('state.legacy'))
  const legacy = legacyAnswer.ok ? legacyAnswer.value : {}
  const values = await Promise.all(
    PERSISTED.map(async (entry) => {
      for (const key of [entry.key, ...(entry.legacy ?? []), `plugin/${entry.key}`]) {
        const raw = await orca.storage.get(key).catch(() => null)
        if (raw === null || raw === undefined) continue
        const value =
          typeof raw === 'object' && raw !== null && !Array.isArray(raw) && 'version' in raw && 'value' in raw ? raw.value : raw
        return [entry.field, value] as const
      }
      for (const key of [entry.key, ...(entry.legacy ?? [])]) {
        if (Object.hasOwn(legacy, key)) {
          const value = legacy[key]
          if (value !== null && value !== undefined) return [entry.field, value] as const
        }
      }
      return [entry.field, null] as const
    })
  )
  for (const [field, value] of values) {
    if (value === null || value === undefined) continue
    ;(state as Record<string, unknown>)[field] = value
  }
}

/** The worker answers failures as values; a rejection here means that Orca could not run the request. */
export async function ask<T>(request: Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await request
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Orca could not run the request.' }
  }
}

export const signedIn = (): Instance[] => (state.instances ?? []).filter((instance) => instance.login !== null)
export const instanceById = (id: string): Instance | undefined => state.instances?.find((instance) => instance.id === id)
/** The account whose issues "My issues" shows: the chosen one while it is connected, else the first. */
export const mineInstance = (): Instance | undefined => {
  const all = signedIn()
  return all.find((instance) => instance.id === state.mineInstanceId) ?? all[0]
}

function currentQuery(page: number): IssueQuery | null {
  const shared = { state: state.issueState, search: state.search.trim(), page }
  if (state.tab === 'mine') {
    const instance = mineInstance()
    return instance ? { ...shared, instanceId: instance.id, scope: state.scope } : null
  }
  const ref = state.repo
  if (!ref) return null
  return {
    ...shared,
    instanceId: ref.instanceId,
    repo: ref.fullName,
    mine: state.assignedToMe && Boolean(instanceById(ref.instanceId)?.login),
    labels: state.labels,
    excludedLabels: state.excludedLabels,
    milestone: state.milestone
  }
}

// Only the newest question may answer: a slow reply must not replace what was asked after it.
let listAsk = 0

export async function reload(): Promise<void> {
  const mine = ++listAsk
  const query = currentQuery(1)
  if (!query) return setState('listing', { ...EMPTY, loading: false })
  // The old rows stay while new ones load, so the list does not flicker on each filter.
  updateState('listing', (old) => ({ ...old, loading: true, error: null }))
  const answer = await ask(orca.plugin.request('issues.list', query))
  if (mine !== listAsk) return
  setState('listing', answer.ok ? { ...answer.value, loading: false, error: null } : { ...EMPTY, loading: false, error: answer.error })
}

export async function loadMore(): Promise<void> {
  const { nextPage } = state.listing
  const query = nextPage && currentQuery(nextPage)
  if (!query) return
  const mine = ++listAsk
  updateState('listing', (old) => ({ ...old, loading: true, error: null }))
  const answer = await ask(orca.plugin.request('issues.list', query))
  if (mine !== listAsk) return
  updateState('listing', (old) => {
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
  setState('listing', EMPTY)
  void reload()
}

export function showTab(next: Tab): void {
  if (next !== 'actions') return relist(() => setState('tab', next))
  setState('tab', next)
  void reloadRuns()
  void loadSurroundings()
}

export function refresh(): void {
  // Also finds a remote added since the workspace was focused.
  if (state.tab === 'mine') void reload()
  else void lookUpRepo()
}

async function loadFacets(ref: RepoRef): Promise<void> {
  setState('facets', NO_FACETS)
  const answer = await ask(orca.plugin.request('issues.facets', ref))
  // The filters are a help: without them the list still works, and shows its own error.
  if (answer.ok && state.repo === ref) setState('facets', answer.value)
}

export function chooseRepo(ref: RepoRef | null): void {
  const change = () => {
    setState('repo', ref)
    setState('labels', [])
    setState('excludedLabels', [])
    setState('milestone', null)
  }
  if (state.tab === 'repo') relist(change)
  else change()
  if (state.tab === 'actions') showTab('actions')
  if (ref) void loadFacets(ref)
}

let workspaceId: string | null = null
let lookupAsk = 0
/** The workspace `lookup` is about, which trails the focused one while Git is read. */
let lookedUp: string | null = null

async function lookUpRepo(): Promise<void> {
  const mine = ++lookupAsk
  const asked = workspaceId
  const answer = await ask(orca.plugin.request('repo.lookup', { workspaceId }))
  if (mine !== lookupAsk) return
  lookedUp = asked
  setState('lookupError', answer.ok ? null : answer.error)
  setState('lookup', answer.ok ? answer.value : null)
  const found = answer.ok && answer.value.kind === 'found' ? answer.value.repos : []
  const current = state.repo
  // Keeps the filters while the same repository is still there.
  const same = found.some((ref) => ref.instanceId === current?.instanceId && ref.fullName === current.fullName)
  if (!same) chooseRepo(found[0] ?? null)
  else if (state.tab === 'repo') void reload()
  else if (state.tab === 'actions') showTab('actions')
}

export function toggleLabel(name: string): void {
  updateState('labels', (all) => (all.includes(name) ? all.filter((label) => label !== name) : [...all, name]))
  void reload()
}

export function toggleExcludedLabel(name: string): void {
  updateState('excludedLabels', (all) => (all.includes(name) ? all.filter((label) => label !== name) : [...all, name]))
  void reload()
}

export function clearFilters(): void {
  setState('search', '')
  setState('assignedToMe', false)
  setState('labels', [])
  setState('excludedLabels', [])
  setState('milestone', null)
  void reload()
}

const refOf = ({ instanceId, issue }: Opened) => ({ instanceId, fullName: issue.repo, number: issue.number })
export const keyOf = ({ instanceId, issue }: Pick<Opened, 'instanceId' | 'issue'>): string => issueKey(instanceId, issue)
const isOpened = (target: Opened): boolean => state.opened !== null && keyOf(state.opened) === keyOf(target)

/** The focused workspace's branch, or null on a detached commit. */
export function focusedBranch(): string | null {
  return state.lookup?.kind === 'found' ? state.lookup.branch : null
}

export function listedInstanceId(): string | null {
  return state.tab === 'mine' ? (mineInstance()?.id ?? null) : (state.repo?.instanceId ?? null)
}

export async function openIssue(instanceId: string, issue: Issue): Promise<void> {
  const target: Opened = { instanceId, issue, detail: null, error: null }
  setState('opened', target)
  setState('comment', '')
  setState('issueNotice', null)
  setState('screen', 'issue')
  const answer = await ask(orca.plugin.request('issue.get', refOf(target)))
  if (isOpened(target)) setState('opened', answer.ok ? { ...target, issue: answer.value, detail: answer.value } : { ...target, error: answer.error })
}

export type Draft = { title: string; body: string }
const NO_DRAFT: Draft = { title: '', body: '' }
const draftKey = ({ instanceId, fullName }: RepoRef) => `${instanceId}:${fullName}`
export const draftFor = (ref: RepoRef): Draft => state.drafts[draftKey(ref)] ?? NO_DRAFT
export const updateDraft = (ref: RepoRef, change: Partial<Draft>, redraw = true): void =>
  updateState('drafts', (all) => ({ ...all, [draftKey(ref)]: { ...draftFor(ref), ...change } }), redraw)

/** The draft stays when the person leaves, until it is sent. */
export function newIssue(): void {
  const ref = state.repo
  if (!ref) return
  setState('draftRepo', ref)
  setState('draftError', null)
  setState('screen', 'new')
}

export async function createIssue(): Promise<void> {
  const ref = state.draftRepo
  if (!ref) return
  const draft = draftFor(ref)
  const title = draft.title.trim()
  if (!title || state.draftBusy) return
  setState('draftBusy', true)
  setState('draftError', null)
  const answer = await ask(orca.plugin.request('issue.create', { instanceId: ref.instanceId, fullName: ref.fullName, title, body: draft.body.trim() }))
  setState('draftBusy', false)
  if (!answer.ok) return setState('draftError', answer.error)
  updateDraft(ref, NO_DRAFT)
  void reload()
  if (state.screen !== 'new') return
  setState('opened', { instanceId: ref.instanceId, issue: answer.value, detail: answer.value, error: null })
  setState('comment', '')
  setState('issueNotice', { tone: 'success', text: 'Issue created.' })
  setState('screen', 'issue')
}

export async function sendComment(): Promise<void> {
  const target = state.opened
  const body = state.comment.trim()
  if (!target || !body) return
  setState('issueBusy', true)
  const answer = await ask(orca.plugin.request('issue.comment', { ...refOf(target), body }))
  setState('issueBusy', false)
  if (!isOpened(target)) return
  if (!answer.ok) return setState('issueNotice', { tone: 'danger', text: answer.error })
  setState('comment', '')
  setState('issueNotice', { tone: 'success', text: 'Comment added.' })
  updateState('opened', (now) => now && { ...now, issue: { ...now.issue, comments: now.issue.comments + 1 } })
}

export async function changeIssueState(next: IssueState): Promise<void> {
  const target = state.opened
  if (!target) return
  setState('issueBusy', true)
  const answer = await ask(orca.plugin.request('issue.setState', { ...refOf(target), state: next }))
  setState('issueBusy', false)
  if (answer.ok) void reload()
  if (!isOpened(target)) return
  setState('issueNotice', answer.ok ? { tone: 'success', text: next === 'closed' ? 'Issue closed.' : 'Issue reopened.' } : { tone: 'danger', text: answer.error })
  if (answer.ok) setState('opened', { ...target, issue: answer.value, detail: answer.value })
}

export const updateStart = (change: Partial<StartForm>, redraw = true): void =>
  updateState('startForm', (form) => form && { ...form, ...change }, redraw)

export async function prepareStart(): Promise<void> {
  const target = state.opened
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
  const here = lookedUp === workspaceId && isCheckout(state.lookup, { instanceId, fullName }, branch) ? workspaceId : null
  setState('startForm', { ...subject, instanceId, here, useHere: here !== null && state.agent !== 'none', projects: null, projectId: null, busy: false, error: null })
  setState('screen', 'start')
  const answer = await ask(orca.plugin.request('projects.list', { instanceId, fullName }, { timeoutMs: START_TIMEOUT_MS }))
  if (state.startForm?.key !== subject.key) return
  if (!answer.ok) return updateStart({ projects: [], error: answer.error })
  updateStart({ projects: answer.value, projectId: answer.value.find((project) => project.remote !== null)?.id ?? null })
}

export async function startWorkspace(): Promise<void> {
  const form = state.startForm
  if (!form || form.busy) return
  const chosen = state.agent === 'none' ? null : state.agent
  const project = form.projects?.find((entry) => entry.id === form.projectId)
  let request: Promise<Result<unknown>>
  if (form.useHere && form.here && form.branch && chosen) {
    const { instanceId, fullName, branch } = form
    request = orca.plugin.request('agent.start', { instanceId, fullName, branch, workspaceId: form.here, agent: chosen, prompt: form.prompt }, { timeoutMs: START_TIMEOUT_MS })
  } else if (project) {
    request = orca.plugin.request(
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
  if (state.startForm?.key !== form.key) return
  if (!answer.ok) return updateStart({ busy: false, error: answer.error })
  setState('startForm', null)
  const notice = { tone: 'success' as const, text: form.useHere ? 'Agent started in this workspace.' : `Workspace ${form.name.trim()} started.` }
  setState(form.back === 'run' ? 'runNotice' : 'issueNotice', notice)
  setState('screen', form.back)
}

export async function openWorkspace(key: string): Promise<void> {
  const answer = await ask(orca.plugin.request('workspace.open', { key }))
  if (!answer.ok) setState(state.screen === 'run' ? 'runNotice' : 'issueNotice', { tone: 'danger', text: answer.error })
}

/** `url` fills the form for a server the person is about to connect. */
export function showServers(url = ''): void {
  setState('serverUrl', url)
  setState('token', '')
  setState('headerRows', null)
  setState('connectError', null)
  setState('confirmingDisconnect', null)
  setState('screen', 'servers')
}

export async function connect(): Promise<void> {
  if (state.connecting) return
  setState('connecting', true)
  setState('connectError', null)
  const headers = state.headerRows
  const answer = await ask(
    orca.plugin.request('instances.connect', { url: state.serverUrl, token: state.token, ...(headers ? { headers } : {}) }, { timeoutMs: 60_000 })
  )
  setState('connecting', false)
  if (!answer.ok) return setState('connectError', answer.error)
  setState('serverUrl', '')
  setState('token', '')
  setState('headerRows', null)
  setState('screen', 'list')
}

export async function disconnect(id: string): Promise<void> {
  setState('confirmingDisconnect', null)
  const answer = await ask(orca.plugin.request('instances.disconnect', { id }))
  if (!answer.ok) setState('connectError', answer.error)
}

export async function allowChanges(id: string, allow: boolean): Promise<void> {
  const answer = await ask(orca.plugin.request('instances.allowChanges', { id, allow }))
  if (!answer.ok) setState('connectError', answer.error)
}

function useInstances(list: Instance[]): void {
  setState('instances', list)
  // A server that came or went changes what both tabs can show.
  void lookUpRepo()
  if (state.tab === 'mine') relist(() => undefined)
}

export function setup(): void {
  workspaceId = null
  listAsk = 0
  lookupAsk = 0
  lookedUp = null
  orca.plugin.on('instances.changed', useInstances)
  orca.plugin.on('links.changed', (all) => setState('links', all))
  orca.plugin.on('watches.changed', (all) => setState('watches', all))
  orca.on('workspace.changed', ({ context }) => {
    // Also sent when terminals open or close, which changes nothing here.
    const next = context?.workspaceId ?? null
    if (next === workspaceId && state.lookup) return
    workspaceId = next
    if (state.instances) void lookUpRepo()
  })
  void ask(orca.plugin.request('instances.list')).then((answer) => {
    if (answer.ok) useInstances(answer.value)
    else setState('lookupError', answer.error)
  })
  void ask(orca.plugin.request('watch.list')).then((answer) => answer.ok && setState('watches', answer.value))
  void ask(orca.plugin.request('links.list')).then((answer) => answer.ok && setState('links', answer.value))
}

export const keyOfRun = ({ instanceId, fullName, run }: OpenedRun): string => runKey(instanceId, fullName, run)
