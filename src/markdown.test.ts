import { assert, test } from 'orca/testing'
import { markdown } from './ui/markdown'

class FakeText {
  constructor(readonly text: string) {}
}

class FakeNode {
  readonly tagName: string
  readonly children: (FakeNode | FakeText)[] = []
  readonly attributes = new Map<string, string>()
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
  }
  addEventListener(): void {}
  append(...nodes: (FakeNode | FakeText | string)[]): void {
    for (const node of nodes) this.children.push(typeof node === 'string' ? new FakeText(node) : node)
  }
}

Object.assign(globalThis, {
  document: {
    createElement: (tag: string) => new FakeNode(tag),
    createTextNode: (text: string) => new FakeText(text)
  }
})

const render = (source: string): FakeNode => markdown(source) as unknown as FakeNode
const text = (node: FakeNode | FakeText): string =>
  node instanceof FakeText ? node.text : node.children.map((child) => text(child)).join('')
const all = (node: FakeNode, tag: string): FakeNode[] => {
  const found: FakeNode[] = []
  const visit = (current: FakeNode) => {
    for (const child of current.children) {
      if (child instanceof FakeText) continue
      if (child.tagName === tag) found.push(child)
      visit(child)
    }
  }
  visit(node)
  return found
}

test('renders tables', () => {
  const root = render('| Name | Value |\n| --- | --- |\n| alpha | 1 |')
  assert.equal(all(root, 'table').length, 1)
  assert.deepEqual(all(root, 'th').map(text), ['Name', 'Value'])
  assert.deepEqual(all(root, 'td').map(text), ['alpha', '1'])
})

test('renders task lists and nested lists', () => {
  const root = render('- [x] done\n- [ ] todo\n  - child')
  const inputs = all(root, 'input')
  assert.equal(inputs.length, 2)
  assert.equal(inputs[0].checked, true)
  assert.equal(inputs[1].checked, false)
  assert.equal(all(root, 'ul').length, 2)
  assert.ok(all(root, 'li').some((item) => all(item, 'ul').length > 0))
  assert.ok(text(root).includes('child'))
})

test('links bare URLs without swallowing trailing punctuation', () => {
  const root = render('See https://example.com/x.')
  const anchors = all(root, 'a')
  assert.equal(anchors.length, 1)
  assert.equal(anchors[0].attributes.get('href'), 'https://example.com/x')
  assert.equal(text(root), 'See https://example.com/x.')
})

test('does not italicize underscores inside words, and never links javascript URLs', () => {
  const root = render('some_snake_case and _em_ and [bad](javascript:alert(1))')
  assert.deepEqual(all(root, 'em').map(text), ['em'])
  assert.equal(all(root, 'a').length, 0)
  assert.ok(text(root).includes('some_snake_case'))
})
