// The Issues and My issues views.
import { labelChipColors } from '../labels'
import { type Issue, issueKey, type Label, type RepoLookup, type Scope } from '../protocol'
import { isOtherForge } from '../remote'
import {
  chooseRepo,
  clearFilters,
  instanceById,
  listedInstanceId,
  loadMore,
  mineInstance,
  newIssue,
  openIssue,
  reload,
  setState,
  showServers,
  signedIn,
  state,
  toggleExcludedLabel,
  toggleLabel
} from '../state'
import { badge, button, callout, checkboxField, el, emptyState, inputField, labelChip, relativeTime, selectField, skeleton, type Child } from './dom'

const SCOPES: { value: Scope; label: string }[] = [
  { value: 'assigned', label: 'Assigned to me' },
  { value: 'created', label: 'Created by me' },
  { value: 'mentioned', label: 'Mentioning me' }
]
const ANY_MILESTONE = '\uE000'
/** A row has room for this many labels; the issue shows them all. */
const ROW_LABELS = 3

function searchRow(filters: boolean): HTMLElement {
  const input = inputField({
    label: 'Search issues',
    labelHidden: true,
    value: state.search,
    type: 'search',
    placeholder: 'Search, then Enter',
    focusKey: 'search',
    onChange: (value) => setState('search', value, false),
    onSubmit: () => void reload()
  })
  return el(
    'div',
    { className: 'search-row' },
    input,
    filters
       ? button(state.filtersOpen ? 'Hide filters' : 'Filter', {
          variant: state.filtersOpen ? 'outline' : 'ghost',
          size: 'sm',
          focusKey: 'filters-toggle',
          title: state.filtersOpen ? 'Hide filters' : 'Filter by label or milestone',
          onclick: () => setState('filtersOpen', !state.filtersOpen)
        })
      : null
  )
}

function stateButtons(): HTMLElement {
  return el(
    'div',
    { className: 'row' },
    ...(['open', 'closed'] as const).map((value) =>
       button(`${state.issueState === value ? '✓ ' : ''}${value === 'open' ? 'Open' : 'Closed'}`, {
        variant: state.issueState === value ? 'outline' : 'ghost',
        size: 'xs',
        focusKey: `state:${value}`,
        onclick: () => {
          setState('issueState', value)
          void reload()
        }
      })
    )
  )
}

function labelToggle(label: Label, selected: boolean, onclick: () => void): HTMLElement {
  const colors = labelChipColors(label.color)
  const node = el(
    'button',
    {
      type: 'button',
      className: `label-toggle${colors ? '' : ' uncoloured'}`,
      title: label.name,
      ariaLabel: `${selected ? 'Remove' : 'Add'} label ${label.name}`,
      focusKey: `label-toggle:${label.name}`,
      onclick
    },
    `${selected ? '✓ ' : ''}${label.name}`
  )
  node.setAttribute('aria-pressed', String(selected))
  if (colors) {
    node.style.setProperty('--c', colors.background)
    node.style.setProperty('--ct', colors.text)
  }
  return node
}

function filtersPanel(): HTMLElement {
  const allLabels = state.facets.labels
  const milestones = state.facets.milestones
  const include = state.labels
  const exclude = state.excludedLabels
  const chosenMilestone = state.milestone
  const milestoneOptions = [
    ...(chosenMilestone ? [{ value: ANY_MILESTONE, label: 'Any milestone' }] : []),
    ...milestones.slice(0, chosenMilestone ? 499 : 500).map((title) => ({ value: title, label: title }))
  ]
  return el(
    'div',
    { className: 'stack tight filter-panel' },
    allLabels.length > 0
      ? el(
          'div',
          { className: 'stack tight' },
          el('span', { className: 'hint' }, 'Label'),
          el(
            'div',
            { className: 'choices', scrollKey: 'label-choices' },
            ...allLabels
              .filter(({ name }) => !exclude.includes(name))
              .slice(0, 500)
              .map((label) => labelToggle(label, include.includes(label.name), () => toggleLabel(label.name)))
          )
        )
      : null,
    allLabels.length > 0
      ? el(
          'div',
          { className: 'stack tight' },
          el('span', { className: 'hint' }, 'Exclude label'),
          el(
            'div',
            { className: 'choices', scrollKey: 'exclude-choices' },
            ...allLabels
              .filter(({ name }) => !include.includes(name))
              .slice(0, 500)
              .map((label) => labelToggle(label, exclude.includes(label.name), () => toggleExcludedLabel(label.name)))
          )
        )
      : null,
     selectField({
      label: 'Milestone',
      placeholder: milestones.length === 0 ? 'No milestones' : 'Any milestone',
      value: chosenMilestone ?? undefined,
      disabled: milestones.length === 0,
      focusKey: 'milestone',
      options: milestoneOptions,
      onChange: (title) => {
        setState('milestone', title === ANY_MILESTONE ? null : title)
        void reload()
      }
    })
  )
}

