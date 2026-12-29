// Actions runs and jobs. Gitea and Forgejo grew these endpoints apart, so both shapes are read here.
import { GiteaError, readTail, repoPath, request, secretsOf, type Server } from './gitea'
import { cleanLine, cleanLog } from './log'
import type { ActionsFeatures, FailureReport, Job, JobList, JobLog, Pull, Run, RunPage, RunQuery, Runner, RunStatus, Step } from './protocol'

const PAGE_SIZE = 20
const TASK_PAGE_SIZE = 50
/** How far back the jobs of a run are looked for on servers that only list the repository's tasks. */
const MAX_TASK_PAGES = 4
/** Failed jobs whose steps are asked for one by one. */
const MAX_DETAILS = 5
const LOG_BYTES = 128 * 1024
/** Failed jobs whose logs an agent gets. */
const MAX_FAILURE_LOGS = 3

export type Version = { name: 'Forgejo' | 'Gitea'; text: string; features: ActionsFeatures }

/** Which Actions endpoints a version has, from the API descriptions each release ships. */
export function readVersion(text: string): Version {
  const [major = 0, minor = 0] = text.split('.').map((part) => Number.parseInt(part, 10) || 0)
  // Forgejo names the Gitea it is compatible with after a plus sign: 15.0.3+gitea-1.22.0.
  if (text.includes('+gitea-')) {
    return { name: 'Forgejo', text: text.split('+')[0], features: { runs: major >= 12, jobs: major >= 16, logs: major >= 16, cancel: major >= 16, rerun: major >= 17 } }
  }
  // After 1.27 comes 28.0.
  const from = (since: number) => (major > 1 ? major : minor) >= since
  return { name: 'Gitea', text, features: { runs: from(25), jobs: from(25), logs: from(25), cancel: from(28), rerun: from(26) } }
}

export async function getVersion(server: Server): Promise<Version> {
  const { data } = await request(server, 'GET', '/version')
  return readVersion(String((data as { version?: unknown } | null)?.version ?? ''))
}

const STATUSES: Record<string, RunStatus> = {
  success: 'success',
  failure: 'failure',
  cancelled: 'cancelled',
  skipped: 'skipped',
  waiting: 'waiting',
  pending: 'waiting',
  queued: 'waiting',
  requested: 'waiting',
  blocked: 'waiting',
  running: 'running',
  in_progress: 'running'
}

/** Gitea puts how a finished run ended in `conclusion`; Forgejo has one `status`. */
const statusOf = (raw: { status?: string; conclusion?: string | null }): RunStatus => STATUSES[raw.conclusion || raw.status || ''] ?? 'unknown'

/** Milliseconds, or null for the zero dates that stand for "not yet". */
function timeOf(text: string | undefined): number | null {
  const time = Date.parse(text ?? '')
  return time > 0 ? time : null
}

type RawRun = {
  id: number
  status?: string
  conclusion?: string | null
  event?: string
  html_url: string
  // Forgejo
  title?: string
  index_in_repo?: number
  workflow_id?: string
  prettyref?: string
  commit_sha?: string
  created?: string
  started?: string
  stopped?: string
  // Gitea
  display_title?: string
  run_number?: number
  path?: string
  head_branch?: string
  head_sha?: string
  started_at?: string
  completed_at?: string
}

function toRun(raw: RawRun): Run {
  const [workflow, ref = ''] = (raw.path ?? raw.workflow_id ?? '').split('@')
  // Forgejo shows a pull request's run as `#12`; Gitea leaves the branch empty and has the ref in `path`.
  const pull = /^#(\d+)$/.exec(raw.prettyref ?? '')?.[1] ?? /^refs\/pull\/(\d+)\//.exec(ref)?.[1]
  return {
    id: raw.id,
    number: Number(raw.index_in_repo ?? raw.run_number ?? raw.id),
    title: cleanLine(raw.title ?? raw.display_title ?? ''),
    workflow: cleanLine(workflow.split('/').at(-1) ?? workflow),
    branch: pull ? null : (raw.prettyref ?? raw.head_branch ?? null) || null,
    pull: pull ? Number(pull) : null,
    event: raw.event ?? '',
    sha: raw.commit_sha ?? raw.head_sha ?? '',
    status: statusOf(raw),
    url: raw.html_url,
    startedAt: timeOf(raw.started ?? raw.started_at) ?? timeOf(raw.created),
    stoppedAt: timeOf(raw.stopped ?? raw.completed_at)
  }
}

type RawPull = { number: number; title: string; html_url: string; head?: { ref?: string; sha?: string; repo?: { full_name?: string } | null } }

