import { assert, beforeEach, test } from 'orca/testing'
import type { Instance, IssueDetail } from '../protocol'
import { state } from '../state'
import { IssueView } from './issue'
import { ServersView } from './servers'

class FakeText {
  constructor(readonly text: string) {}
}

class FakeNode {
  readonly tagName: string
  readonly children: (FakeNode | FakeText)[] = []
  readonly attributes = new Map<string, string>()
  readonly listeners = new Map<string, ((event: unknown) => void)[]>()
  readonly style = { setProperty: () => undefined }
  className = ''
  title = ''
  textContent = ''
  value = ''
  placeholder = ''
  checked = false
  disabled = false
  href = ''
  constructor(tag: string) {
    this.tagName = tag.toLowerCase()
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value)
    if (name === 'href') this.href = value
    if (name === 'placeholder') this.placeholder = value
  }
  addEventListener(type: string, listener: (event: unknown) => void): void {
    const all = this.listeners.get(type) ?? []
    all.push(listener)
    this.listeners.set(type, all)
  }
  dispatch(type: string, event: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }
  append(...nodes: (FakeNode | FakeText | string)[]): void {
    for (const node of nodes) this.children.push(typeof node === 'string' ? new FakeText(node) : node)
  }
  replaceChildren(...nodes: (FakeNode | FakeText | string)[]): void {
    this.children.length = 0
    this.append(...nodes)
  }
  querySelector(selector: string): FakeNode | null {
    return findTag(this, selector)
  }
}

Object.assign(globalThis, {
  document: {
    createElement: (tag: string) => new FakeNode(tag),
    createTextNode: (text: string) => new FakeText(text)
  },
  orca: {
    locale: 'en-US',
    shell: { openExternal: async () => ({ opened: true }) }
  }
})

const text = (node: FakeNode | FakeText): string =>
  node instanceof FakeText ? node.text : node.children.map((child) => text(child)).join('')
const findTag = (node: FakeNode, tag: string): FakeNode | null => {
  for (const child of node.children) {
    if (child instanceof FakeText) continue
    if (child.tagName === tag.toLowerCase()) return child
    const found = findTag(child, tag)
    if (found) return found
  }
  return null
}
const findButton = (node: FakeNode, label: string): FakeNode | null => {
  if (node.tagName === 'button' && text(node).trim() === label) return node
  for (const child of node.children) {
    if (child instanceof FakeText) continue
    const found = findButton(child, label)
    if (found) return found
  }
  return null
}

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
  comments: 0,
  updatedAt: 0,
  repo: 'acme/app'
}

beforeEach(() => {
  state.instances = [instance]
  state.links = {}
  state.opened = { instanceId: 'i', issue, detail: issue, error: null }
  state.comment = ''
  state.issueBusy = false
  state.issueNotice = null
  state.serverUrl = 'https://git.example.com'
  state.token = ''
  state.headerRows = null
  state.connecting = false
  state.connectError = null
  state.confirmingDisconnect = null
})

test('enables the Comment button as the comment is typed', () => {
  const root = IssueView() as unknown as FakeNode
  const textarea = findTag(root, 'textarea')
  const submit = findButton(root, 'Comment')
  assert.ok(textarea && submit)
  assert.equal(submit.disabled, true)
  textarea.value = 'hello'
  textarea.dispatch('input', { target: textarea })
  assert.equal(submit.disabled, false)
  textarea.value = '   '
  textarea.dispatch('input', { target: textarea })
  assert.equal(submit.disabled, true)
})

test('updates the http warning and token link while the server URL is typed', () => {
  state.instances = []
  const root = ServersView() as unknown as FakeNode
  const url = collectInputs(root).find((input) => input.placeholder === 'https://git.example.com')
  assert.ok(url)
  assert.equal(findTag(root, 'a')?.href, 'https://git.example.com/user/settings/applications')
  url.value = 'http://git.example.com'
  url.dispatch('input', { target: url })
  assert.ok(text(root).includes('travel unencrypted'))
  url.value = ''
  url.dispatch('input', { target: url })
  assert.ok(!text(root).includes('travel unencrypted'))
  assert.equal(findTag(root, 'a'), null)
})

function collectInputs(node: FakeNode): FakeNode[] {
  const found: FakeNode[] = []
  for (const child of node.children) {
    if (child instanceof FakeText) continue
    if (child.tagName === 'input') found.push(child)
    found.push(...collectInputs(child))
  }
  return found
}