function activeFilters(): HTMLElement | null {
  if (state.labels.length === 0 && state.excludedLabels.length === 0 && state.milestone === null) return null
  const colors = new Map(state.facets.labels.map(({ name, color }) => [name, color]))
  const chip = (name: string, text: string, title: string, onclick: () => void, focusKey: string): HTMLElement => {
    const fill = labelChipColors(colors.get(name) ?? null)
    const node = button(`× ${text}`, { size: 'xs', variant: 'outline', title, focusKey, onclick })
    if (fill) {
      node.style.setProperty('--c', fill.background)
      node.style.setProperty('--ct', fill.text)
      node.classList.add('label-chip-button')
    }
    return node
  }
  return el(
    'div',
    { className: 'row wrap' },
    ...state.labels.map((name) => chip(name, name, `Remove the label ${name}`, () => toggleLabel(name), `active-label:${name}`)),
    ...state.excludedLabels.map((name) => chip(name, `Exclude ${name}`, `Stop excluding the label ${name}`, () => toggleExcludedLabel(name), `active-exclude:${name}`)),
    state.milestone
      ? button(`× ${state.milestone}`, {
          size: 'xs',
          variant: 'outline',
          title: `Remove the milestone ${state.milestone}`,
          focusKey: 'active-milestone',
          onclick: () => {
            setState('milestone', null)
            void reload()
          }
        })
      : null
  )
}

function issueRow(issue: Issue, instanceId: string, showRepo: boolean): HTMLElement {
  const started = state.links[issueKey(instanceId, issue)]
  const facts = [
    `${showRepo ? issue.repo : ''}#${issue.number}`,
    issue.milestone,
    issue.comments > 0 ? `${issue.comments} ${issue.comments === 1 ? 'comment' : 'comments'}` : null
  ].filter((fact): fact is string => Boolean(fact))
  const hidden = issue.labels.length - ROW_LABELS
  return el(
    'button',
    {
      type: 'button',
      className: 'list-item',
      onclick: () => void openIssue(instanceId, issue)
    },
    el('span', { className: 'title' }, issue.title),
    el('span', { className: 'row wrap muted' }, facts.join(' · '), ' · ', relativeTime(issue.updatedAt, true)),
    issue.labels.length > 0 || started
      ? el(
          'span',
          { className: 'chips' },
          started ? badge('Workspace started', 'accent') : null,
          ...issue.labels.slice(0, ROW_LABELS).map((label) => labelChip(label)),
          hidden > 0 ? el('span', { className: 'hint' }, `+${hidden}`) : null
        )
      : null
  )
}

function issues(showRepo: boolean): HTMLElement | null {
  const { issues: list, total, nextPage, loading, error } = state.listing
  const instanceId = listedInstanceId()
  if (!instanceId) return null
  const filtered =
    state.search.trim() !== '' ||
    (!showRepo && (state.assignedToMe || state.labels.length > 0 || state.excludedLabels.length > 0 || state.milestone !== null))
  const parts: Child[] = []
  if (error) {
    parts.push(
      callout(
        'danger',
        'Could not load the issues',
        el('span', {}, error),
        el(
          'div',
          { className: 'row wrap' },
          button('Try again', { size: 'xs', variant: 'outline', onclick: () => void reload() }),
          button('Change the token', { size: 'xs', variant: 'ghost', onclick: () => showServers(instanceById(instanceId)?.url) })
        )
      )
    )
  }
  if (loading && list.length === 0) parts.push(skeleton(6, 'Loading issues'))
  if (!loading && !error && list.length === 0) {
    parts.push(
      emptyState(
        filtered ? 'No issues match' : `No ${state.issueState} issues`,
        nextPage ? 'None in the issues read so far. Load more to keep looking.' : filtered ? 'Try other words or fewer filters.' : undefined,
        filtered ? button('Clear filters', { size: 'sm', variant: 'outline', onclick: clearFilters }) : null
      )
    )
  }
  if (list.length > 0) {
    parts.push(
      el(
        'div',
        { className: 'list', role: 'list', ariaLabel: 'Issues' },
        ...list.map((issue) => issueRow(issue, instanceId, showRepo))
      )
    )
  }
  if (list.length > 0 || nextPage) {
    parts.push(
      el(
        'div',
        { className: 'pager' },
        el('span', { className: 'hint' }, total === null ? `${list.length} shown` : `${list.length} of ${total}`),
        nextPage
          ? button(loading ? 'Loading…' : 'Load more', { size: 'sm', variant: 'outline', focusKey: 'load-more', disabled: loading, onclick: () => void loadMore() })
          : null
      )
    )
  }
  return el('div', { className: 'stack' }, ...parts)
}

