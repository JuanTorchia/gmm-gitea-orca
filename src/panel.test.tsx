import { assert, type MockRequests, mockHost, mount, stored, type TestPanel, test } from 'orca/testing'
import * as panel from './panel'
import { CODEBERG_REPO, INSTANCE, ISSUES, JOBS, requests } from './fixtures'

async function open(over: MockRequests = {}, persisted: Record<string, unknown> = {}) {
  const host = mockHost({ requests: { ...requests(), ...over }, results: { 'shell.openExternal': { opened: true } } })
  const view = await mount(panel, { host, persisted: { plugin: persisted } })
  await view.emit('workspace.changed', { context: { workspaceId: 'w1', branch: 'main', displayName: 'shop', terminals: [] } })
  return view
}

const asked = (view: TestPanel, name: string) =>
  (view.host.callsOf('plugin.request') as { name: string; input: Record<string, unknown> }[]).filter((call) => call.name === name).map((call) => call.input)

async function done(view: TestPanel) {
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
}

test("lists the focused repository's issues", async () => {
  const view = await open()
  assert.ok(view.find({ text: /acme\/storefront · git\.example\.com/ }))
  assert.ok(view.find({ text: /Checkout fails/ }))
  assert.ok(view.find({ text: /#1 · v1\.2 · 2 comments/ }))
  assert.ok(view.find({ text: '2 of 3' }))
  await done(view)
})

test('filters by state, assignee, label, milestone and text', async () => {
  const view = await open()
  await view.press({ type: 'Button', text: 'Closed' })
  await view.toggle({ label: 'Assigned to me' })
  await view.press({ type: 'IconButton', label: 'Filter by label or milestone' })
  await view.select({ label: 'Label' }, 'bug')
  await view.select({ label: 'Milestone' }, 'v1.2')
  await view.type({ label: 'Search issues' }, 'coupon', { submit: true })
  const last = asked(view, 'issues.list').at(-1)
  assert.deepEqual(last, {
    instanceId: 'main',
    repo: 'acme/storefront',
    state: 'closed',
    mine: true,
    labels: ['bug'],
    excludedLabels: [],
    milestone: 'v1.2',
    search: 'coupon',
    page: 1
  })
  await view.press({ type: 'Button', text: 'bug' })
  assert.deepEqual(asked(view, 'issues.list').at(-1)?.labels, [])
  await done(view)
})

test('excludes issues with a chosen label', async () => {
  const view = await open()
  await view.press({ type: 'IconButton', label: 'Filter by label or milestone' })
  await view.select({ label: 'Exclude label' }, 'bug')
  assert.deepEqual(asked(view, 'issues.list').at(-1)?.excludedLabels, ['bug'])
  assert.ok(view.find({ text: 'Exclude bug' }))
  await view.press({ type: 'Button', text: 'Exclude bug' })
  assert.deepEqual(asked(view, 'issues.list').at(-1)?.excludedLabels, [])
  await done(view)
})

test('loads the next page after the first', async () => {
  const view = await open({
    'issues.list': ({ page }) => ({
      ok: true,
      value: page === 1 ? { issues: ISSUES, total: 3, nextPage: 2 } : { issues: [ISSUES[1], { ...ISSUES[1], number: 9, title: 'Third' }], total: 3, nextPage: null }
    })
  })
  await view.press({ text: 'Load more' })
  assert.ok(view.find({ text: '3 of 3' }))
  assert.equal(view.find({ text: 'Load more' }), null)
  await done(view)
})

test('shows my issues across repositories', async () => {
  const view = await open()
  await view.select({ label: 'View', type: 'Tabs' }, 'mine')
  await view.select({ label: 'Show' }, 'created')
  assert.deepEqual(asked(view, 'issues.list').at(-1), { instanceId: 'main', scope: 'created', state: 'open', search: '', page: 1 })
  assert.ok(view.find({ text: /acme\/storefront#1/ }))
  // The repository tab is right at once, without a new lookup.
  await view.select({ label: 'View', type: 'Tabs' }, 'repo')
  assert.equal(asked(view, 'issues.list').at(-1)?.repo, 'acme/storefront')
  await done(view)
})

test('a slow answer does not replace a newer one', async () => {
  let release = () => {}
  const slow = new Promise<void>((resolve) => (release = resolve))
  let openAnswered = () => {}
  let seenClosed = false
  const openReady = new Promise<void>((resolve) => (openAnswered = resolve))
  const view = await open({
    'issues.list': async ({ state }) => {
      if (state === 'closed') {
        seenClosed = true
        await slow
      } else if (seenClosed) {
        openAnswered()
      }
      return { ok: true, value: { issues: [{ ...ISSUES[0], title: `An ${state} one` }], total: 1, nextPage: null } }
    }
  })
  const closed = view.press({ type: 'Button', text: 'Closed' })
  const reopened = view.press({ type: 'Button', text: 'Open' })
  await openReady
  release()
  await Promise.all([closed, reopened])
  assert.ok(view.find({ text: 'An open one' }))
  await done(view)
})

test('reads an issue, opens it in the browser, comments and closes', async () => {
  const view = await open()
  await view.press({ type: 'ListItem', text: /Checkout fails/ })
  assert.match(String(view.find({ type: 'Markdown' })?.props.content), /HTTP 500/)
  await view.press({ text: 'Open in browser' })
  assert.deepEqual(view.host.callsOf('shell.openExternal'), [{ url: ISSUES[0].url }])
  await view.type({ label: 'Comment', type: 'Textarea' }, 'On it')
  await view.press({ type: 'Button', text: 'Comment' })
  assert.deepEqual(asked(view, 'issue.comment'), [{ instanceId: 'main', fullName: 'acme/storefront', number: 1, body: 'On it' }])
  assert.ok(view.find({ text: /3 comments/ }))
  await view.press({ text: 'Close issue' })
  assert.ok(view.find({ text: 'Reopen issue' }))
  await done(view)
})

test('creates an issue where changes are allowed', async () => {
  const view = await open()
  assert.equal(view.find({ text: 'New issue' }), null)
  await view.post('instances.changed', [{ ...INSTANCE, allowChanges: true }])
  await view.press({ text: 'New issue' })
  assert.equal(view.find({ type: 'Button', text: 'Create issue' })?.disabled, true)
  await view.type({ label: 'Title' }, 'It breaks')
  await view.type({ label: 'Description' }, 'Always')
  await view.press({ text: 'Create issue' })
  assert.deepEqual(asked(view, 'issue.create'), [{ instanceId: 'main', fullName: 'acme/storefront', title: 'It breaks', body: 'Always' }])
  assert.ok(view.find({ text: 'Issue created.' }))
  assert.ok(view.find({ text: 'Start workspace' }))
  await done(view)
})

test('a draft stays with the repository it was written for', async () => {
  const found = (fullName: string) => ({ ok: true as const, value: { kind: 'found' as const, repos: [{ instanceId: 'main', fullName, remote: 'origin' }], own: 'origin', branch: 'main' } })
  const view = await open({
    'instances.list': { ok: true, value: [{ ...INSTANCE, allowChanges: true }] },
    'repo.lookup': ({ workspaceId }) => (workspaceId === 'w1' ? found('acme/private') : workspaceId === 'w2' ? found('acme/public-docs') : { ok: true, value: { kind: 'no-workspace' } })
  })
  const focus = (workspaceId: string) => view.emit('workspace.changed', { context: { workspaceId, branch: 'main', displayName: workspaceId, terminals: [] } })
  await view.press({ text: 'New issue' })
  await view.type({ label: 'Title' }, 'A secret plan')
  await focus('w3')
  assert.ok(view.find({ text: 'Cancel' }))
  await focus('w2')
  assert.ok(view.find({ text: 'acme/private · git.example.com' }))
  await view.press({ text: 'Cancel' })
  await view.press({ text: 'New issue' })
  assert.equal(view.valueOf({ label: 'Title' }), '')
  await view.press({ text: 'Cancel' })
  await focus('w1')
  await view.press({ text: 'New issue' })
  assert.equal(view.valueOf({ label: 'Title' }), 'A secret plan')
  await focus('w2')
  await view.press({ text: 'Create issue' })
  assert.deepEqual(asked(view, 'issue.create').map((input) => input.fullName), ['acme/private'])
  await done(view)
})

test('starts a workspace without an agent by default and keeps the preferred agent', async () => {
  const view = await open({}, { agent: 'codex' })
  await view.press({ type: 'ListItem', text: /Checkout fails/ })
  await view.press({ text: 'Start workspace' })
  assert.equal(view.valueOf({ label: 'Project' }), 'p1')
  assert.equal(view.valueOf({ label: 'Workspace name' }), '1-checkout-fails-with-a-coupon')
  assert.equal(view.valueOf({ label: 'Start mode' }), 'workspace')
  assert.equal(view.find({ label: 'Agent' }), null)
  assert.equal(view.find({ label: 'Prompt' }), null)
  await view.press({ type: 'Button', text: 'Create workspace' })
  const [input] = asked(view, 'workspace.start')
  assert.deepEqual([input.key, input.projectId, input.agent], ['main:acme/storefront#1', 'p1', null])
  assert.deepEqual(asked(view, 'agent.start'), [])
  assert.match(JSON.stringify(view.persisted), /"agent":"codex"/)
  assert.ok(view.find({ text: /Workspace 1-checkout-fails-with-a-coupon started/ }))
  assert.ok(view.find({ text: /Publish Branch/ }))
  assert.ok(view.find({ text: /Create PR/ }))
  assert.ok(view.find({ text: /recognize and authenticate the Git provider separately/ }))
  assert.equal(asked(view, 'branch.publish').length, 0)
  assert.equal(asked(view, 'pull.create').length, 0)
  await view.press({ text: 'Open in browser' })
  assert.deepEqual(view.host.callsOf('shell.openExternal'), [{ url: ISSUES[0].url }])
  await view.post('links.changed', { 'main:acme/storefront#1': { workspaceId: 'w9', name: 'x' } })
  await view.press({ text: 'Open workspace' })
  assert.deepEqual(asked(view, 'workspace.open'), [{ key: 'main:acme/storefront#1' }])
  await done(view)
})

test('preserves the agent and edited prompt while switching start modes', async () => {
  const view = await open({}, { agent: 'codex' })
  await view.press({ type: 'ListItem', text: /Checkout fails/ })
  await view.press({ text: 'Start workspace' })
  await view.select({ label: 'Start mode' }, 'agent')
  assert.equal(view.valueOf({ label: 'Agent' }), 'codex')
  assert.deepEqual(view.find({ label: 'Agent' })?.props.options, [
    { value: 'claude', label: 'Claude Code' },
    { value: 'codex', label: 'Codex' },
    { value: 'gemini', label: 'Gemini' },
    { value: 'antigravity', label: 'Antigravity' },
    { value: 'opencode', label: 'OpenCode' },
    { value: 'cursor', label: 'Cursor' },
    { value: 'copilot', label: 'GitHub Copilot' },
    { value: 'grok', label: 'Grok' },
    { value: 'qwen-code', label: 'Qwen Code' },
    { value: 'droid', label: 'Droid' },
    { value: 'kimi', label: 'Kimi' },
    { value: 'pi', label: 'Pi' },
    { value: 'hermes', label: 'Hermes' }
  ])
  assert.match(String(view.valueOf({ label: 'Prompt' })), /HTTP 500/)
  await view.type({ label: 'Prompt' }, 'Use the edited prompt exactly once.', { replace: true })
  await view.select({ label: 'Start mode' }, 'workspace')
  assert.equal(view.find({ label: 'Agent' }), null)
  assert.equal(view.find({ label: 'Prompt' }), null)
  await view.select({ label: 'Start mode' }, 'agent')
  assert.equal(view.valueOf({ label: 'Agent' }), 'codex')
  assert.equal(view.valueOf({ label: 'Prompt' }), 'Use the edited prompt exactly once.')
  await view.press({ type: 'Button', text: 'Create workspace' })
  const calls = asked(view, 'workspace.start')
  assert.equal(calls.length, 1)
  assert.deepEqual([calls[0].agent, calls[0].prompt], ['codex', 'Use the edited prompt exactly once.'])
  assert.ok(view.find({ text: /Publish Branch/ }))
  assert.ok(view.find({ text: /Create PR/ }))
  assert.ok(view.find({ text: /recognize and authenticate the Git provider separately/ }))
  assert.equal(asked(view, 'branch.publish').length, 0)
  assert.equal(asked(view, 'pull.create').length, 0)
  await done(view)
})

test('migrates the retired none choice to one preferred agent', async () => {
  const view = await open({}, { agent: stored('none', 1) })
  await view.press({ type: 'ListItem', text: /Checkout fails/ })
  await view.press({ text: 'Start workspace' })
  await view.select({ label: 'Start mode' }, 'agent')
  assert.equal(view.valueOf({ label: 'Agent' }), 'claude')
  await done(view)
})

test('does not show Source Control guidance when workspace creation fails', async () => {
  const view = await open({ 'workspace.start': () => ({ ok: false, error: 'Orca could not create the workspace.' }) })
  await view.press({ type: 'ListItem', text: /Checkout fails/ })
  await view.press({ text: 'Start workspace' })
  await view.press({ type: 'Button', text: 'Create workspace' })
  assert.equal(view.find({ type: 'Callout' })?.props.title, 'The workspace did not start')
  assert.equal(view.find({ text: /Publish Branch/ }), null)
  await done(view)
})

test('asks for a project when none has the repository', async () => {
  const view = await open({ 'projects.list': { ok: true, value: [{ id: 'p2', name: 'Other', hostId: null, remote: null }] } })
  await view.press({ type: 'ListItem', text: /Checkout fails/ })
  await view.press({ text: 'Start workspace' })
  assert.ok(view.find({ text: /No project in Orca has acme\/storefront/ }))
  assert.equal(view.find({ type: 'Button', text: 'Create workspace' })?.disabled, true)
  await done(view)
})

test('says why a project on a WSL host is missing', async () => {
  const view = await open({ 'projects.list': { ok: true, value: [] } })
  await view.press({ type: 'ListItem', text: /Checkout fails/ })
  await view.press({ text: 'Start workspace' })
  assert.ok(view.find({ text: /does not show plugins the projects on WSL hosts or paired servers/ }))
  await done(view)
})

test("shows the branch's runs, and the jobs of one", async () => {
  const view = await open()
  await view.select({ label: 'View', type: 'Tabs' }, 'actions')
  assert.deepEqual(asked(view, 'runs.list'), [{ instanceId: 'main', fullName: 'acme/storefront', branch: 'fix/coupon', failed: false, page: 1 }])
  assert.ok(view.find({ text: 'Pull request #7: Fix coupons' }))
  assert.ok(view.find({ text: 'Runners: builder (idle)' }))
  await view.press({ text: 'All branches' })
  await view.toggle({ label: 'Failed only' })
  assert.deepEqual(asked(view, 'runs.list').at(-1), { instanceId: 'main', fullName: 'acme/storefront', branch: null, failed: true, page: 1 })
  await view.press({ type: 'ListItem', text: /pull request #7/ })
  assert.deepEqual(asked(view, 'run.get'), [{ instanceId: 'main', fullName: 'acme/storefront', id: 142 }])
  assert.ok(view.find({ text: 'Unit tests' }))
  await done(view)
})

test('says when a server lists only the jobs that started', async () => {
  const features = { runs: true, jobs: false, logs: false, cancel: false, rerun: false }
  const view = await open({ 'run.get': { ok: true, value: { ...JOBS, features, partial: true, server: 'Forgejo 15.0.3' } } }, { tab: 'actions' })
  await view.press({ type: 'ListItem', text: /lint\.yml/ })
  assert.ok(view.find({ text: /The API of Forgejo 15\.0\.3 has no logs, cancel, run again\. Forgejo 17 does/ }))
  assert.equal(view.find({ text: 'Show log' }), null)
  assert.equal(view.find({ text: /allow changes/ }), null)
  await done(view)
})

test('shows the log of a failed job, and runs it again once changes are allowed', async () => {
  const view = await open({}, { tab: 'actions' })
  await view.press({ type: 'ListItem', text: /pull request #7/ })
  assert.deepEqual(asked(view, 'job.log'), [{ instanceId: 'main', fullName: 'acme/storefront', jobId: 2 }])
  assert.match(String(view.find({ type: 'CodeView' })?.props.code), /expected 90/)
  const cards = () => view.findAll({ type: 'Card' }).map((card) => [card.text.includes('of the step Unit tests'), card.text.includes('The log of the job')])
  assert.deepEqual(cards(), [[false, false], [true, false]])
  await view.press({ text: 'Show log' })
  assert.deepEqual(cards(), [[false, true], [false, false]])
  assert.match(String(view.find({ type: 'CodeView' })?.props.code), /Built in/)
  assert.equal(view.find({ text: 'Run again' }), null)
  assert.ok(view.find({ text: /allow changes for git\.example\.com under Servers/ }))

  await view.post('instances.changed', [{ ...INSTANCE, allowChanges: true }])
  await view.press({ text: 'Run this job again' })
  await view.press({ text: 'Run again' })
  assert.deepEqual(asked(view, 'run.rerun').map((input) => input.jobId), [2, null])
  assert.ok(view.find({ text: /Running again/ }))
  await done(view)
})

test('starts an agent on a failed run, here or in a new workspace from its branch', async () => {
  const view = await open({}, { tab: 'actions' })
  await view.press({ type: 'ListItem', text: /pull request #7/ })
  await view.press({ text: 'Fix with an agent' })
  assert.equal(view.valueOf({ label: 'Where' }), 'here')
  assert.match(String(view.valueOf({ label: 'Prompt' })), /expected 90 but got 89\.99/)
  await view.press({ type: 'Button', text: 'Start agent' })
  assert.deepEqual(asked(view, 'agent.start').map(({ workspaceId, agent }) => [workspaceId, agent]), [['w1', 'claude']])
  assert.ok(view.find({ text: 'Agent started in this workspace.' }))

  await view.press({ text: 'Fix with an agent' })
  await view.select({ label: 'Where' }, 'new')
  assert.ok(view.find({ text: 'Starts from fix/coupon.' }))
  await view.press({ type: 'Button', text: 'Create workspace' })
  const [input] = asked(view, 'workspace.start')
  assert.deepEqual([input.key, input.base, input.name], ['main:acme/storefront!run142', 'origin/fix/coupon', 'fix-ci-42-round-the-coupon-discount'])
  await view.post('links.changed', { 'main:acme/storefront!run142': { workspaceId: 'w9', name: 'x' } })
  assert.ok(view.find({ text: 'Open workspace' }))
  await done(view)
})

test('offers the focused workspace only when it is on the branch of that very repository', async () => {
  let release = () => {}
  const slow = new Promise<void>((resolve) => (release = resolve))
  const found = (repos: { instanceId: string; fullName: string; remote: string }[]) => ({ ok: true as const, value: { kind: 'found' as const, repos, own: 'origin', branch: 'fix/coupon' } })
  const own = { instanceId: 'main', fullName: 'acme/storefront', remote: 'origin' }
  const view = await open(
    {
      'repo.lookup': async ({ workspaceId }) => {
        if (workspaceId === 'docs') return found([{ ...own, fullName: 'acme/public-docs' }])
        if (workspaceId === 'server') return found([{ ...own, instanceId: 'other' }])
        if (workspaceId === 'fork') return found([{ ...own, fullName: 'juan/storefront' }, { ...own, remote: 'upstream' }])
        if (workspaceId === 'slow') await slow
        return found([own])
      }
    },
    { tab: 'actions' }
  )
  await view.press({ type: 'ListItem', text: /pull request #7/ })
  const offered = async (workspaceId: string) => {
    await view.emit('workspace.changed', { context: { workspaceId, branch: 'fix/coupon', displayName: workspaceId, terminals: [] } })
    await view.press({ text: 'Fix with an agent' })
    const here = view.find({ label: 'Where' }) !== null
    await view.press({ text: 'Cancel' })
    return here
  }
  assert.equal(await offered('w1'), true)
  for (const workspaceId of ['docs', 'server', 'fork']) assert.equal(await offered(workspaceId), false, workspaceId)
  await offered('w1')
  // Until its remotes are read, nothing says what the newly focused one is.
  const focused = view.emit('workspace.changed', { context: { workspaceId: 'slow', branch: 'fix/coupon', displayName: 'slow', terminals: [] } })
  const pressed = view.press({ text: 'Fix with an agent' })
  for (let turn = 0; turn < 100 && !view.find({ label: 'Agent' }); turn++) await new Promise((resolve) => setTimeout(resolve, 10))
  assert.ok(view.find({ label: 'Agent' }))
  assert.equal(view.find({ label: 'Where' }), null)
  release()
  await Promise.all([focused, pressed])
  await view.unmount()
})

test('warns about a mirror that fails', async () => {
  const view = await open({}, { tab: 'actions' })
  assert.ok(view.find({ text: /^Mirror to github\.com\/acme\/storefront: synced/ }))
  await done(view)
  const failing = await open({ 'mirrors.list': { ok: true, value: [{ target: 'github.com/acme/storefront', syncedAt: 1, error: 'push failed' }] } }, { tab: 'actions' })
  assert.ok(failing.summary().some((line) => /The mirror to github\.com\/acme\/storefront is failing/.test(line)))
  await done(failing)
})

test('watches the repository when asked to', async () => {
  const view = await open({}, { tab: 'actions' })
  const box = () => view.valueOf({ label: 'Notify me about this repository' })
  assert.equal(box(), false)
  await view.toggle({ label: 'Notify me about this repository' })
  assert.deepEqual(asked(view, 'watch.set'), [{ instanceId: 'main', fullName: 'acme/storefront', on: true }])
  await view.post('watches.changed', [{ instanceId: 'main', fullName: 'acme/storefront' }])
  assert.equal(box(), true)
  await done(view)
  const partly = await open({ 'watch.set': { ok: true, value: 'This repository has no Actions.' } }, { tab: 'actions' })
  await partly.toggle({ label: 'Notify me about this repository' })
  assert.ok(partly.find({ text: 'This repository has no Actions.' }))
  await done(partly)
})

test('cancels a run that has not finished', async () => {
  const view = await open(
    { 'instances.list': { ok: true, value: [{ ...INSTANCE, allowChanges: true }] }, 'run.get': { ok: true, value: { ...JOBS, run: { ...JOBS.run, status: 'running' } } } },
    { tab: 'actions' }
  )
  await view.press({ type: 'ListItem', text: /pull request #7/ })
  assert.equal(view.find({ text: 'Run again' }), null)
  await view.press({ text: 'Cancel run' })
  assert.deepEqual(asked(view, 'run.cancel'), [{ instanceId: 'main', fullName: 'acme/storefront', id: 142 }])
  await done(view)
})

test('changes stay off until the person allows them', async () => {
  const view = await open()
  await view.press({ type: 'IconButton', label: 'Servers' })
  assert.equal(view.valueOf({ label: 'Allow changes from this panel' }), false)
  await view.toggle({ label: 'Allow changes from this panel' })
  assert.deepEqual(asked(view, 'instances.allowChanges'), [{ id: INSTANCE.id, allow: true }])
  await done(view)
})

test('connects an unknown server from the workspace', async () => {
  const view = await open({ 'repo.lookup': { ok: true, value: { kind: 'unmatched', host: 'git.new.example', url: 'https://git.new.example' } } })
  await view.press({ text: 'Connect' })
  assert.equal(view.valueOf({ label: 'Server URL' }), 'https://git.new.example')
  assert.equal(view.find({ label: 'Access token' })?.props.type, 'password')
  await view.type({ label: 'Access token' }, 'abc')
  await view.press({ type: 'Button', text: 'Connect' })
  assert.deepEqual(asked(view, 'instances.connect'), [{ url: 'https://git.new.example', token: 'abc' }])
  assert.ok(!JSON.stringify(view.persisted).includes('abc'))
  await done(view)
})

test('sends the access headers a person types, and nothing when they stay as saved', async () => {
  const view = await open({ 'instances.list': { ok: true, value: [{ ...INSTANCE, headerNames: ['X-Key'] }] } })
  await view.press({ type: 'IconButton', label: 'Servers' })
  await view.type({ label: 'Server URL' }, 'https://git.new.example')
  await view.toggle({ type: 'Collapsible' })
  await view.press({ text: 'Cloudflare Access' })
  assert.equal(view.valueOf({ label: 'Header 1' }), 'CF-Access-Client-Id')
  assert.equal(view.find({ label: 'Value 2' })?.props.type, 'password')
  await view.type({ label: 'Value 1' }, 'id')
  await view.type({ label: 'Value 2' }, 'hidden')
  await view.press({ type: 'Button', text: 'Connect' })
  assert.deepEqual(asked(view, 'instances.connect').at(-1)?.headers, [
    { name: 'CF-Access-Client-Id', value: 'id' },
    { name: 'CF-Access-Client-Secret', value: 'hidden' }
  ])
  assert.ok(!JSON.stringify(view.persisted).includes('hidden'))

  await view.press({ type: 'IconButton', label: 'Servers' })
  await view.type({ label: 'Server URL' }, INSTANCE.url)
  await view.toggle({ type: 'Collapsible' })
  assert.ok(view.find({ text: 'Saved: X-Key' }))
  await view.press({ type: 'Button', text: 'Connect' })
  assert.equal(asked(view, 'instances.connect').at(-1)?.headers, undefined)
  await done(view)
})

test('disconnecting asks first', async () => {
  const view = await open()
  await view.press({ type: 'IconButton', label: 'Servers' })
  await view.press({ type: 'Button', text: 'Disconnect' })
  assert.deepEqual(asked(view, 'instances.disconnect'), [])
  assert.ok(view.find({ text: 'Delete its token from Orca?' }))
  await view.press({ type: 'Button', text: 'Disconnect' })
  assert.deepEqual(asked(view, 'instances.disconnect'), [{ id: INSTANCE.id }])
  await done(view)
})

test('browses Codeberg without an account', async () => {
  const view = await open({ 'repo.lookup': { ok: true, value: CODEBERG_REPO } })
  assert.ok(view.find({ text: /forgejo\/forgejo · codeberg\.org/ }))
  assert.equal(view.find({ label: 'Assigned to me' }), null)
  await view.press({ type: 'ListItem', text: /Checkout fails/ })
  assert.equal(view.find({ text: 'Close issue' }), null)
  assert.ok(view.find({ text: 'Start workspace' }))
  await done(view)
})

test('shows a failure and tries again', async () => {
  let fail = true
  const view = await open({
    'issues.list': () => (fail ? { ok: false, error: 'git.example.com rejected the token.' } : { ok: true, value: { issues: ISSUES, total: 2, nextPage: null } })
  })
  assert.ok(view.find({ text: /rejected the token/ }))
  fail = false
  await view.press({ text: 'Try again' })
  assert.ok(view.find({ text: /Checkout fails/ }))
  await done(view)
})
