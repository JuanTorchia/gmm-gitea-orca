// The Actions part of the panel's state.
import { atom, plugin, read, set, update } from 'orca'
import type { JobList, Pull, RepoRef, Run, Runner } from './protocol'
import { ask, focusedBranch, repo, screen } from './state'

export type RunListing = { runs: Run[]; pull: Pull | null; nextPage: number | null; loading: boolean; error: string | null }
export type OpenedRun = RepoRef & { run: Run; jobs: JobList | null; error: string | null }

const EMPTY: RunListing = { runs: [], pull: null, nextPage: null, loading: true, error: null }

export const runListing = atom<RunListing>(EMPTY)
export const runners = atom<Runner[]>([])
export const thisBranchOnly = atom('runsThisBranch', true, { persist: 'plugin' })
export const failedOnly = atom('runsFailed', false, { persist: 'plugin' })
export const openedRun = atom<OpenedRun | null>(null)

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

/** A help beside the runs: without the permission to see runners, nothing is said about them. */
export async function loadRunners(): Promise<void> {
  const ref = read(repo)
  set(runners, [])
  if (!ref) return
  const answer = await ask(plugin.request('runners.list', { instanceId: ref.instanceId, fullName: ref.fullName }))
  if (answer.ok && read(repo) === ref) set(runners, answer.value)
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
  set(screen, 'run')
  const answer = await ask(plugin.request('run.jobs', { instanceId: ref.instanceId, fullName: ref.fullName, id: run.id, number: run.number }))
  if (isOpenedRun(target)) set(openedRun, answer.ok ? { ...target, jobs: answer.value } : { ...target, error: answer.error })
}
