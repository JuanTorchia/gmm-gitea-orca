// `orca plugin check` draws the panel once per scenario.
import { set } from 'orca'
import { defineCheck, type MockRequests } from 'orca/testing'
import { CODEBERG_REPO, ISSUES, requests } from './fixtures'
import { issueNotice, links, opened, screen, startForm, type StartForm } from './state'

const focused = [
  { event: 'workspace.changed' as const, payload: { context: { workspaceId: 'w1', branch: 'main', displayName: 'storefront', terminals: [] } } }
]

const project = { id: 'p1', name: 'storefront', hostId: 'local', remote: 'origin' }
const issue = ISSUES[0]
const detail = {
  ...issue,
  body: 'Paying returns **HTTP 500**.\n\n1. Add an item\n2. Apply `WELCOME10`\n3. Press *Pay*'
}

/** Runs a check-only state transition after the first safe fixture listing. */
function preview(draw: () => void): MockRequests {
  let drawn = false
  return {
    ...requests(),
    'issues.list': (input) => {
      const answer = requests()['issues.list']
      if (!drawn) {
        drawn = true
        draw()
      }
      return typeof answer === 'function' ? answer(input) : answer
    }
  }
}

const start = (withAgent: boolean): MockRequests =>
  preview(() => {
    const form: StartForm = {
      key: 'main:acme/storefront#1',
      instanceId: 'main',
      fullName: issue.repo,
      subject: `#${issue.number} ${issue.title}`,
      back: 'issue',
      branch: null,
      here: null,
      useHere: false,
      projects: [project],
      projectId: project.id,
      name: '1-checkout-fails-with-a-coupon',
      prompt: 'Fix acme/storefront#1.\n\nPaying returns HTTP 500 after applying WELCOME10.',
      withAgent,
      busy: false,
      error: null
    }
    set(startForm, form)
    set(screen, 'start')
  })

const success = (): MockRequests =>
  preview(() => {
    set(opened, { instanceId: 'main', issue, detail, error: null })
    set(links, { 'main:acme/storefront#1': { workspaceId: 'w9', name: '1-checkout-fails-with-a-coupon' } })
    set(issueNotice, { tone: 'success', text: 'Workspace 1-checkout-fails-with-a-coupon started.', kind: 'workspace' })
    set(screen, 'issue')
  })

export default defineCheck({
  'first run': {},
  'repository issues': { requests: requests(), events: focused },
  'my issues': { requests: requests(), persisted: { plugin: { tab: 'mine' } }, events: focused },
  actions: { requests: requests(), persisted: { plugin: { tab: 'actions' } }, events: focused },
  'codeberg without an account': { requests: { ...requests(), 'repo.lookup': { ok: true, value: CODEBERG_REPO } }, events: focused },
  'unknown server': {
    requests: { ...requests(), 'repo.lookup': { ok: true, value: { kind: 'unmatched', host: 'git.new.example', url: 'https://git.new.example' } } },
    events: focused
  },
  'server error': { requests: { ...requests(), 'issues.list': { ok: false, error: 'git.example.com rejected the token.' } }, events: focused },
  'start mode workspace only': { requests: start(false), theme: 'light', events: focused },
  'start mode with agent': { requests: start(true), persisted: { plugin: { agent: 'codex' } }, theme: 'dark', events: focused },
  'workspace success': { requests: success(), theme: 'dark', events: focused }
})