function noRepo(found: Exclude<RepoLookup, { kind: 'found' }>): HTMLElement {
  switch (found.kind) {
    case 'no-workspace':
      return emptyState('No workspace is focused', "Open a workspace to see its repository's issues, or look at My issues.")
    case 'no-remote':
      return emptyState('No Git remote', 'This workspace has no remote, so there is no repository to look up.')
    case 'remote-host':
      return emptyState('This workspace is on another machine', 'Its Git remotes can only be read on this computer. Its issues are still in My issues.')
    case 'unmatched':
      return isOtherForge(found.host)
        ? emptyState(`This repository is on ${found.host}`, 'This panel lists Gitea, Forgejo and Codeberg issues.')
        : emptyState(
            `${found.host} is not connected`,
            'If it runs Gitea or Forgejo, connect it to see this repository\'s issues.',
            button('Connect', { variant: 'primary', onclick: () => showServers(found.url) })
          )
  }
}

export function RepoScreen(...children: Child[]): HTMLElement {
  if (state.lookupError) return callout('danger', 'Could not read the workspace', state.lookupError)
  const found = state.lookup
  if (!found) return skeleton(5, 'Looking up the repository')
  if (found.kind !== 'found') return noRepo(found)
  const ref = state.repo
  const index = found.repos.findIndex((entry) => entry.instanceId === ref?.instanceId && entry.fullName === ref.fullName)
  const picker =
    found.repos.length > 1
      ? selectField({
          label: 'Repository',
          labelHidden: true,
          value: index >= 0 ? String(index) : undefined,
          focusKey: 'repo-select',
          options: found.repos.map((entry, at) => ({
            value: String(at),
            label: `${entry.fullName} · ${instanceById(entry.instanceId)?.label ?? ''} (${entry.remote})`
          })),
          onChange: (value) => chooseRepo(found.repos[Number(value)])
        })
      : el('span', { className: 'hint' }, `${ref?.fullName ?? ''} · ${ref ? (instanceById(ref.instanceId)?.label ?? '') : ''}`)
  return el('div', { className: 'stack' }, picker, ...children)
}

export function RepoView(): HTMLElement {
  const ref = state.repo
  const instance = ref ? instanceById(ref.instanceId) : undefined
  return RepoScreen(
    searchRow(true),
    el(
      'div',
      { className: 'row wrap' },
      stateButtons(),
      instance?.login
       ? checkboxField({
            label: 'Assigned to me',
            checked: state.assignedToMe,
            focusKey: 'assigned-to-me',
            onChange: (checked) => {
              setState('assignedToMe', checked)
              void reload()
            }
          })
        : null,
      instance?.allowChanges ? button('New issue', { size: 'xs', variant: 'ghost', focusKey: 'new-issue', onclick: newIssue }) : null
    ),
    state.filtersOpen ? filtersPanel() : null,
    activeFilters(),
    issues(false)
  )
}

export function MineView(): HTMLElement {
  const accounts = signedIn()
  const instance = mineInstance()
  if (!instance) {
    return emptyState(
      'No account connected',
      'Connect a Gitea, Forgejo or Codeberg account to see your issues across its repositories.',
      button('Connect a server', { variant: 'primary', onclick: () => showServers() })
    )
  }
  return el(
    'div',
    { className: 'stack' },
    accounts.length > 1
      ? selectField({
          label: 'Server',
          labelHidden: true,
          value: instance.id,
          focusKey: 'mine-server',
          options: accounts.map((account) => ({ value: account.id, label: `${account.label} · ${account.login}` })),
          onChange: (id) => {
            setState('mineInstanceId', id)
            void reload()
          }
        })
      : el('span', { className: 'hint' }, `${instance.label} · ${instance.login}`),
    selectField({
      label: 'Show',
      labelHidden: true,
      value: state.scope,
      focusKey: 'scope',
      options: SCOPES,
      onChange: (value) => {
        setState('scope', value as Scope)
        void reload()
      }
    }),
    searchRow(false),
    stateButtons(),
    issues(true)
  )
}
