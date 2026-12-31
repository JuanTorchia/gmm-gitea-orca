// The HTML panel entry: builds the DOM shell and redraws when state changes.
import { loadPersisted, refresh, setup, showServers, showTab, state, subscribe, type Tab } from './state'
import { ActionsView, RunView } from './ui/actions'
import { button, el, skeleton, type Child } from './ui/dom'
import { IssueView, NewIssueView } from './ui/issue'
import { MineView, RepoView } from './ui/list'
import { ServersView } from './ui/servers'
import { StartView } from './ui/start'
import { css } from './ui/style'

document.head.append(el('style', { textContent: css }))
const root = el('div', { className: 'app' })
document.body.replaceChildren(root)

const TABS: { value: Tab; label: string }[] = [
  { value: 'repo', label: 'Issues' },
  { value: 'mine', label: 'My issues' },
  { value: 'actions', label: 'Actions' }
]

function header(): HTMLElement {
  return el(
    'div',
    { className: 'header' },
    el('h1', {}, 'Gitea & Forgejo'),
    el(
      'div',
      { className: 'row' },
      button('Refresh', { size: 'sm', variant: 'ghost', onclick: refresh }),
      button('Servers', { size: 'sm', variant: 'ghost', onclick: () => showServers() })
    )
  )
}

function tabs(): HTMLElement {
  return el(
    'div',
    { className: 'tabs', role: 'tablist', ariaLabel: 'View' },
    ...TABS.map((entry) => {
      const tab = el(
        'button',
        {
          type: 'button',
          className: 'tab',
          onclick: () => showTab(entry.value)
        },
        entry.label
      )
      tab.setAttribute('role', 'tab')
      tab.setAttribute('aria-selected', String(state.tab === entry.value))
      return tab
    })
  )
}

function screen(): Child {
  switch (state.screen) {
    case 'issue':
      return IssueView()
    case 'new':
      return NewIssueView()
    case 'run':
      return RunView()
    case 'start':
      return StartView()
    case 'servers':
      return ServersView()
    case 'list':
      return null
  }
}

function draw(): void {
  if (state.screen !== 'list') {
    root.replaceChildren(el('div', { className: 'content' }, screen()))
    return
  }
  if (!state.instances && !state.lookupError) {
    root.replaceChildren(header(), skeleton(5, 'Loading'))
    return
  }
  const content =
    state.tab === 'repo' ? RepoView() : state.tab === 'mine' ? MineView() : state.tab === 'actions' ? ActionsView() : null
  root.replaceChildren(header(), tabs(), el('div', { className: 'content' }, content))
}

subscribe(draw)
await loadPersisted()
setup()
draw()