/** The open pull request from this branch of the repository itself. */
async function findPull(server: Server, fullName: string, branch: string): Promise<(Pull & { sha: string }) | null> {
  // `head` narrows it where the server knows it, and is ignored elsewhere.
  const { data } = await request(server, 'GET', `${repoPath(fullName)}/pulls`, { params: { state: 'open', sort: 'recentupdate', head: branch, limit: 50 } })
  const raw = (Array.isArray(data) ? (data as RawPull[]) : []).find(
    ({ head }) => head?.ref === branch && head.repo?.full_name?.toLowerCase() === fullName.toLowerCase()
  )
  return raw ? { number: raw.number, title: raw.title, url: raw.html_url, sha: raw.head?.sha ?? '' } : null
}

async function readRuns(server: Server, fullName: string, params: Record<string, string | number | undefined>): Promise<{ runs: Run[]; more: boolean }> {
  const { data } = await request(server, 'GET', `${repoPath(fullName)}/actions/runs`, { params: { ...params, limit: PAGE_SIZE } })
  const { workflow_runs: rows, total_count: total } = (data ?? {}) as { workflow_runs?: RawRun[] | null; total_count?: number }
  return { runs: (rows ?? []).map(toRun), more: Number(params.page) * PAGE_SIZE < (total ?? 0) }
}

export async function listRuns(server: Server, version: Version, query: RunQuery): Promise<RunPage> {
  const { fullName, branch, page } = query
  if (!version.features.runs) {
    throw new GiteaError(`${version.name} ${version.text} does not list Actions runs. It needs Forgejo 12, Gitea 1.25 or newer.`)
  }
  const shared = { page, status: query.failed ? 'failure' : undefined }
  try {
    if (!branch) {
      const { runs, more } = await readRuns(server, fullName, shared)
      return { runs, nextPage: more ? page + 1 : null, pull: null }
    }
    // A pull request's runs belong to it, not to its branch, so they are asked for apart.
    const pull = await findPull(server, fullName, branch).catch(() => null)
    const forgejo = version.name === 'Forgejo'
    const answers = await Promise.all([
      readRuns(server, fullName, { ...shared, ...(forgejo ? { ref: `refs/heads/${branch}` } : { branch }) }),
      ...(pull ? [readRuns(server, fullName, { ...shared, ...(forgejo ? { ref: `refs/pull/${pull.number}/head` } : { head_sha: pull.sha, event: 'pull_request' }) })] : [])
    ])
    const runs = answers.flatMap((answer) => answer.runs).sort((a, b) => b.id - a.id)
    return {
      runs: runs.filter((run, at) => runs.findIndex((other) => other.id === run.id) === at),
      nextPage: answers.some((answer) => answer.more) ? page + 1 : null,
      pull: pull && { number: pull.number, title: pull.title, url: pull.url }
    }
  } catch (error) {
    if (error instanceof GiteaError && error.status === 404) {
      throw new GiteaError('This repository has no Actions, or the token cannot see them.', 404)
    }
    throw error
  }
}

type RawStep = { number: number; name: string; status?: string; conclusion?: string | null }
type RawJob = { id: number; name: string; status?: string; conclusion?: string | null; html_url?: string; steps?: RawStep[] | null }

const toStep = (raw: RawStep): Step => ({ number: raw.number, name: cleanLine(raw.name), status: statusOf(raw) })
const toJob = (raw: RawJob): Job => ({ id: raw.id, name: cleanLine(raw.name), status: statusOf(raw), steps: (raw.steps ?? []).map(toStep) })

/** The latest task of each job. A job that never started has none, so the list may be incomplete. */
async function listTasks(server: Server, fullName: string, run: Pick<Run, 'number'>): Promise<Job[]> {
  const jobs = new Map<string, Job>()
  for (let page = 1; page <= MAX_TASK_PAGES; page++) {
    const { data } = await request(server, 'GET', `${repoPath(fullName)}/actions/tasks`, { params: { page, limit: TASK_PAGE_SIZE } })
    const rows = (data as { workflow_runs?: (RawJob & { run_number: number })[] | null } | null)?.workflow_runs ?? []
    for (const row of rows) if (row.run_number === run.number && !jobs.has(row.name)) jobs.set(row.name, toJob(row))
    if (rows.length < TASK_PAGE_SIZE || (jobs.size > 0 && rows.every((row) => row.run_number !== run.number))) break
  }
  return [...jobs.values()].reverse()
}

const knowsSteps = ({ name, features }: Version): boolean => name === 'Forgejo' && features.rerun

/** Forgejo lists jobs without their steps, and gives those with a single job since 17. */
async function readJob(server: Server, fullName: string, id: number): Promise<Job> {
  const { data } = await request(server, 'GET', `${repoPath(fullName)}/actions/jobs/${id}`)
  return toJob(data as RawJob)
}

