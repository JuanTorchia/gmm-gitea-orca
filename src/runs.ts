// The Actions part of the panel's state.
import { atom, plugin, read, set, update } from 'orca'
import { type JobList, type JobLog, type Mirror, type Pull, type RepoRef, type Result, type Run, runKey, type Runner } from './protocol'
import { buildFixPrompt, fixName } from './start'
import { ask, focusedBranch, openStart, repo, screen } from './state'

export type RunListing = { runs: Run[]; pull: Pull | null; nextPage: number | null; loading: boolean; error: string | null }
export type OpenedRun = RepoRef & { run: Run; jobs: JobList | null; error: string | null }
export type LogState = { jobId: number; log: JobLog | null; error: string | null }

const EMPTY: RunListing = { runs: [], pull: null, nextPage: null, loading: true, error: null }

export const runListing = atom<RunListing>(EMPTY)
export const runners = atom<Runner[]>([])
export const mirrors = atom<Mirror[]>([])
export const watches = atom<RepoRef[]>([])
export const watchError = atom<string | null>(null)
export const thisBranchOnly = atom('runsThisBranch', true, { persist: 'plugin' })
export const failedOnly = atom('runsFailed', false, { persist: 'plugin' })
export const openedRun = atom<OpenedRun | null>(null)
export const openedLog = atom<LogState | null>(null)
export const runBusy = atom(false)
export const runNotice = atom<{ tone: 'success' | 'danger'; text: string } | null>(null)

// Only the newest question may answer, as in the issue list.
let runAsk = 0
let listedFor: string | null = null

async function readPage(page: number, before: Run[]): Promise<void> {
  const ref = read(repo)
  const mine = ++runAsk
  if (!ref) return set(runListing, { ...EMPTY, loading: false })
  const answer = await ask(
    plugin.request('runs.list', {
      instanceId: ref.instanceId,
      fullName: ref.fullName,
      branch: read(thisBranchOnly) ? focusedBranch() : null,
      failed: read(failedOnly),
      page
    })
  )
  if (mine !== runAsk) return
  if (!answer.ok) return update(runListing, (old) => ({ ...old, runs: before, loading: false, error: answer.error }))
  // A run that started meanwhile moves the others to the next page.
  const known = new Set(before.map((run) => run.id))
  set(runListing, { ...answer.value, runs: [...before, ...answer.value.runs.filter((run) => !known.has(run.id))], loading: false, error: null })
}

export async function reloadRuns(): Promise<void> {
  const ref = read(repo)
  const wanted = JSON.stringify([ref?.instanceId, ref?.fullName, read(thisBranchOnly) ? focusedBranch() : null, read(failedOnly)])
  // Another repository's or branch's runs must not stay in view while these load.
  if (wanted !== listedFor) set(runListing, EMPTY)
  else update(runListing, (old) => ({ ...old, loading: true, error: null }))
  listedFor = wanted
  await readPage(1, [])
}

export async function loadMoreRuns(): Promise<void> {
  const { nextPage, runs } = read(runListing)
  if (!nextPage) return
  update(runListing, (old) => ({ ...old, loading: true, error: null }))
  await readPage(nextPage, runs)
}

/** A help beside the runs: without the permission to see runners or mirrors, nothing is said about them. */
export async function loadSurroundings(): Promise<void> {
  const ref = read(repo)
  set(runners, [])
  set(mirrors, [])
  if (!ref) return
  const { instanceId, fullName } = ref
  await Promise.all([
    ask(plugin.request('runners.list', { instanceId, fullName })).then((answer) => {
      if (answer.ok && read(repo) === ref) set(runners, answer.value)
    }),
    ask(plugin.request('mirrors.list', { instanceId, fullName })).then((answer) => {
      if (answer.ok && read(repo) === ref) set(mirrors, answer.value ?? [])
    })
  ])
}

export const isOpenedRun = ({ instanceId, run }: OpenedRun): boolean => {
  const now = read(openedRun)
  return now?.instanceId === instanceId && now.run.url === run.url
}

