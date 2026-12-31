// The worker against a real HTTP server and real Git repositories; only Orca's host is a stand-in.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mock } from 'node:test'
import { afterEach, assert, beforeEach, mockHost, mountWorker, test } from 'orca/testing'
import type { IssueQuery, Result } from './protocol'
import * as main from './worker'

const TOKEN = 'secret-token-value'
type Reply = { status?: number; body?: unknown; headers?: Record<string, string> }
type Seen = { method: string; url: URL; auth: string | undefined; headers: IncomingMessage['headers']; body: string }

let http: Server
let url: string
let seen: Seen[]
let routes: Record<string, (request: Seen) => Reply>
let folders: string[]

const readBody = async (request: IncomingMessage) => {
  let text = ''
  for await (const chunk of request) text += chunk
  return text
}

beforeEach(async () => {
  seen = []
  folders = []
  routes = {
    'GET /api/v1/user': ({ auth }) => (auth === `token ${TOKEN}` ? { body: { login: 'juan' } } : { status: 401, body: { message: 'bad token' } }),
    'GET /api/v1/version': () => ({ body: { version: '1.0.0' } }),
    'GET /api/v1/repos/search': () => ({ body: { ok: true, data: [{ ssh_url: 'ssh://git@ssh.example.com:2222/acme/app.git' }] } })
  }
  http = createServer(async (request, response) => {
    const at = new URL(request.url ?? '', url)
    const call = { method: request.method ?? '', url: at, auth: request.headers.authorization, headers: request.headers, body: await readBody(request) }
    seen.push(call)
    const { status = 200, body = { message: 'not found' }, headers } = routes[`${call.method} ${at.pathname}`]?.(call) ?? { status: 404 }
    response.writeHead(status, { 'Content-Type': 'application/json', ...headers }).end(typeof body === 'string' ? body : JSON.stringify(body))
  })
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve))
  url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`
})

afterEach(() => {
  http.close()
  http.closeAllConnections()
  for (const folder of folders) rmSync(folder, { recursive: true, force: true })
})

function gitFolder(...remotes: [string, string][]): string {
  const folder = mkdtempSync(join(tmpdir(), 'gmm-gitea-'))
  folders.push(folder)
  execFileSync('git', ['init', '-q', folder])
  for (const [name, address] of remotes) execFileSync('git', ['-C', folder, 'remote', 'add', name, address])
  return folder
}

const value = <T>(result: Result<T>): T => {
  assert.ok(result.ok, result.ok ? '' : result.error)
  return (result as { value: T }).value
}
const failure = (result: Result<unknown>): string => (result.ok ? assert.fail('expected a failure') : result.error)

const boot = (results: Record<string, unknown> = {}) =>
  mountWorker(main, { host: mockHost({ results: { 'secrets.protection': { status: 'os-keyring' }, ...results } }) })

async function until(met: () => boolean): Promise<void> {
  for (let turn = 0; turn < 200 && !met(); turn++) await new Promise((resolve) => setTimeout(resolve, 10))
  assert.ok(met())
}

async function connected(results: Record<string, unknown> = {}) {
  const worker = await boot(results)
  const instance = value(await worker.request('instances.connect', { url, token: TOKEN }))
  seen.length = 0
  return { worker, instance }
}

const rawIssue = (number: number, over: object = {}) => ({
  number,
  title: `Issue ${number}`,
  body: 'Body',
  state: 'open',
  html_url: `${url}/acme/app/issues/${number}`,
  user: { login: 'ana' },
  labels: [],
  milestone: null,
  assignees: null,
  comments: 0,
  updated_at: '2026-12-16T10:00:00Z',
  repository: { full_name: 'acme/app' },
  ...over
})

test('connects, and keeps the token only in secrets', async () => {
  const { worker, instance } = await connected()
  assert.equal(instance.login, 'juan')
  assert.equal(instance.sshHost, 'ssh.example.com:2222')
  const data = worker.host.data()
  assert.deepEqual(Object.values(data.secrets), [TOKEN])
  for (const part of [data.storage, worker.posts, worker.logs, instance]) assert.ok(!JSON.stringify(part).includes(TOKEN))
  assert.deepEqual(value(await worker.request('instances.list')).map((entry) => entry.label), [url.slice(7), 'codeberg.org'])
  assert.deepEqual(worker.refusals, [])
})

test('refuses a bad token and stores nothing', async () => {
  const worker = await boot()
  const error = failure(await worker.request('instances.connect', { url, token: 'wrong-token' }))
  assert.match(error, /rejected the token/)
  assert.ok(!error.includes('wrong-token'))
  assert.deepEqual(worker.host.data().secrets, {})
  assert.deepEqual(worker.host.data().storage, {})
})

test('does not store a token without a system keyring', async () => {
  const worker = await boot({ 'secrets.protection': { status: 'unavailable' } })
  assert.match(failure(await worker.request('instances.connect', { url, token: TOKEN })), /keyring/)
  assert.equal(seen.length, 0)
})

test('connecting again replaces the token, and disconnecting deletes it', async () => {
  const { worker, instance } = await connected()
  assert.equal(value(await worker.request('instances.connect', { url, token: TOKEN })).id, instance.id)
  assert.equal(value(await worker.request('instances.list')).length, 2)
  value(await worker.request('instances.disconnect', { id: instance.id }))
  assert.deepEqual(worker.host.data().secrets, {})
  assert.deepEqual(value(await worker.request('instances.list')).map((entry) => entry.id), ['codeberg'])
})

test('adding access headers to a connected server keeps its token', async () => {
  const { worker, instance } = await connected()
  const again = value(await worker.request('instances.connect', { url, token: '', headers: [{ name: 'X-Pass', value: 'pass-value' }] }))
  assert.deepEqual([again.id, again.login, again.headerNames], [instance.id, 'juan', ['X-Pass']])
  assert.equal(worker.host.data().secrets[`token.${instance.id}`], TOKEN)
})

test('another account starts without the permission to change things', async () => {
  const { worker, instance } = await connected()
  value(await worker.request('instances.allowChanges', { id: instance.id, allow: true }))
  routes['GET /api/v1/user'] = () => ({ body: { login: 'ana' } })
  assert.equal(value(await worker.request('instances.connect', { url, token: 'other-token' })).allowChanges, undefined)
})

test('shows and logs no secret that a server quotes back', async () => {
  const { worker, instance } = await connected()
  value(await worker.request('instances.connect', { url, token: '', headers: ACCESS }))
  const quoted = `dump token ${TOKEN} client-secret-value ${'x'.repeat(5_000)}`
  routes['GET /api/v1/repos/acme/app/push_mirrors'] = () => ({ status: 500, body: { message: quoted } })
  routes['GET /api/v1/repos/acme/app/actions/runs'] = () => ({ status: 500, body: { message: quoted } })
  const ref = { instanceId: instance.id, fullName: 'acme/app' }
  const message = failure(await worker.request('mirrors.list', ref))
  assert.match(message, /HTTP 500: dump token \*\*\* \*\*\*/)
  assert.ok(message.length < 500)
  assert.match(value(await worker.request('watch.set', { ...ref, on: true })) ?? '', /HTTP 500/)
  assert.ok(worker.logs.length > 0)
  for (const part of [worker.logs, worker.posts]) assert.ok(!/secret-token-value|client-secret-value/.test(JSON.stringify(part)))
})

test('stops reading an answer that is too large', async () => {
  const { worker, instance } = await connected()
  const chunk = Buffer.alloc(1024 * 1024, ' ')
  let sent = 0
  http.removeAllListeners('request')
  http.on('request', (_request, response) => {
    response.writeHead(200, { 'Content-Type': 'application/json' })
    const more = () => {
      while (sent < 200 && !response.destroyed) {
        sent++
        if (!response.write(chunk)) return void response.once('drain', more)
      }
      response.end()
    }
    more()
  })
  assert.match(failure(await worker.request('mirrors.list', { instanceId: instance.id, fullName: 'acme/app' })), /too large/)
  assert.ok(sent < 100, `${sent} MB sent`)
})

test('explains a redirect to an address that is not valid', async () => {
  const worker = await boot()
  routes['GET /api/v1/user'] = () => ({ status: 302, headers: { Location: 'http://[' } })
  assert.match(failure(await worker.request('instances.connect', { url, token: TOKEN })), /redirects to an address that is not valid/)
  assert.match(failure(await worker.request('instances.connect', { url, token: TOKEN, headers: [{ name: 'Expect', value: 'x' }] })), /cannot be changed/)
})

test('never follows a redirect with the token', async () => {
  routes['GET /api/v1/user'] = () => ({ status: 302, headers: { Location: 'https://elsewhere.example.com/login' } })
  const worker = await boot()
  assert.match(failure(await worker.request('instances.connect', { url, token: TOKEN })), /redirects to https:\/\/elsewhere\.example\.com/)
})

const ACCESS = [
  { name: 'CF-Access-Client-Id', value: 'client-id-value' },
  { name: 'CF-Access-Client-Secret', value: 'client-secret-value' }
]

/** The server as an access proxy guards it: a redirect to its sign-in page without the right headers. */
function guardWithAccess() {
  for (const [route, answer] of Object.entries(routes)) {
    routes[route] = (request) =>
      request.headers['cf-access-client-secret'] === ACCESS[1].value
        ? answer(request)
        : { status: 302, headers: { Location: 'https://team.cloudflareaccess.com/cdn-cgi/access/login' } }
  }
}

test('passes an access proxy with headers it keeps only in secrets', async () => {
  guardWithAccess()
  const worker = await boot()
  const connect = (headers?: typeof ACCESS) => worker.request('instances.connect', { url, token: TOKEN, ...(headers ? { headers } : {}) })
  assert.match(failure(await connect()), /behind Cloudflare Access.*service token/)
  const refused = failure(await connect([ACCESS[0], { ...ACCESS[1], value: 'wrong-value' }]))
  assert.match(refused, /did not accept the access headers/)
  assert.ok(!refused.includes('wrong-value'))
  assert.deepEqual(worker.host.data().secrets, {})

  const instance = value(await connect(ACCESS))
  assert.deepEqual(instance.headerNames, ACCESS.map(({ name }) => name))
  const data = worker.host.data()
  for (const part of [data.storage, worker.posts, worker.logs, instance]) assert.ok(!JSON.stringify(part).includes('client-secret-value'))

  routes['GET /api/v1/repos/issues/search'] = () => ({ body: [] })
  seen.length = 0
  value(await worker.request('issues.list', { instanceId: instance.id, state: 'open', search: '', page: 1, scope: 'assigned' }))
  assert.equal(seen[0].headers['cf-access-client-secret'], 'client-secret-value')
  assert.equal(seen[0].auth, `token ${TOKEN}`)

  // Connecting again without headers, as for a new token, keeps them; an empty list removes them.
  assert.deepEqual(value(await connect()).headerNames, instance.headerNames)
  assert.match(failure(await connect([])), /behind Cloudflare Access/)
  value(await worker.request('instances.disconnect', { id: instance.id }))
  assert.deepEqual(worker.host.data().secrets, {})
})

test('sends the access headers to no other server', async () => {
  const { worker } = await connected()
  value(await worker.request('instances.connect', { url, token: TOKEN, headers: ACCESS }))
  seen.length = 0
  value(await worker.request('instances.connect', { url: `${url}/`.replace('127.0.0.1', 'localhost'), token: TOKEN }))
  assert.ok(seen.length > 0)
  assert.ok(seen.every((request) => request.headers['cf-access-client-secret'] === undefined))
})

test('keeps working with a server saved before access headers existed', async () => {
  const old = { id: 'old', url, label: 'old', login: 'juan', sshHost: null }
  const worker = await mountWorker(main, {
    host: mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } }, storage: { instances: [old] }, secrets: { 'token.old': TOKEN } })
  })
  routes['GET /api/v1/repos/issues/search'] = () => ({ body: [rawIssue(1)] })
  const page = value(await worker.request('issues.list', { instanceId: 'old', state: 'open', search: '', page: 1, scope: 'assigned' }))
  assert.equal(page.issues.length, 1)
  assert.equal(seen[0].auth, `token ${TOKEN}`)
})

test('tells a refusal by a proxy from one by the server', async () => {
  routes['GET /api/v1/user'] = () => ({ status: 403, body: '<html>', headers: { 'Content-Type': 'text/html; charset=UTF-8' } })
  const worker = await boot()
  assert.match(failure(await worker.request('instances.connect', { url, token: TOKEN })), /A proxy in front of .* Add the headers/)
  routes['GET /api/v1/version'] = () => ({ status: 403, body: { message: 'Only signed in user is allowed to call APIs.' } })
  assert.match(failure(await worker.request('instances.connect', { url, token: '' })), /asks for a token/)
})

test('explains a missing permission, and an address that is not Gitea', async () => {
  const { worker, instance } = await connected()
  routes['GET /api/v1/repos/acme/app/issues/1'] = () => ({
    status: 403,
    body: { message: 'token does not have at least one of required scope(s), required=[read:issue], token scope=read:user' }
  })
  assert.match(failure(await worker.request('issue.get', { instanceId: instance.id, fullName: 'acme/app', number: 1 })), /missing a permission: read:issue/)
  routes['GET /api/v1/user'] = () => ({ body: '<html>', headers: { 'Content-Type': 'text/html' } })
  assert.match(failure(await worker.request('instances.connect', { url, token: TOKEN })), /did not answer like a Gitea/)
})

const query = (instanceId: string, over: object = {}): IssueQuery => ({
  instanceId,
  repo: 'acme/app',
  state: 'open',
  search: '',
  page: 1,
  mine: false,
  labels: [],
  excludedLabels: [],
  milestone: null,
  ...over
})

test('lists issues with every filter, and leaves the body out', async () => {
  const { worker, instance } = await connected()
  routes['GET /api/v1/repos/acme/app/issues'] = () => ({ body: [rawIssue(1, { labels: [{ name: 'bug' }], comments: 2 })], headers: { 'X-Total-Count': '1' } })
  const page = value(await worker.request('issues.list', query(instance.id, { mine: true, labels: ['bug'], milestone: 'v1', search: 'login' })))
  const params = seen[0].url.searchParams
  assert.deepEqual(
    ['type', 'state', 'assigned_by', 'labels', 'milestones', 'q'].map((name) => params.get(name)),
    ['issues', 'open', 'juan', 'bug', 'v1', 'login']
  )
  assert.equal(page.total, 1)
  assert.equal(page.nextPage, null)
  assert.equal(page.issues[0].comments, 2)
  assert.ok(!('body' in page.issues[0]))
})

test('reads on when the server ignores a label it does not know', async () => {
  const { worker, instance } = await connected()
  routes['GET /api/v1/repos/acme/app/issues'] = ({ url: at }) =>
    at.searchParams.get('page') === '1'
      ? { body: [rawIssue(3), rawIssue(2)], headers: { 'X-Total-Count': '3', Link: `<${url}/x?page=2>; rel="next"` } }
      : { body: [rawIssue(1, { labels: [{ name: 'customer' }] })], headers: { 'X-Total-Count': '3', Link: `<${url}/x?page=1>; rel="prev"` } }
  const page = value(await worker.request('issues.list', query(instance.id, { labels: ['customer'] })))
  assert.deepEqual(page.issues.map((issue) => issue.number), [1])
  assert.equal(page.nextPage, null)
})

test('leaves out issues with an excluded label, reading on across pages', async () => {
  const { worker, instance } = await connected()
  routes['GET /api/v1/repos/acme/app/issues'] = ({ url: at }) =>
    at.searchParams.get('page') === '1'
      ? { body: [rawIssue(3, { labels: [{ name: 'bug' }] }), rawIssue(2)], headers: { 'X-Total-Count': '3', Link: `<${url}/x?page=2>; rel="next"` } }
      : { body: [rawIssue(1, { labels: [{ name: 'feature' }] })], headers: { 'X-Total-Count': '3', Link: `<${url}/x?page=1>; rel="prev"` } }
  const page = value(await worker.request('issues.list', query(instance.id, { excludedLabels: ['bug'] })))
  assert.deepEqual(page.issues.map((issue) => issue.number), [2, 1])
  assert.equal(page.total, null)
  assert.equal(page.nextPage, null)
  assert.equal(seen[0].url.searchParams.get('labels'), null)
})

test('continues at the first unread page when every issue read so far is excluded', async () => {
  const { worker, instance } = await connected()
  routes['GET /api/v1/repos/acme/app/issues'] = () => ({
    body: [rawIssue(1, { labels: [{ name: 'bug' }] })],
    headers: { 'X-Total-Count': '400', Link: `<${url}/x>; rel="next"` }
  })
  const page = value(await worker.request('issues.list', query(instance.id, { excludedLabels: ['bug'] })))
  assert.equal(seen.length, 10)
  assert.deepEqual([page.issues, page.total, page.nextPage], [[], null, 11])
})

test('reads the choices the components panel persisted', async () => {
  const root = mkdtempSync(join(tmpdir(), 'gmm-legacy-'))
  folders.push(root)
  mkdirSync(join(root, 'plugins-data', 'local.gmm-gitea'), { recursive: true })
  writeFileSync(
    join(root, 'plugins-data', 'local.gmm-gitea', 'panel-state.json'),
    JSON.stringify({
      'plugin/tab': { version: 1, value: 'mine' },
      'plugin/runsThisBranch': { version: 1, value: false },
      'plugin/unknown': { version: 1, value: 'ignored' }
    })
  )
  const previous = process.env.ORCA_USER_DATA_PATH
  process.env.ORCA_USER_DATA_PATH = root
  try {
    const worker = await boot()
    assert.deepEqual(value(await worker.request('state.legacy')), { tab: 'mine', runsThisBranch: false })
  } finally {
    if (previous === undefined) delete process.env.ORCA_USER_DATA_PATH
    else process.env.ORCA_USER_DATA_PATH = previous
  }
})

test('lists my issues across repositories, page by page', async () => {
  const { worker, instance } = await connected()
  routes['GET /api/v1/repos/issues/search'] = () => ({ body: [rawIssue(1)], headers: { 'X-Total-Count': '40', Link: `<${url}/x>; rel="next"` } })
  const page = value(await worker.request('issues.list', { instanceId: instance.id, state: 'closed', search: '', page: 1, scope: 'assigned' }))
  assert.equal(seen[0].url.searchParams.get('assigned'), 'true')
  assert.equal(seen[0].url.searchParams.get('state'), 'closed')
  assert.deepEqual([page.total, page.nextPage, page.issues[0].repo], [40, 2, 'acme/app'])
})

test('offers organization labels when it can read them', async () => {
  const { worker, instance } = await connected()
  routes['GET /api/v1/repos/acme/app/labels'] = () => ({ body: [{ name: 'bug', color: 'D73A4A' }] })
  routes['GET /api/v1/repos/acme/app/milestones'] = () => ({ body: [{ title: 'v1' }] })
  const ref = { instanceId: instance.id, fullName: 'acme/app' }
  assert.deepEqual(value(await worker.request('issues.facets', ref)), { labels: [{ name: 'bug', color: '#d73a4a' }], milestones: ['v1'] })
  routes['GET /api/v1/orgs/acme/labels'] = () => ({
    body: [
      { name: 'customer', color: '#0e8a16' },
      { name: 'bug', color: '#ffffff' },
      { name: 'broken', color: 'not-a-colour' }
    ]
  })
  assert.deepEqual(value(await worker.request('issues.facets', ref)).labels, [
    { name: 'broken', color: null },
    { name: 'bug', color: '#d73a4a' },
    { name: 'customer', color: '#0e8a16' }
  ])
})

test('creates an issue once the person allows changes', async () => {
  const { worker, instance } = await connected()
  routes['POST /api/v1/repos/acme/app/issues'] = ({ body }) => ({ status: 201, body: rawIssue(5, JSON.parse(body)) })
  const draft = { instanceId: instance.id, fullName: 'acme/app', title: 'It breaks', body: '**Always**' }
  assert.match(failure(await worker.request('issue.create', draft)), /Changes are off/)
  assert.equal(seen.length, 0)
  value(await worker.request('instances.allowChanges', { id: instance.id, allow: true }))
  const issue = value(await worker.request('issue.create', draft))
  assert.deepEqual([issue.number, issue.title, issue.body, issue.repo], [5, 'It breaks', '**Always**', 'acme/app'])
})

test('comments on an issue and closes it', async () => {
  const { worker, instance } = await connected()
  routes['POST /api/v1/repos/acme/app/issues/1/comments'] = () => ({ status: 201, body: { id: 1 } })
  routes['PATCH /api/v1/repos/acme/app/issues/1'] = ({ body }) => ({ status: 201, body: rawIssue(1, JSON.parse(body)) })
  const ref = { instanceId: instance.id, fullName: 'acme/app', number: 1 }
  value(await worker.request('issue.comment', { ...ref, body: 'Done' }))
  assert.deepEqual(JSON.parse(seen[0].body), { body: 'Done' })
  assert.equal(value(await worker.request('issue.setState', { ...ref, state: 'closed' })).state, 'closed')
})

test('finds the repository of the focused workspace', async () => {
  const row = (id: string, path: string, hostId: string | null = 'local') => ({ id, kind: 'worktree', name: id, path, branch: 'main', hostId })
  const { worker, instance } = await connected({
    'workspace.list': () => ({
      workspaces: [
        row('ok', gitFolder(['upstream', 'https://codeberg.org/up/app.git'], ['origin', `${url}/acme/app.git`])),
        row('other', gitFolder(['origin', 'git@git.unknown.example:acme/app.git'])),
        row('bare', gitFolder()),
        row('ssh', '/srv/app', 'ssh:box')
      ],
      truncated: false
    })
  })
  const lookup = async (workspaceId: string | null) => value(await worker.request('repo.lookup', { workspaceId }))
  assert.deepEqual(await lookup('ok'), {
    kind: 'found',
    repos: [
      { instanceId: instance.id, fullName: 'acme/app', remote: 'origin' },
      { instanceId: 'codeberg', fullName: 'up/app', remote: 'upstream' }
    ],
    own: 'origin',
    branch: 'main'
  })
  assert.deepEqual(await lookup('other'), { kind: 'unmatched', host: 'git.unknown.example', url: 'https://git.unknown.example' })
  assert.deepEqual(await lookup('bare'), { kind: 'no-remote' })
  assert.deepEqual(await lookup('ssh'), { kind: 'remote-host' })
  assert.deepEqual(await lookup(null), { kind: 'no-workspace' })
})

const forgejoRun = (id: number, over: object = {}) => ({
  id,
  index_in_repo: id,
  title: `Run ${id}`,
  workflow_id: 'ci.yml',
  prettyref: 'fix',
  commit_sha: 'abc',
  event: 'push',
  status: 'success',
  html_url: `${url}/acme/app/actions/runs/${id}`,
  created: '2026-12-16T10:00:00Z',
  started: '1970-01-01T00:00:00Z',
  stopped: '1970-01-01T00:00:00Z',
  ...over
})
const version = (text: string) => (routes['GET /api/v1/version'] = () => ({ body: { version: text } }))
const runQuery = (instanceId: string, over: object = {}) => ({ instanceId, fullName: 'acme/app', branch: null, failed: false, page: 1, ...over })

test("lists a branch's runs together with those of its pull request", async () => {
  const { worker, instance } = await connected()
  version('15.0.3+gitea-1.22.0')
  routes['GET /api/v1/repos/acme/app/pulls'] = () => ({
    body: [
      { number: 8, title: 'From a fork', html_url: `${url}/p/8`, head: { ref: 'fix', sha: 'x', repo: { full_name: 'other/app' } } },
      { number: 7, title: 'Fix', html_url: `${url}/p/7`, head: { ref: 'fix', sha: 'abc', repo: { full_name: 'Acme/App' } } }
    ]
  })
  routes['GET /api/v1/repos/acme/app/actions/runs'] = ({ url: at }) => {
    const rows = at.searchParams.get('ref') === 'refs/pull/7/head' ? [forgejoRun(5, { prettyref: '#7', status: 'failure' })] : [forgejoRun(6), forgejoRun(4, { status: 'blocked' })]
    return { body: { workflow_runs: rows, total_count: at.searchParams.get('ref') === 'refs/heads/fix' ? 21 : 1 } }
  }
  const page = value(await worker.request('runs.list', runQuery(instance.id, { branch: 'fix' })))
  assert.deepEqual(page.runs.map((run) => [run.id, run.status, run.branch, run.pull]), [[6, 'success', 'fix', null], [5, 'failure', null, 7], [4, 'waiting', 'fix', null]])
  assert.deepEqual(page.pull, { number: 7, title: 'Fix', url: `${url}/p/7` })
  assert.equal(page.nextPage, 2)
  assert.equal(page.runs[0].stoppedAt, null)
  assert.equal(page.runs[0].startedAt, Date.parse('2026-12-16T10:00:00Z'))
})

test('reads the runs and jobs of a Gitea server', async () => {
  const { worker, instance } = await connected()
  version('1.27.2')
  const raw = { run_number: 9, display_title: 'Fix', event: 'pull_request', head_branch: '', head_sha: 'abc', html_url: url, started_at: '', completed_at: '' }
  routes['GET /api/v1/repos/acme/app/actions/runs'] = ({ url: at }) => {
    assert.equal(at.searchParams.get('status'), 'failure')
    return { body: { workflow_runs: [{ ...raw, id: 3, path: 'ci.yml@refs/pull/7/head', status: 'completed', conclusion: 'failure' }], total_count: 1 } }
  }
  const [run] = value(await worker.request('runs.list', runQuery(instance.id, { failed: true }))).runs
  assert.deepEqual([run.number, run.workflow, run.branch, run.pull, run.status], [9, 'ci.yml', null, 7, 'failure'])
  routes['GET /api/v1/repos/acme/app/actions/runs/3'] = () => ({ body: { ...raw, id: 3, status: 'in_progress', conclusion: null } })
  routes['GET /api/v1/repos/acme/app/actions/runs/3/jobs'] = () => ({
    body: { jobs: [{ id: 1, name: 'test', status: 'completed', conclusion: 'failure', steps: [{ number: 0, name: 'Unit', status: 'completed', conclusion: 'failure' }] }], total_count: 1 }
  })
  const list = value(await worker.request('run.get', { instanceId: instance.id, fullName: 'acme/app', id: 3 }))
  assert.deepEqual(list.jobs, [{ id: 1, name: 'test', status: 'failure', steps: [{ number: 0, name: 'Unit', status: 'failure' }] }])
  assert.deepEqual([list.partial, list.run.status], [false, 'running'])
})

test('finds the jobs of a run among the tasks when the server has no jobs', async () => {
  const { worker, instance } = await connected()
  version('15.0.3+gitea-1.22.0')
  routes['GET /api/v1/repos/acme/app/actions/runs/52'] = () => ({ body: forgejoRun(52, { index_in_repo: 2 }) })
  routes['GET /api/v1/repos/acme/app/actions/tasks'] = () => ({
    body: {
      workflow_runs: [
        { id: 9, name: 'test', run_number: 2, status: 'success' },
        { id: 8, name: 'build', run_number: 3, status: 'success' },
        { id: 7, name: 'test', run_number: 2, status: 'failure' },
        { id: 6, name: 'build', run_number: 2, status: 'success' }
      ]
    }
  })
  const list = value(await worker.request('run.get', { instanceId: instance.id, fullName: 'acme/app', id: 52 }))
  assert.deepEqual(list.jobs.map((job) => [job.name, job.status]), [['build', 'success'], ['test', 'success']])
  assert.deepEqual([list.partial, list.server], [true, 'Forgejo 15.0.3'])
})

test("reads the failed step's log, or the end of the job's", async () => {
  const { worker, instance } = await connected()
  const ask = () => worker.request('job.log', { instanceId: instance.id, fullName: 'acme/app', jobId: 4 })
  version('17.0.5+gitea-1.22.0')
  routes['GET /api/v1/repos/acme/app/actions/jobs/4'] = () => ({
    body: { id: 4, name: 'test', status: 'failure', steps: [{ number: 1, name: 'Install', status: 'success' }, { number: 2, name: 'Unit', status: 'failure' }] }
  })
  routes['GET /api/v1/repos/acme/app/actions/jobs/4/logs'] = ({ url: at }) =>
    at.searchParams.get('step') === '2' ? { body: `2026-12-29T03:49:27.77Z expected 3 ${TOKEN}\n` } : { status: 416 }
  assert.deepEqual(value(await ask()), { text: 'expected 3 ***', cut: false, step: 'Unit' })
  delete routes['GET /api/v1/repos/acme/app/actions/jobs/4/logs']
  assert.match(failure(await ask()), /no log for this job/)
})

test('reads only the end of a long log, with or without ranges', async () => {
  const { worker, instance } = await connected()
  version('1.27.2')
  const long = Array.from({ length: 60_000 }, (_, at) => `line ${at}`).join('\n')
  const ask = async () => value(await worker.request('job.log', { instanceId: instance.id, fullName: 'acme/app', jobId: 4 }))
  routes['GET /api/v1/repos/acme/app/actions/jobs/4/logs'] = () => ({ body: long })
  const whole = await ask()
  routes['GET /api/v1/repos/acme/app/actions/jobs/4/logs'] = ({ headers }) => {
    const bytes = Number(/^bytes=-(\d+)$/.exec(headers.range ?? '')?.[1])
    return { status: 206, body: long.slice(-bytes), headers: { 'Content-Range': `bytes ${long.length - bytes}-${long.length - 1}/${long.length}` } }
  }
  assert.deepEqual(await ask(), whole)
  assert.ok(whole.cut && whole.text.length <= 16_000 && whole.text.endsWith('line 59999'))
  assert.equal(whole.step, null)
})

test('collects what failed in a run', async () => {
  const { worker, instance } = await connected()
  const ask = async () => value(await worker.request('run.failure', { instanceId: instance.id, fullName: 'acme/app', id: 3 }))
  version('16.0.7+gitea-1.22.0')
  routes['GET /api/v1/repos/acme/app/actions/runs/3'] = () => ({ body: forgejoRun(3, { status: 'failure', prettyref: '#7' }) })
  routes['GET /api/v1/repos/acme/app/actions/runs/3/jobs'] = () => ({ body: [{ id: 4, name: 'test', status: 'failure' }, { id: 5, name: 'lint', status: 'failure' }, { id: 6, name: 'build', status: 'success' }] })
  routes['GET /api/v1/repos/acme/app/actions/jobs/4/logs'] = () => ({ body: 'expected 3' })
  const pull = (repo: string) => (routes['GET /api/v1/repos/acme/app/pulls/7'] = () => ({ body: { number: 7, head: { ref: 'fix', repo: { full_name: repo } } } }))
  pull('acme/app')
  const report = await ask()
  assert.equal(report.branch, 'fix')
  assert.deepEqual(report.jobs, [{ name: 'test', log: { text: 'expected 3', cut: false, step: null } }, { name: 'lint', log: null }])
  pull('stranger/app')
  assert.equal((await ask()).branch, null)
})

test('tells how the mirrors of a repository are doing', async () => {
  const { worker, instance } = await connected()
  const ask = async () => value(await worker.request('mirrors.list', { instanceId: instance.id, fullName: 'acme/app' }))
  const failed = "fatal: Authentication failed for 'https://bot:hunter22@github.com/acme/app.git/'"
  routes['GET /api/v1/repos/acme/app/push_mirrors'] = () => ({
    body: [
      { remote_address: 'https://bot:hunter22@github.com/acme/app.git', last_update: '2026-12-16T10:00:00Z', last_error: `push failed\n${failed}\n - ${failed}\n` },
      { remote_address: 'git@github.com:acme/copy.git', last_update: '1970-01-01T00:00:00Z', last_error: '' }
    ]
  })
  const mirrors = await ask()
  assert.ok(!JSON.stringify(mirrors).includes('hunter22'))
  assert.deepEqual(mirrors, [
    { target: 'github.com/acme/app', syncedAt: Date.parse('2026-12-16T10:00:00Z'), error: "push failed\nfatal: Authentication failed for 'https://***@github.com/acme/app.git/'" },
    { target: 'github.com/acme/copy', syncedAt: null, error: null }
  ])
  routes['GET /api/v1/repos/acme/app/push_mirrors'] = () => ({ status: 403, body: { message: 'user should be an owner or a collaborator with admin write of a repository' } })
  assert.equal(await ask(), null)
})

test('watches a repository, also after Orca starts again, until its server is removed', async () => {
  const { worker, instance } = await connected()
  version('15.0.3+gitea-1.22.0')
  let status = 'success'
  let id = 1
  routes['GET /api/v1/repos/acme/app/actions/runs'] = () => ({ body: { workflow_runs: [forgejoRun(id, { status, prettyref: 'main' })], total_count: 1 } })
  const ref = { instanceId: instance.id, fullName: 'acme/app' }
  const bar = (host: typeof worker.host) => host.callsOf('statusBar.update').at(-1) as { visible: boolean; text: string }
  value(await worker.request('watch.set', { ...ref, on: true }))
  assert.deepEqual(value(await worker.request('watch.list')), [ref])
  assert.equal(bar(worker.host).visible, true)
  assert.deepEqual(worker.host.callsOf('notifications.show'), [])

  status = 'failure'
  id = 2
  const { storage, secrets } = worker.host.data()
  await worker.deactivate()
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } }, storage: storage as never, secrets: secrets as never })
  const restarted = await mountWorker(main, { host })
  await until(() => host.callsOf('statusBar.update').length > 0)
  assert.deepEqual(host.callsOf('notifications.show'), [{ title: 'CI failed in acme/app', body: 'ci.yml on main' }])
  assert.equal(bar(host).text, 'CI: 1 failing')
  assert.ok(!JSON.stringify(host.data().storage).includes(TOKEN))

  value(await restarted.request('instances.disconnect', { id: instance.id }))
  assert.deepEqual(value(await restarted.request('watch.list')), [])
  assert.equal(bar(host).visible, false)
})

test('watches what it can when the server has mirrors or Actions off', async () => {
  const { worker, instance } = await connected()
  version('17.0.5+gitea-1.22.0')
  const ref = { instanceId: instance.id, fullName: 'acme/app' }
  const text = () => (worker.host.callsOf('statusBar.update').at(-1) as { text: string }).text
  routes['GET /api/v1/repos/acme/app/actions/runs'] = () => ({ body: { workflow_runs: [forgejoRun(1, { status: 'failure' })], total_count: 1 } })
  routes['GET /api/v1/repos/acme/app/push_mirrors'] = () => ({ status: 400, body: { message: 'Mirror feature is disabled' } })
  assert.equal(value(await worker.request('watch.set', { ...ref, on: true })), null)
  assert.equal(text(), 'CI: 1 failing')
  assert.equal(value(await worker.request('mirrors.list', ref)), null)

  delete routes['GET /api/v1/repos/acme/app/actions/runs']
  routes['GET /api/v1/repos/acme/app/push_mirrors'] = () => ({ body: [{ remote_address: 'https://github.com/acme/app.git', last_error: 'push failed' }] })
  assert.match(value(await worker.request('watch.set', { ...ref, on: true })) ?? '', /no Actions/)
  assert.equal(text(), 'CI: 1 failing')
})

test('disconnects at once while a watched server does not answer', async () => {
  const { worker, instance } = await connected()
  version('17.0.5+gitea-1.22.0')
  let asked = false
  http.removeAllListeners('request')
  http.on('request', () => (asked = true))
  void worker.request('watch.set', { instanceId: instance.id, fullName: 'acme/app', on: true })
  await until(() => asked)
  const slow = new Promise((resolve) => setTimeout(resolve, 2_000, 'slow').unref())
  assert.notEqual(await Promise.race([worker.request('instances.disconnect', { id: instance.id }), slow]), 'slow')
  assert.deepEqual(value(await worker.request('watch.list')), [])
})

test('changes a run only after the person allows it, and keeps that when connecting again', async () => {
  const { worker, instance } = await connected()
  const ref = { instanceId: instance.id, fullName: 'acme/app', id: 3 }
  version('17.0.5+gitea-1.22.0')
  assert.match(failure(await worker.request('run.rerun', { ...ref, jobId: null })), /Changes are off/)
  assert.match(failure(await worker.request('run.cancel', ref)), /Changes are off/)
  assert.ok(seen.every((request) => request.method === 'GET'))

  value(await worker.request('instances.allowChanges', { id: instance.id, allow: true }))
  assert.equal(value(await worker.request('instances.connect', { url, token: TOKEN })).allowChanges, true)
  for (const path of ['runs/3/rerun', 'jobs/4/rerun', 'runs/3/cancel']) routes[`POST /api/v1/repos/acme/app/actions/${path}`] = () => ({ status: 204, body: '' })
  value(await worker.request('run.rerun', { ...ref, jobId: null }))
  value(await worker.request('run.rerun', { ...ref, jobId: 4 }))
  value(await worker.request('run.cancel', ref))
  routes['POST /api/v1/repos/acme/app/actions/runs/3/cancel'] = () => ({
    status: 403,
    body: { message: 'token does not have at least one of required scope(s): [write:repository]' }
  })
  assert.match(failure(await worker.request('run.cancel', ref)), /missing a permission: write:repository/)
})

test('notices that a server was upgraded without connecting again', async () => {
  const { worker, instance } = await connected()
  version('15.0.3+gitea-1.22.0')
  routes['GET /api/v1/repos/acme/app/actions/runs/3'] = () => ({ body: forgejoRun(3) })
  routes['GET /api/v1/repos/acme/app/actions/runs/3/jobs'] = () => ({ body: [] })
  routes['GET /api/v1/repos/acme/app/actions/tasks'] = () => ({ body: { workflow_runs: [] } })
  const features = async () => value(await worker.request('run.get', { instanceId: instance.id, fullName: 'acme/app', id: 3 })).features
  const before = { runs: true, jobs: false, logs: false, cancel: false, rerun: false }
  const after = { runs: true, jobs: true, logs: true, cancel: true, rerun: true }
  assert.deepEqual(await features(), before)
  version('17.0.5+gitea-1.22.0')
  assert.deepEqual(await features(), before)
  mock.timers.enable({ apis: ['Date'], now: Date.now() + 10 * 60_000 })
  try {
    assert.deepEqual(await features(), after)
  } finally {
    mock.timers.reset()
  }
  version('15.0.3+gitea-1.22.0')
  value(await worker.request('instances.connect', { url, token: '' }))
  assert.deepEqual(await features(), before)
})

test('says what a server without Actions runs needs', async () => {
  const { worker, instance } = await connected()
  version('1.23.8')
  assert.match(failure(await worker.request('runs.list', runQuery(instance.id))), /Gitea 1\.23\.8 does not list Actions runs/)
})

test('explains Actions turned off, and hides runners the token may not see', async () => {
  const { worker, instance } = await connected()
  version('17.0.5+gitea-1.22.0')
  assert.match(failure(await worker.request('runs.list', runQuery(instance.id))), /has no Actions/)
  const ref = { instanceId: instance.id, fullName: 'acme/app' }
  assert.deepEqual(value(await worker.request('runners.list', ref)), [])
  routes['GET /api/v1/repos/acme/app/actions/runners'] = () => ({ body: [{ name: 'a', status: 'active' }, { name: 'b', status: 'offline' }] })
  assert.deepEqual(value(await worker.request('runners.list', ref)), [{ name: 'a', status: 'busy' }, { name: 'b', status: 'offline' }])
})

test('puts the projects that have the repository first', async () => {
  const { worker, instance } = await connected({
    'project.list': () => ({
      projects: [
        { id: 'p1', name: 'Another', kind: 'git', hostId: 'local', path: gitFolder() },
        { id: 'p2', name: 'Shop', kind: 'git', hostId: 'local', path: gitFolder(['origin', `${url}/Acme/App.git`]) },
        { id: 'p3', name: 'Notes', kind: 'folder', hostId: 'local', path: '/tmp' }
      ],
      truncated: false
    })
  })
  const projects = value(await worker.request('projects.list', { instanceId: instance.id, fullName: 'acme/app' }))
  assert.deepEqual(projects.map((project) => [project.id, project.remote]), [['p2', 'origin'], ['p1', null]])
})

const START = { key: 'i:acme/app#1', projectId: 'p1', hostId: null, name: '1-issue', base: null, agent: 'claude', prompt: 'Work on it' }

test('starts one workspace per issue, with the agent and its prompt', async () => {
  let alive = ['w1']
  const worker = await boot({
    'workspace.create': async () => ({ workspaceId: 'w1', terminalId: 't1' }),
    'workspace.open': { opened: true },
    'workspace.list': () => ({ workspaces: alive.map((id) => ({ id, kind: 'worktree', name: id, path: '/', branch: null, hostId: null })), truncated: false })
  })
  const [first, second] = await Promise.all([worker.request('workspace.start', START), worker.request('workspace.start', START)])
  assert.deepEqual(value(first), { workspaceId: 'w1', name: '1-issue' })
  assert.deepEqual(value(second), value(first))
  assert.deepEqual(worker.host.callsOf('workspace.create'), [{ projectId: 'p1', name: '1-issue', agent: 'claude', prompt: 'Work on it', open: true }])
  assert.deepEqual(Object.keys(value(await worker.request('links.list'))), [START.key])
  value(await worker.request('workspace.open', { key: START.key }))

  alive = []
  assert.match(failure(await worker.request('workspace.open', { key: START.key })), /no longer exists/)
  assert.deepEqual(value(await worker.request('links.list')), {})
  assert.deepEqual(worker.refusals, [])
})

test('starts from the branch of a failed run, or an agent where the person already is', async () => {
  const row = (id: string, ...remotes: [string, string][]) => ({ id, kind: 'worktree', name: id, path: gitFolder(...remotes), branch: 'fix', hostId: 'local' })
  const { worker, instance } = await connected({
    'workspace.create': { workspaceId: 'w3' },
    'agent.launch': { terminalId: 't' },
    'workspace.open': { opened: true },
    'workspace.list': () => ({
      workspaces: [
        row('w1', ['origin', `${url}/acme/app.git`]),
        row('docs', ['origin', `${url}/acme/docs.git`]),
        row('fork', ['origin', `${url}/juan/app.git`], ['upstream', `${url}/acme/app.git`]),
        row('hubfork', ['origin', 'https://github.com/juan/app.git'], ['upstream', `${url}/acme/app.git`]),
        row('mirrored', ['origin', 'git@github.com:acme/app.git'], ['forgejo', `${url}/acme/app.git`]),
        row('elsewhere', ['origin', 'https://codeberg.org/acme/app.git'])
      ],
      truncated: false
    })
  })
  value(await worker.request('workspace.start', { ...START, base: 'origin/fix' }))
  assert.equal((worker.host.callsOf('workspace.create')[0] as { baseBranch: string }).baseBranch, 'origin/fix')
  const run = { instanceId: instance.id, fullName: 'acme/app', branch: 'fix', agent: 'claude', prompt: 'Fix it' }
  for (const workspaceId of ['docs', 'fork', 'hubfork', 'elsewhere', 'gone']) {
    assert.match(failure(await worker.request('agent.start', { ...run, workspaceId })), /not on fix of acme\/app/)
  }
  assert.match(failure(await worker.request('agent.start', { ...run, workspaceId: 'w1', branch: 'main' })), /not on main/)
  for (const workspaceId of ['w1', 'mirrored']) value(await worker.request('agent.start', { ...run, workspaceId }))
  assert.deepEqual(worker.host.callsOf('agent.launch'), ['w1', 'mirrored'].map((workspaceId) => ({ workspaceId, agent: 'claude', prompt: 'Fix it' })))
  assert.deepEqual(worker.refusals, [])
})

test('starts without an agent, and reports what Orca refused', async () => {
  const worker = await boot({
    'workspace.create': ({ name }: { name: string }) => {
      if (name === 'taken') throw new Error('A workspace named taken already exists.')
      return { workspaceId: 'w2' }
    }
  })
  value(await worker.request('workspace.start', { ...START, agent: null }))
  assert.deepEqual(worker.host.callsOf('workspace.create'), [{ projectId: 'p1', name: '1-issue', open: true }])
  assert.match(failure(await worker.request('workspace.start', { ...START, name: 'taken' })), /already exists/)
})
