// The Actions part of the panel's state.
import type { RepoRef, Result, Run } from './protocol'
import { buildFixPrompt, fixName } from './start'
import { ask, focusedBranch, openStart, setState, state, updateState, type LogState, type OpenedRun, type RunListing } from './state'

const EMPTY: RunListing = { runs: [], pull: null, nextPage: null, loading: true, error: null }

// Only the newest question may answer, as in the issue list.
let runAsk = 0
let listedFor: string | null = null

async function readPage(page: number, before: Run[]): Promise<void> {
  const ref = state.repo
  const mine = ++runAsk
  if (!ref) return setState('runListing', { ...EMPTY, loading: false })
  const answer = await ask(
    orca.plugin.request('runs.list', {
      instanceId: ref.instanceId,
      fullName: ref.fullName,
      branch: state.thisBranchOnly ? focusedBranch() : null,
      failed: state.failedOnly,
      page
    })
  )
  if (mine !== runAsk) return
  if (!answer.ok) return updateState('runListing', (old) => ({ ...old, runs: before, loading: false, error: answer.error }))
  // A run that started meanwhile moves the others to the next page.
  const known = new Set(before.map((run) => run.id))
  setState('runListing', {
    ...answer.value,
    runs: [...before, ...answer.value.runs.filter((run) => !known.has(run.id))],
    loading: false,
    error: null
  })
}

export async function reloadRuns(): Promise<void> {
  const ref = state.repo
  const wanted = JSON.stringify([ref?.instanceId, ref?.fullName, state.thisBranchOnly ? focusedBranch() : null, state.failedOnly])
  // Another repository's or branch's runs must not stay in view while these load.
  if (wanted !== listedFor) setState('runListing', EMPTY)
  else updateState('runListing', (old) => ({ ...old, loading: true, error: null }))
  listedFor = wanted
  await readPage(1, [])
}

export async function loadMoreRuns(): Promise<void> {
  const { nextPage, runs } = state.runListing
  if (!nextPage) return
  updateState('runListing', (old) => ({ ...old, loading: true, error: null }))
  await readPage(nextPage, runs)
}

/** A help beside the runs: without the permission to see runners or mirrors, nothing is said about them. */
export async function loadSurroundings(): Promise<void> {
  const ref = state.repo
  setState('runners', [])
  setState('mirrors', [])
  if (!ref) return
  const { instanceId, fullName } = ref
  await Promise.all([
    ask(orca.plugin.request('runners.list', { instanceId, fullName })).then((answer) => {
      if (answer.ok && state.repo === ref) setState('runners', answer.value)
    }),
    ask(orca.plugin.request('mirrors.list', { instanceId, fullName })).then((answer) => {
      if (answer.ok && state.repo === ref) setState('mirrors', answer.value ?? [])
    })
  ])
}

export const isOpenedRun = ({ instanceId, run }: OpenedRun): boolean =>
  state.openedRun?.instanceId === instanceId && state.openedRun.run.url === run.url

export async function openRun(run: Run): Promise<void> {
  const ref = state.repo
  if (!ref) return
  const target = { instanceId: ref.instanceId, fullName: ref.fullName, run, jobs: null, error: null }
  setState('openedRun', target)
  setState('openedLog', null)
  setState('runNotice', null)
  setState('screen', 'run')
  await readRun(target)
}

const refOf = ({ instanceId, fullName, run }: OpenedRun) => ({ instanceId, fullName, id: run.id })

async function readRun(target: OpenedRun): Promise<void> {
  const answer = await ask(orca.plugin.request('run.get', refOf(target)))
  if (!isOpenedRun(target)) return
  if (!answer.ok) return setState('openedRun', { ...target, error: answer.error })
  setState('openedRun', { ...target, run: answer.value.run, jobs: answer.value, error: null })
  // The log of what failed is what a failed run is opened for.
  const failed = answer.value.jobs.find((job) => job.status === 'failure')
  if (failed && answer.value.features.logs && !state.openedLog) await toggleLog(failed.id)
}

export async function refreshRun(): Promise<void> {
  const target = state.openedRun
  if (!target) return
  setState('openedLog', null)
  setState('runNotice', null)
  await readRun(target)
}

export async function toggleLog(jobId: number): Promise<void> {
  const target = state.openedRun
  if (!target) return
  if (state.openedLog?.jobId === jobId) return setState('openedLog', null)
  const asked: LogState = { jobId, log: null, error: null }
  setState('openedLog', asked)
  const answer = await ask(orca.plugin.request('job.log', { instanceId: target.instanceId, fullName: target.fullName, jobId }))
  if (state.openedLog === asked) setState('openedLog', answer.ok ? { ...asked, log: answer.value } : { ...asked, error: answer.error })
}

/** Collects what failed, and offers to start an agent with it. */
export async function prepareFix(): Promise<void> {
  const target = state.openedRun
  if (!target || state.runBusy) return
  setState('runBusy', true)
  setState('runNotice', null)
  const answer = await ask(orca.plugin.request('run.failure', refOf(target), { timeoutMs: 60_000 }))
  setState('runBusy', false)
  if (!isOpenedRun(target) || state.screen !== 'run') return
  if (!answer.ok) return setState('runNotice', { tone: 'danger', text: answer.error })
  await openStart(target.instanceId, {
    key: `${target.instanceId}:${target.fullName}!run${target.run.id}`,
    fullName: target.fullName,
    subject: `${target.run.workflow} #${target.run.number} ${target.run.title}`,
    back: 'run',
    branch: answer.value.branch,
    name: fixName(target.run),
    prompt: buildFixPrompt(target.fullName, answer.value)
  })
}

async function changeRun(change: (target: OpenedRun) => Promise<Result<null>>, done: string): Promise<void> {
  const target = state.openedRun
  if (!target || state.runBusy) return
  setState('runBusy', true)
  setState('runNotice', null)
  const answer = await ask(change(target))
  setState('runBusy', false)
  if (!isOpenedRun(target)) return
  if (answer.ok) await refreshRun()
  setState('runNotice', answer.ok ? { tone: 'success', text: done } : { tone: 'danger', text: answer.error })
}

/** Runs one job again, with those that need it, or with null the whole run. */
export const rerun = (jobId: number | null): Promise<void> =>
  changeRun((target) => orca.plugin.request('run.rerun', { ...refOf(target), jobId }), 'Running again. Refresh to follow it.')

export const cancelRun = (): Promise<void> => changeRun((target) => orca.plugin.request('run.cancel', refOf(target)), 'Cancelled.')

export async function setWatch(ref: RepoRef, on: boolean): Promise<void> {
  setState('watchError', null)
  const answer = await ask(orca.plugin.request('watch.set', { instanceId: ref.instanceId, fullName: ref.fullName, on }))
  const problem = answer.ok ? answer.value : answer.error
  if (problem) setState('watchError', problem)
}
