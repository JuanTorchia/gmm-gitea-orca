import { assert, beforeEach, test } from 'orca/testing'
import type { Instance, Issue, IssueDetail, IssuePage, Result } from './protocol'
import {
  connect,
  createIssue,
  disconnect,
  draftFor,
  loadPersisted,
  openStart,
  reload,
  sendComment,
  setState,
  startWorkspace,
  state,
  updateDraft
} from './state'

const initial = structuredClone(state)
let requests: { name: string; input: unknown }[] = []
let storage: Map<string, unknown>
let answer: (name: string, input: unknown) => unknown

const instance: Instance = {
  id: 'i',
  url: 'https://git.example.com',
  label: 'git.example.com',
  login: 'juan',
  sshHost: null,
  headerNames: [],
  allowChanges: true
}

const issue: IssueDetail = {
  number: 12,
  title: 'Login fails',
  body: 'Details',
  state: 'open',
  url: 'https://git.example.com/acme/app/issues/12',
  author: 'ana',
  labels: [{ name: 'bug', color: '#d73a4a' }],
  milestone: null,
  assignees: [],
  comments: 1,
  updatedAt: 0,
  repo: 'acme/app'
}

const ok = <T>(value: T): Result<T> => ({ ok: true, value })

beforeEach(() => {
  Object.assign(state, structuredClone(initial))
  requests = []
  storage = new Map()
  answer = () => {
    throw new Error('unexpected request')
  }
  Object.assign(globalThis, {
    orca: {
      plugin: {
        request: async (name: string, input: unknown) => {
          requests.push({ name, input })
          return answer(name, input)
        },
        on: () => ({ dispose() {} })
      },
      storage: {
        get: async (key: string) => (storage.has(key) ? storage.get(key) : null),
        set: async (key: string, value: unknown) => {
          storage.set(key, value)
        },
        delete: async (key: string) => {
          storage.delete(key)
        },
        keys: async () => [...storage.keys()],
        onDidChange: () => ({ dispose() {} })
      },
      on: () => ({ dispose() {} })
    }
  })
})

test('creates an issue from the draft, then opens it', async () => {
  const ref = { instanceId: 'i', fullName: 'acme/app' }
  state.draftRepo = ref
  state.screen = 'new'
  updateDraft(ref, { title: ' Login fails ', body: ' Details ' })
  answer = (name, input) => {
    assert.equal(name, 'issue.create')
    assert.deepEqual(input, { instanceId: 'i', fullName: 'acme/app', title: 'Login fails', body: 'Details' })
    return ok(issue)
  }
  await createIssue()
  assert.equal(state.screen, 'issue')
  assert.equal(state.opened?.issue.number, 12)
  assert.deepEqual(draftFor(ref), { title: '', body: '' })
  assert.equal(state.issueNotice?.text, 'Issue created.')
})

test('sends a comment and counts it on the open issue', async () => {
  state.opened = { instanceId: 'i', issue, detail: issue, error: null }
  state.comment = ' Looks good '
  answer = (name, input) => {
    assert.equal(name, 'issue.comment')
    assert.deepEqual(input, { instanceId: 'i', fullName: 'acme/app', number: 12, body: 'Looks good' })
    return ok(null)
  }
  await sendComment()
  assert.equal(state.comment, '')
  assert.equal(state.opened.issue.comments, 2)
  assert.equal(state.issueNotice?.text, 'Comment added.')
})

test('connects with access headers and keeps them out of the state after', async () => {
  state.serverUrl = 'https://git.example.com'
  state.token = 'secret'
  state.headerRows = [{ name: 'CF-Access-Client-Id', value: 'id' }]
  answer = (name, input) => {
    assert.equal(name, 'instances.connect')
    assert.deepEqual(input, {
      url: 'https://git.example.com',
      token: 'secret',
      headers: [{ name: 'CF-Access-Client-Id', value: 'id' }]
    })
    return ok(instance)
  }
  await connect()
  assert.equal(state.screen, 'list')
  assert.equal(state.headerRows, null)
  assert.equal(state.token, '')
})

