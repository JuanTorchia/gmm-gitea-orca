// `orca plugin check` draws the panel once per scenario.
import { defineCheck } from 'orca/testing'
import { CODEBERG_REPO, requests } from './fixtures'

const focused = [
  { event: 'workspace.changed' as const, payload: { context: { workspaceId: 'w1', branch: 'main', displayName: 'storefront', terminals: [] } } }
]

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
  'server error': { requests: { ...requests(), 'issues.list': { ok: false, error: 'git.example.com rejected the token.' } }, events: focused }
})