async function listJobs(server: Server, version: Version, fullName: string, id: number): Promise<Job[]> {
  const { data } = await request(server, 'GET', `${repoPath(fullName)}/actions/runs/${id}/jobs`, { params: { limit: 50 } })
  const jobs = ((Array.isArray(data) ? data : ((data as { jobs?: unknown } | null)?.jobs ?? [])) as RawJob[]).map(toJob)
  if (!knowsSteps(version)) return jobs
  const failed = jobs.filter((job) => job.status === 'failure').slice(0, MAX_DETAILS)
  const details = await Promise.all(failed.map((job) => readJob(server, fullName, job.id).catch(() => job)))
  return jobs.map((job) => details.find((detail) => detail.id === job.id) ?? job)
}

export async function getRun(server: Server, version: Version, fullName: string, id: number): Promise<JobList> {
  const { name, text, features } = version
  const { data } = await request(server, 'GET', `${repoPath(fullName)}/actions/runs/${id}`)
  const run = toRun(data as RawRun)
  const jobs = await (features.jobs ? listJobs(server, version, fullName, id) : listTasks(server, fullName, run))
  return { run, jobs, partial: !features.jobs, server: `${name} ${text}`, features }
}

/** The end of a job's log: of the step that failed when the server can tell it apart, else of the whole job. */
export async function getLog(server: Server, version: Version, fullName: string, jobId: number): Promise<JobLog> {
  const path = `${repoPath(fullName)}/actions/jobs/${jobId}/logs`
  // What the server masks are its own secrets; these are ours.
  const known = secretsOf(server)
  const step = knowsSteps(version) ? (await readJob(server, fullName, jobId)).steps.find((entry) => entry.status === 'failure') : undefined
  try {
    if (step) {
      const tail = await readTail(server, path, LOG_BYTES, { step: step.number })
      const log = cleanLog(tail.text, tail.cut, known)
      if (log.text) return { ...log, step: step.name }
    }
    const tail = await readTail(server, path, LOG_BYTES)
    return { ...cleanLog(tail.text, tail.cut, known), step: null }
  } catch (error) {
    if (error instanceof GiteaError && error.status === 404) throw new GiteaError('The server has no log for this job. It may have expired, or the job never started.', 404)
    throw error
  }
}

/** What failed in a run, to hand to an agent. */
export async function getFailure(server: Server, version: Version, fullName: string, id: number): Promise<FailureReport> {
  const { run, jobs } = await getRun(server, version, fullName, id)
  const failed = jobs.filter((job) => job.status === 'failure')
  const [branch, logs] = await Promise.all([
    run.pull ? readPullBranch(server, fullName, run.pull).catch(() => null) : run.branch,
    version.features.logs ? Promise.all(failed.slice(0, MAX_FAILURE_LOGS).map((job) => getLog(server, version, fullName, job.id).catch(() => null))) : []
  ])
  return { run, branch, jobs: failed.map(({ name }, at) => ({ name, log: logs[at] ?? null })) }
}

async function readPullBranch(server: Server, fullName: string, number: number): Promise<string | null> {
  const { data } = await request(server, 'GET', `${repoPath(fullName)}/pulls/${number}`)
  const { head } = data as RawPull
  return head?.repo?.full_name?.toLowerCase() === fullName.toLowerCase() ? (head?.ref ?? null) : null
}

/** Runs all of it again, or one job and those that need it. */
export async function rerun(server: Server, { name }: Version, fullName: string, runId: number, jobId: number | null): Promise<void> {
  const run = `${repoPath(fullName)}/actions/runs/${runId}`
  const job = name === 'Forgejo' ? `${repoPath(fullName)}/actions/jobs/${jobId}` : `${run}/jobs/${jobId}`
  await request(server, 'POST', `${jobId === null ? run : job}/rerun`)
}

export async function cancel(server: Server, fullName: string, runId: number): Promise<void> {
  await request(server, 'POST', `${repoPath(fullName)}/actions/runs/${runId}/cancel`)
}

/** The runners that can take this repository's jobs; none when the token may not see them. */
export async function listRunners(server: Server, fullName: string): Promise<Runner[]> {
  // Without `visible`, Forgejo leaves out the runners of the owner and of the whole server.
  const { data } = await request(server, 'GET', `${repoPath(fullName)}/actions/runners`, { params: { visible: true, limit: 50 } }).catch((error) => {
    if (error instanceof GiteaError && (error.status === 403 || error.status === 404)) return { data: [] }
    throw error
  })
  const rows = (Array.isArray(data) ? data : ((data as { runners?: unknown } | null)?.runners ?? [])) as { name: string; status: string; busy?: boolean }[]
  return rows.map(({ name, status, busy }) => ({ name, status: status === 'offline' ? 'offline' : busy || status === 'active' ? 'busy' : 'idle' }))
}
