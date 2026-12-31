// The Actions and run views.
import type { Job, JobList, Run, RunStatus } from '../protocol'
import {
  cancelRun,
  loadMoreRuns,
  openRun,
  prepareFix,
  refreshRun,
  reloadRuns,
  rerun,
  setWatch,
  toggleLog
} from '../runs'
import { instanceById, keyOfRun, openWorkspace, setState, state } from '../state'
import { RepoScreen } from './list'
import { badge, button, callout, checkboxField, el, emptyState, relativeTime, separator, skeleton, type Child } from './dom'

const STATUS: Record<RunStatus, { text: string; tone: 'neutral' | 'accent' | 'success' | 'warning' | 'danger' }> = {
  success: { text: 'Passed', tone: 'success' },
  failure: { text: 'Failed', tone: 'danger' },
  cancelled: { text: 'Cancelled', tone: 'neutral' },
  skipped: { text: 'Skipped', tone: 'neutral' },
  waiting: { text: 'Waiting', tone: 'warning' },
  running: { text: 'Running', tone: 'accent' },
  unknown: { text: 'Unknown', tone: 'neutral' }
}

function statusBadge(status: RunStatus): HTMLElement {
  const { text, tone } = STATUS[status]
  return badge(text, tone)
}

export const refOf = (run: Run): string => (run.pull ? `pull request #${run.pull}` : (run.branch ?? run.sha.slice(0, 8)))

function runRow(run: Run): HTMLElement {
  return el(
    'button',
    { type: 'button', className: 'list-item', onclick: () => void openRun(run) },
    el('span', { className: 'title' }, run.title || run.workflow),
    el(
      'span',
      { className: 'row wrap' },
      statusBadge(run.status),
      el(
        'span',
        { className: 'hint' },
        `${run.workflow} #${run.number} · ${refOf(run)}`,
        run.startedAt ? ' · ' : '',
        run.startedAt ? relativeTime(run.startedAt, true) : null
      )
    )
  )
}

function runnersNote(): HTMLElement | null {
  if (state.runners.length === 0) return null
  const offline = state.runners.filter((runner) => runner.status === 'offline')
  return el(
    'span',
    { className: offline.length === state.runners.length ? 'error' : 'hint' },
    offline.length === state.runners.length
      ? 'No runner is online, so new jobs will wait.'
      : `Runners: ${state.runners.map((runner) => `${runner.name} (${runner.status})`).join(', ')}`
  )
}

function mirrorsNote(): Child[] {
  return state.mirrors.map((mirror) =>
    mirror.error
      ? callout(
          'danger',
          `The mirror to ${mirror.target} is failing`,
          el('span', {}, mirror.error),
          mirror.syncedAt ? el('span', { className: 'hint' }, 'Last try ', relativeTime(mirror.syncedAt)) : null
        )
      : el(
          'span',
          { className: 'hint' },
          `Mirror to ${mirror.target}: `,
          mirror.syncedAt ? 'synced ' : 'not synced yet',
          mirror.syncedAt ? relativeTime(mirror.syncedAt) : null
        )
  )
}

function watchPanel(): HTMLElement | null {
  const ref = state.repo
  if (!ref) return null
  return el(
    'div',
    { className: 'stack tight' },
    checkboxField({
      label: 'Notify me about this repository',
      description: 'When CI or a mirror fails, and when it works again. Checked every minute while Orca is open.',
      checked: state.watches.some((watch) => watch.instanceId === ref.instanceId && watch.fullName === ref.fullName),
      onChange: (on) => void setWatch(ref, on)
    }),
    state.watchError ? el('span', { className: 'error' }, state.watchError) : null
  )
}

