// The HTML panel entry: builds the DOM shell and redraws when state changes.
import { loadPersisted, refresh, setup, showServers, showTab, state, subscribe, type Tab } from './state'
import { ActionsView, RunView } from './ui/actions'
import { button, el, focusByKey, skeleton, type Child } from './ui/dom'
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
      button('Refresh', { size: 'sm', variant: 'ghost', focusKey: 'refresh', onclick: refresh }),
      button('Servers', { size: 'sm', variant: 'ghost', focusKey: 'servers', onclick: () => showServers() })
    )
  )
}

function tabs(): HTMLElement {
  const current = TABS.findIndex((entry) => entry.value === state.tab)
  return el(
    'div',
    { className: 'tabs', role: 'tablist', ariaLabel: 'View' },
    ...TABS.map((entry) => {
      const tab = el(
        'button',
        {
          type: 'button',
          className: 'tab',
          focusKey: `tab:${entry.value}`,
          onclick: () => showTab(entry.value),
          onkeydown: (event) => {
            let next = -1
            if (event.key === 'ArrowRight') next = (current + 1) % TABS.length
            else if (event.key === 'ArrowLeft') next = (current - 1 + TABS.length) % TABS.length
            else if (event.key === 'Home') next = 0
            else if (event.key === 'End') next = TABS.length - 1
            if (next < 0) return
            event.preventDefault()
            const target = TABS[next]
            showTab(target.value)
            queueMicrotask(() => focusByKey(`tab:${target.value}`))
          }
        },
        entry.label
      )
      tab.setAttribute('role', 'tab')
      tab.setAttribute('aria-selected', String(state.tab === entry.value))
      tab.tabIndex = state.tab === entry.value ? 0 : -1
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

let lastView = ''

function draw(): void {
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const focusKey = active?.dataset.focusKey ?? null
  let selection: [number, number] | null = null
  if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
    const input = active as HTMLInputElement | HTMLTextAreaElement
    try {
      if (input.selectionStart !== null && input.selectionEnd !== null) selection = [input.selectionStart, input.selectionEnd]
    } catch {
      selection = null
    }
  }
  const view = `${state.screen}:${state.tab}`
  const scrolls = new Map<string, number>()
  if (view === lastView) {
    for (const node of document.querySelectorAll<HTMLElement>('[data-scroll-key]')) scrolls.set(node.dataset.scrollKey ?? '', node.scrollTop)
  }
  const openDetails = new Set<string>()
  for (const node of document.querySelectorAll<HTMLDetailsElement>('details[data-details-key]')) {
    if (node.open) openDetails.add(node.dataset.detailsKey ?? '')
  }
  if (state.screen !== 'list') root.replaceChildren(el('div', { className: 'content', scrollKey: 'content' }, screen()))
  else if (!state.instances && !state.lookupError) root.replaceChildren(header(), skeleton(5, 'Loading'))
  else {
    const content =
      state.tab === 'repo' ? RepoView() : state.tab === 'mine' ? MineView() : state.tab === 'actions' ? ActionsView() : null
    root.replaceChildren(header(), tabs(), el('div', { className: 'content', scrollKey: 'content' }, content))
  }
  lastView = view
  for (const node of document.querySelectorAll<HTMLElement>('[data-scroll-key]')) {
    node.scrollTop = scrolls.get(node.dataset.scrollKey ?? '') ?? 0
  }
  for (const node of document.querySelectorAll<HTMLDetailsElement>('details[data-details-key]')) {
    node.open = openDetails.has(node.dataset.detailsKey ?? '')
  }
  if (focusKey && focusByKey(focusKey) && selection) {
    const next = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null
    if (next && (next.tagName === 'INPUT' || next.tagName === 'TEXTAREA')) {
      try {
        next.setSelectionRange(selection[0], selection[1])
      } catch {
        // A non-text input has no selection to restore.
      }
    }
  }
}

subscribe(draw)
await loadPersisted()
setup()
draw()
