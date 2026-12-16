// Made-up data for the panel's tests and check scenarios.
import type { MockRequests } from 'orca/testing'
import type { Instance, Issue, IssueDetail, RepoLookup } from './protocol'
import { CODEBERG } from './remote'

export const INSTANCE: Instance = { id: 'main', url: 'https://git.example.com', label: 'git.example.com', login: 'juan', sshHost: null }
export const CODEBERG_REPO: RepoLookup = { kind: 'found', repos: [{ instanceId: 'codeberg', fullName: 'forgejo/forgejo', remote: 'origin' }] }

const issue = (number: number, title: string, over: Partial<Issue> = {}): Issue => ({
  number,
  title,
  state: 'open',
  url: `https://git.example.com/acme/storefront/issues/${number}`,
  author: 'ana',
  labels: [],
  milestone: null,
  assignees: [],
  comments: 0,
  updatedAt: Date.parse('2026-12-16T10:00:00Z'),
  repo: 'acme/storefront',
  ...over
})

export const ISSUES: Issue[] = [
  issue(1, 'Checkout fails with a coupon', { labels: ['bug', 'priority/high'], milestone: 'v1.2', comments: 2, assignees: ['juan'] }),
  issue(2, 'Add keyboard navigation to the product gallery', { labels: ['feature'] })
]

const detail = (over: Partial<IssueDetail> = {}): IssueDetail => ({
  ...ISSUES[0],
  body: 'Paying returns **HTTP 500**.\n\n1. Add an item\n2. Apply `WELCOME10`\n3. Press *Pay*',
  ...over
})

/** A worker that answers every request well. */
export const requests = (): MockRequests => ({
  'instances.list': { ok: true, value: [INSTANCE, CODEBERG] },
  'instances.connect': { ok: true, value: INSTANCE },
  'instances.disconnect': { ok: true, value: null },
  'repo.lookup': { ok: true, value: { kind: 'found', repos: [{ instanceId: 'main', fullName: 'acme/storefront', remote: 'origin' }] } },
  'issues.list': { ok: true, value: { issues: ISSUES, total: 3, nextPage: 2 } },
  'issues.facets': { ok: true, value: { labels: ['bug', 'feature'], milestones: ['v1.2'] } },
  'issue.get': { ok: true, value: detail() },
  'issue.comment': { ok: true, value: null },
  'issue.setState': ({ state }) => ({ ok: true, value: detail({ state }) }),
  'projects.list': { ok: true, value: [{ id: 'p1', name: 'storefront', hostId: 'local', matches: true }] },
  'links.list': { ok: true, value: {} },
  'workspace.start': ({ name }) => ({ ok: true, value: { workspaceId: 'w9', name } }),
  'workspace.open': { ok: true, value: null }
})
