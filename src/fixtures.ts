// Made-up data for the panel's tests and check scenarios.
import type { MockRequests } from 'orca/testing'
import type { Instance, Issue, IssueDetail, JobList, RepoLookup, Run } from './protocol'
import { CODEBERG } from './remote'

export const INSTANCE: Instance = { id: 'main', url: 'https://git.example.com', label: 'git.example.com', login: 'juan', sshHost: null }
export const CODEBERG_REPO: RepoLookup = { kind: 'found', repos: [{ instanceId: 'codeberg', fullName: 'forgejo/forgejo', remote: 'origin' }], own: 'origin', branch: 'main' }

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

const run = (number: number, title: string, over: Partial<Run> = {}): Run => ({
  id: number + 100,
  number,
  title,
  workflow: 'ci.yml',
  branch: 'fix/coupon',
  pull: null,
  event: 'push',
  sha: '4f1c2d9e8b7a',
  status: 'success',
  url: `https://git.example.com/acme/storefront/actions/runs/${number}`,
  startedAt: Date.parse('2026-12-16T09:00:00Z'),
  stoppedAt: Date.parse('2026-12-16T09:04:00Z'),
  ...over
})

export const RUNS: Run[] = [
  run(42, 'Round the coupon discount', { status: 'failure', branch: null, pull: 7, event: 'pull_request' }),
  run(41, 'Round the coupon discount', { workflow: 'lint.yml' })
]

export const JOBS: JobList = {
  run: RUNS[0],
  jobs: [
    { id: 1, name: 'build', status: 'success', steps: [] },
    {
      id: 2,
      name: 'test',
      status: 'failure',
      steps: [
        { number: 1, name: 'Install', status: 'success' },
        { number: 2, name: 'Unit tests', status: 'failure' }
      ]
    }
  ],
  partial: false,
  server: 'Forgejo 17.0.5',
  features: { runs: true, jobs: true, logs: true, cancel: true, rerun: true }
}

/** A worker that answers every request well. */
export const requests = (): MockRequests => ({
  'instances.list': { ok: true, value: [INSTANCE, CODEBERG] },
  'instances.connect': { ok: true, value: INSTANCE },
  'instances.disconnect': { ok: true, value: null },
  'repo.lookup': { ok: true, value: { kind: 'found', repos: [{ instanceId: 'main', fullName: 'acme/storefront', remote: 'origin' }], own: 'origin', branch: 'fix/coupon' } },
  'issues.list': { ok: true, value: { issues: ISSUES, total: 3, nextPage: 2 } },
  'issues.facets': { ok: true, value: { labels: ['bug', 'feature'], milestones: ['v1.2'] } },
  'issue.get': { ok: true, value: detail() },
  'issue.create': ({ title, body }) => ({ ok: true, value: detail({ number: 3, title, body, labels: [], assignees: [], comments: 0 }) }),
  'issue.comment': { ok: true, value: null },
  'issue.setState': ({ state }) => ({ ok: true, value: detail({ state }) }),
  'runs.list': { ok: true, value: { runs: RUNS, nextPage: null, pull: { number: 7, title: 'Fix coupons', url: 'https://git.example.com/acme/storefront/pulls/7' } } },
  'run.get': { ok: true, value: JOBS },
  'run.failure': {
    ok: true,
    value: {
      run: RUNS[0],
      branch: 'fix/coupon',
      jobs: [{ name: 'test', log: { text: 'FAIL src/coupon.test.ts\n  expected 90 but got 89.99', cut: true, step: 'Unit tests' } }]
    }
  },
  'agent.start': { ok: true, value: null },
  'job.log': ({ jobId }) => ({
    ok: true,
    value:
      jobId === 2
        ? { text: 'FAIL src/coupon.test.ts\n  expected 90 but got 89.99', cut: true, step: 'Unit tests' }
        : { text: 'Built in 4.2 s', cut: false, step: null }
  }),
  'run.rerun': { ok: true, value: null },
  'run.cancel': { ok: true, value: null },
  'instances.allowChanges': { ok: true, value: null },
  'runners.list': { ok: true, value: [{ name: 'builder', status: 'idle' }] },
  'watch.list': { ok: true, value: [] },
  'watch.set': { ok: true, value: null },
  'mirrors.list': { ok: true, value: [{ target: 'github.com/acme/storefront', syncedAt: Date.parse('2026-12-16T09:05:00Z'), error: null }] },
  'projects.list': { ok: true, value: [{ id: 'p1', name: 'storefront', hostId: 'local', remote: 'origin' }] },
  'links.list': { ok: true, value: {} },
  'workspace.start': ({ name }) => ({ ok: true, value: { workspaceId: 'w9', name } }),
  'workspace.open': { ok: true, value: null }
})