function filters(branch: string | null): HTMLElement {
  return el(
    'div',
    { className: 'row wrap' },
    branch
      ? el(
          'div',
          { className: 'row' },
          button(`${state.thisBranchOnly ? '✓ ' : ''}This branch`, {
            size: 'xs',
            variant: state.thisBranchOnly ? 'outline' : 'ghost',
            focusKey: 'runs-this-branch',
            title: branch,
            onclick: () => {
              setState('thisBranchOnly', true)
              void reloadRuns()
            }
          }),
          button(`${state.thisBranchOnly ? '' : '✓ '}All branches`, {
            size: 'xs',
            variant: state.thisBranchOnly ? 'ghost' : 'outline',
            focusKey: 'runs-all-branches',
            onclick: () => {
              setState('thisBranchOnly', false)
              void reloadRuns()
            }
          })
        )
      : null,
    checkboxField({
      label: 'Failed only',
      checked: state.failedOnly,
      focusKey: 'runs-failed-only',
      onChange: (checked) => {
        setState('failedOnly', checked)
        void reloadRuns()
      }
    })
  )
}

function runs(branch: string | null): HTMLElement {
  const { runs: list, pull, nextPage, loading, error } = state.runListing
  const onBranch = branch !== null && state.thisBranchOnly
  const parts: Child[] = []
  if (pull) {
    parts.push(
      el(
        'div',
        { className: 'row' },
        button(`Pull request #${pull.number}: ${pull.title}`, {
          size: 'xs',
          variant: 'ghost',
          onclick: () => void orca.shell?.openExternal(pull.url)
        })
      )
    )
  }
  if (error) {
    parts.push(
      callout(
        'danger',
        'Could not load the runs',
        el('span', {}, error),
        button('Try again', { size: 'xs', variant: 'outline', onclick: () => void reloadRuns() })
      )
    )
  }
  if (loading && list.length === 0) parts.push(skeleton(6, 'Loading runs'))
  if (!loading && !error && list.length === 0) {
    parts.push(emptyState(state.failedOnly ? 'No failed runs' : 'No runs', onBranch ? `Nothing on ${branch} or its open pull request.` : undefined))
  }
  if (list.length > 0) {
    parts.push(el('div', { className: 'list', role: 'list', ariaLabel: 'Runs' }, ...list.map((run) => runRow(run))))
  }
  if (nextPage) {
    parts.push(
      el(
        'div',
        { className: 'row' },
        button(loading ? 'Loading…' : 'Load more', { size: 'sm', variant: 'outline', focusKey: 'runs-load-more', disabled: loading, onclick: () => void loadMoreRuns() })
      )
    )
  }
  return el('div', { className: 'stack' }, ...parts)
}

export function ActionsView(): HTMLElement {
  const branch = state.lookup?.kind === 'found' ? state.lookup.branch : null
  return RepoScreen(
    filters(branch),
    runnersNote(),
    ...mirrorsNote(),
    runs(branch),
    separator(),
    watchPanel()
  )
}

function logPanel(jobId: number): HTMLElement | null {
  const logState = state.openedLog
  if (logState?.jobId !== jobId) return null
  if (logState.error) return callout('danger', null, logState.error)
  if (!logState.log) return skeleton(4, 'Loading the log')
  const { text, cut, step } = logState.log
  return el(
    'div',
    { className: 'stack tight' },
    text ? el('pre', { className: 'code-view' }, text) : el('span', { className: 'hint' }, 'The log is empty.'),
    el(
      'span',
      { className: 'hint' },
      `${cut ? 'The end of the log' : 'The log'} of ${step ? `the step ${step}` : 'the job'}. What looks like a secret is masked.`
    )
  )
}

const isActive = (status: Job['status']): boolean => status === 'running' || status === 'waiting'

function jobCard(job: Job, list: JobList, canChange: boolean): HTMLElement {
  const { logs, rerun: canRerun } = list.features
  const started = job.status !== 'waiting' && job.status !== 'skipped'
  const again = canRerun && canChange && job.status === 'failure' && !isActive(list.run.status)
  return el(
    'div',
    { className: 'card' },
    el('div', { className: 'row between wrap' }, el('strong', {}, job.name), statusBadge(job.status)),
    ...job.steps.map((step) =>
      el(
        'div',
        { className: 'row between' },
        el('span', { className: step.status === 'failure' ? 'error' : 'hint' }, step.name),
        step.status === 'failure' ? statusBadge(step.status) : null
      )
    ),
    (logs && started) || again
      ? el(
          'div',
          { className: 'row wrap' },
          logs && started
            ? button(state.openedLog?.jobId === job.id ? 'Hide log' : 'Show log', {
                size: 'xs',
                variant: 'outline',
                title: `The log of ${job.name}`,
                focusKey: `job-log:${job.id}`,
                onclick: () => void toggleLog(job.id)
              })
            : null,
          again
            ? button('Run this job again', {
                size: 'xs',
                variant: 'ghost',
                title: `Run ${job.name} again`,
                focusKey: `job-rerun:${job.id}`,
                disabled: state.runBusy,
                onclick: () => void rerun(job.id)
              })
            : null
        )
      : null,
    logPanel(job.id)
  )
}