export async function openRun(run: Run): Promise<void> {
  const ref = read(repo)
  if (!ref) return
  const target: OpenedRun = { instanceId: ref.instanceId, fullName: ref.fullName, run, jobs: null, error: null }
  set(openedRun, target)
  set(openedLog, null)
  set(runNotice, null)
  set(screen, 'run')
  await readRun(target)
}

const refOf = ({ instanceId, fullName, run }: OpenedRun) => ({ instanceId, fullName, id: run.id })

async function readRun(target: OpenedRun): Promise<void> {
  const answer = await ask(plugin.request('run.get', refOf(target)))
  if (!isOpenedRun(target)) return
  if (!answer.ok) return set(openedRun, { ...target, error: answer.error })
  set(openedRun, { ...target, run: answer.value.run, jobs: answer.value, error: null })
  // The log of what failed is what a failed run is opened for.
  const failed = answer.value.jobs.find((job) => job.status === 'failure')
  if (failed && answer.value.features.logs && !read(openedLog)) await toggleLog(failed.id)
}

export async function refreshRun(): Promise<void> {
  const target = read(openedRun)
  if (!target) return
  set(openedLog, null)
  set(runNotice, null)
  await readRun(target)
}

export async function toggleLog(jobId: number): Promise<void> {
  const target = read(openedRun)
  if (!target) return
  if (read(openedLog)?.jobId === jobId) return set(openedLog, null)
  const asked: LogState = { jobId, log: null, error: null }
  set(openedLog, asked)
  const answer = await ask(plugin.request('job.log', { instanceId: target.instanceId, fullName: target.fullName, jobId }))
  if (read(openedLog) === asked) set(openedLog, answer.ok ? { ...asked, log: answer.value } : { ...asked, error: answer.error })
}

export const keyOfRun = ({ instanceId, fullName, run }: OpenedRun): string => runKey(instanceId, fullName, run)

/** Collects what failed, and offers to start an agent with it. */
export async function prepareFix(): Promise<void> {
  const target = read(openedRun)
  if (!target || read(runBusy)) return
  set(runBusy, true)
  set(runNotice, null)
  const answer = await ask(plugin.request('run.failure', refOf(target), { timeoutMs: 60_000 }))
  set(runBusy, false)
  if (!isOpenedRun(target) || read(screen) !== 'run') return
  if (!answer.ok) return set(runNotice, { tone: 'danger', text: answer.error })
  await openStart(target.instanceId, {
    key: keyOfRun(target),
    fullName: target.fullName,
    subject: `${target.run.workflow} #${target.run.number} ${target.run.title}`,
    back: 'run',
    branch: answer.value.branch,
    name: fixName(target.run),
    prompt: buildFixPrompt(target.fullName, answer.value)
  })
}

async function changeRun(change: (target: OpenedRun) => Promise<Result<null>>, done: string): Promise<void> {
  const target = read(openedRun)
  if (!target || read(runBusy)) return
  set(runBusy, true)
  set(runNotice, null)
  const answer = await ask(change(target))
  set(runBusy, false)
  if (!isOpenedRun(target)) return
  if (answer.ok) await refreshRun()
  set(runNotice, answer.ok ? { tone: 'success', text: done } : { tone: 'danger', text: answer.error })
}

/** Runs one job again, with those that need it, or with null the whole run. */
export const rerun = (jobId: number | null): Promise<void> =>
  changeRun((target) => plugin.request('run.rerun', { ...refOf(target), jobId }), 'Running again. Refresh to follow it.')

export const cancelRun = (): Promise<void> => changeRun((target) => plugin.request('run.cancel', refOf(target)), 'Cancelled.')

export async function setWatch(ref: RepoRef, on: boolean): Promise<void> {
  set(watchError, null)
  const answer = await ask(plugin.request('watch.set', { instanceId: ref.instanceId, fullName: ref.fullName, on }))
  const problem = answer.ok ? answer.value : answer.error
  if (problem) set(watchError, problem)
}