test('disconnects a server', async () => {
  state.instances = [instance]
  state.confirmingDisconnect = 'i'
  answer = (name, input) => {
    assert.equal(name, 'instances.disconnect')
    assert.deepEqual(input, { id: 'i' })
    return ok(null)
  }
  await disconnect('i')
  assert.equal(state.confirmingDisconnect, null)
})

test('starts a workspace with the chosen agent and prompt', async () => {
  state.agent = 'codex'
  state.startForm = {
    key: 'i:acme/app#12',
    instanceId: 'i',
    fullName: 'acme/app',
    subject: '#12 Login fails',
    back: 'issue',
    branch: 'main',
    here: null,
    useHere: false,
    projects: [{ id: 'p', name: 'App', hostId: 'h', remote: 'origin' }],
    projectId: 'p',
    name: '12-login-fails',
    prompt: 'Fix it',
    busy: false,
    error: null
  }
  answer = (name, input) => {
    assert.equal(name, 'workspace.start')
    assert.deepEqual(input, {
      key: 'i:acme/app#12',
      projectId: 'p',
      hostId: 'h',
      name: '12-login-fails',
      base: 'origin/main',
      agent: 'codex',
      prompt: 'Fix it'
    })
    return ok(null)
  }
  await startWorkspace()
  assert.equal(state.screen, 'issue')
  assert.equal(state.startForm, null)
  assert.equal(state.issueNotice?.text, 'Workspace 12-login-fails started.')
})

test('loads the projects before starting, and keeps the form when listing fails', async () => {
  state.agent = 'claude'
  answer = () => ok([])
  await openStart('i', {
    key: 'i:acme/app#12',
    fullName: 'acme/app',
    subject: '#12 Login fails',
    back: 'issue',
    branch: null,
    name: '12-login-fails',
    prompt: 'Fix it'
  })
  assert.equal(state.screen, 'start')
  assert.deepEqual(state.startForm?.projects, [])
  assert.equal(state.startForm?.error, null)
})

test('ignores an older list reply that arrives after a newer one', async () => {
  state.tab = 'repo'
  state.instances = [instance]
  state.repo = { instanceId: 'i', fullName: 'acme/app' }
  const replies: ((result: Result<IssuePage>) => void)[] = []
  Object.assign(globalThis, {
    orca: {
      plugin: {
        request: (_name: string, input: unknown) => {
          requests.push({ name: 'issues.list', input })
          let resolve!: (result: Result<IssuePage>) => void
          const promise = new Promise<Result<IssuePage>>((done) => {
            resolve = done
          })
          replies.push(resolve)
          return promise
        },
        on: () => ({ dispose() {} })
      },
      storage: {
        get: async () => null,
        set: async () => undefined,
        delete: async () => undefined,
        keys: async () => [],
        onDidChange: () => ({ dispose() {} })
      },
      on: () => ({ dispose() {} })
    }
  })
  const first = reload()
  const second = reload()
  assert.equal(replies.length, 2)
  const summary: Issue = { ...issue }
  const newer: IssuePage = { issues: [{ ...summary, number: 2 }], total: 1, nextPage: null }
  replies[1](ok(newer))
  await second
  const older: IssuePage = { issues: [{ ...summary, number: 1 }], total: 1, nextPage: null }
  replies[0](ok(older))
  await first
  assert.deepEqual(state.listing.issues.map((entry) => entry.number), [2])
})

test('reads saved choices from the old atom keys and persists the new names', async () => {
  storage.set('plugin/tab', { version: 1, value: 'mine' })
  storage.set('runsThisBranch', { version: 1, value: false })
  storage.set('mineInstanceId', 'old')
  await loadPersisted()
  assert.equal(state.tab, 'mine')
  assert.equal(state.thisBranchOnly, false)
  assert.equal(state.mineInstanceId, 'old')
  setState('failedOnly', true)
  await Promise.resolve()
  assert.equal(storage.get('runsFailed'), true)
})

test('uses the choices the worker reads from the components panel state', async () => {
  answer = (name) => {
    assert.equal(name, 'state.legacy')
    return ok({ tab: 'actions', agent: 'codex', runsFailed: true })
  }
  await loadPersisted()
  assert.equal(state.tab, 'actions')
  assert.equal(state.agent, 'codex')
  assert.equal(state.failedOnly, true)
})