function missing(list: JobList): HTMLElement | null {
  const { jobs, features, partial, server } = list
  const lacks = [features.logs ? null : 'logs', features.cancel ? null : 'cancel', features.rerun ? null : 'run again'].filter(
    (name): name is string => name !== null
  )
  if (lacks.length === 0) return null
  return el(
    'span',
    { className: 'hint' },
    partial ? (jobs.length === 0 ? 'No job of this run has started, or it is too old to list. ' : 'Jobs that have not started are not listed. ') : '',
    `The API of ${server} has no ${lacks.join(', ')}. ${server.startsWith('Forgejo') ? 'Forgejo 17 does.' : 'Gitea 28 does.'}`
  )
}

export function RunView(): HTMLElement {
  const target = state.openedRun
  if (!target) return el('div')
  const { run, jobs, error, fullName, instanceId } = target
  const notice = state.runNotice
  const instance = instanceById(instanceId)
  const canChange = instance?.allowChanges === true
  const active = isActive(run.status)
  const started = state.links[keyOfRun(target)]
  const change = jobs && (active ? jobs.features.cancel : jobs.features.rerun)
  return el(
    'div',
    { className: 'stack' },
    el(
      'div',
      { className: 'row between' },
      button('← Actions', { size: 'sm', variant: 'ghost', focusKey: 'back', onclick: () => setState('screen', 'list') }),
      button('Refresh', { size: 'sm', variant: 'ghost', focusKey: 'run-refresh', onclick: () => void refreshRun() })
    ),
    el(
      'div',
      { className: 'stack tight' },
      el('span', { className: 'hint' }, `${fullName} · ${run.workflow} #${run.number}`),
      el('h2', {}, run.title || run.workflow),
      el(
        'div',
        { className: 'row wrap' },
        statusBadge(run.status),
        el(
          'span',
          { className: 'hint' },
          `${refOf(run)} · ${run.sha.slice(0, 8)} · ${run.event}`,
          run.startedAt ? ' · ' : '',
          run.startedAt ? relativeTime(run.startedAt, true) : null
        )
      )
    ),
    el(
      'div',
      { className: 'row wrap' },
      started
        ? button('Open workspace', { variant: 'primary', focusKey: 'open-workspace', onclick: () => void openWorkspace(keyOfRun(target)) })
        : run.status === 'failure'
          ? button('Fix with an agent', { variant: 'primary', focusKey: 'fix-run', disabled: state.runBusy, onclick: () => void prepareFix() })
          : null,
      change && canChange
        ? active
          ? button('Cancel run', { variant: 'outline', className: 'danger', focusKey: 'cancel-run', disabled: state.runBusy, onclick: () => void cancelRun() })
          : button('Run again', { variant: 'outline', focusKey: 'rerun-run', disabled: state.runBusy, onclick: () => void rerun(null) })
        : null,
      button('Open in browser', { variant: 'outline', focusKey: 'open-browser', onclick: () => void orca.shell?.openExternal(run.url) })
    ),
    change && !canChange && instance?.login
      ? el('span', { className: 'hint' }, `To ${active ? 'cancel it' : 'run it again'} from here, allow changes for ${instance.label} under Servers.`)
      : null,
    notice ? callout(notice.tone, null, notice.text) : null,
    error ? callout('danger', 'Could not load the run', error) : null,
    !jobs && !error ? skeleton(4, 'Loading the jobs') : null,
    ...(jobs?.jobs.map((job) => jobCard(job, jobs, canChange)) ?? []),
    jobs ? missing(jobs) : null
  )
}
