import { assert, test } from 'orca/testing'
import type { Run, RunStatus } from './protocol'
import { look, type Seen } from './watch'

const run = (id: number, status: RunStatus, over: Partial<Run> = {}): Run => ({
  id, number: id, title: 'Run', workflow: 'ci.yml', branch: 'main', pull: null, event: 'push', sha: 'abc', status, url: '', startedAt: null, stoppedAt: null, ...over
})
const told = (seen: Seen | null, runs: Run[] | null, errors: string[] | null = []) =>
  look('acme/app', seen, runs, errors && errors.map((target) => ({ target, syncedAt: null, error: 'push failed' })))

test('tells when CI starts failing and when it passes again, once each', () => {
  const first = told(null, [run(1, 'failure')])
  assert.deepEqual([first.notices, first.failing], [[], ['ci.yml on main']])
  const same = told(first.seen, [run(2, 'failure'), run(1, 'failure')])
  assert.deepEqual(same.notices, [])
  const fixed = told(same.seen, [run(3, 'success'), run(2, 'failure')])
  assert.deepEqual(fixed.notices, [{ title: 'CI passes again in acme/app', body: 'ci.yml on main' }])
  assert.deepEqual(told(fixed.seen, [run(4, 'success')]).notices, [])
  const pull = told(fixed.seen, [run(5, 'failure', { branch: null, pull: 7 }), run(3, 'success')])
  assert.deepEqual(pull.notices, [{ title: 'CI failed in acme/app', body: 'ci.yml on pull request #7' }])
})

test('waits for a run to finish, also when it is an old one running again', () => {
  const { seen } = told(null, [run(2, 'success'), run(1, 'failure')])
  assert.deepEqual(told(seen, [run(3, 'running'), run(2, 'success'), run(1, 'failure')]).notices, [])
  assert.deepEqual(told(seen, [run(3, 'cancelled'), run(2, 'success')]).notices, [])
  const again = told(seen, [run(2, 'running'), run(1, 'failure')])
  assert.deepEqual([again.notices, again.failing], [[], []])
  assert.equal(told(again.seen, [run(2, 'failure'), run(1, 'failure')]).notices[0].title, 'CI failed in acme/app')
})

test('tells when a mirror fails and when it works again', () => {
  const { seen } = told(null, [])
  const broken = told(seen, [], ['github.com/acme/app'])
  assert.deepEqual(broken.notices, [{ title: 'A mirror of acme/app is failing', body: 'github.com/acme/app' }])
  assert.deepEqual(told(broken.seen, [], ['github.com/acme/app']).notices, [])
  assert.deepEqual(told(broken.seen, [], null).notices, [])
  assert.equal(told(broken.seen, []).notices[0].title, 'The mirror of acme/app works again')
})

test('puts many changes in one notification, and forgets the oldest lines', () => {
  const { seen } = told(null, [])
  const many = Array.from({ length: 120 }, (_, at) => run(200 - at, 'failure', { branch: `b${at}` }))
  const { notices, seen: after } = told(seen, many)
  assert.deepEqual(notices.map((notice) => notice.body), ['ci.yml on b0\nci.yml on b1\nci.yml on b2\nand 117 more'])
  assert.equal(Object.keys(after.runs ?? {}).length, 100)
})

test('keeps what it knew of the part it could not see, and tells nothing the first time it sees it', () => {
  const first = told(null, null, ['github.com/acme/app'])
  assert.deepEqual([first.notices, first.failing], [[], ['mirror to github.com/acme/app']])
  const later = told(first.seen, [run(1, 'failure')], null)
  assert.deepEqual(later.notices, [])
  const both = told(later.seen, [run(2, 'success')], [])
  assert.deepEqual(both.notices.map(({ title }) => title), ['CI passes again in acme/app', 'The mirror of acme/app works again'])
})
