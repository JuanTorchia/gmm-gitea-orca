// A small, safe Markdown renderer for issue bodies. Text becomes DOM nodes, never HTML.
import { el, link } from './dom'

function inline(text: string): Node[] {
  const nodes: Node[] = []
  const pattern =
    /(`[^`\n]+`|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\([^)\s]+\)|https?:\/\/[^\s<]+|(?<![A-Za-z0-9])_[^_\n]+_(?![A-Za-z0-9])|\*[^*\n]+\*)/g
  let last = 0
  for (const match of text.matchAll(pattern)) {
    const at = match.index ?? 0
    if (at > last) nodes.push(document.createTextNode(text.slice(last, at)))
    const token = match[0]
    if (token.startsWith('`')) {
      nodes.push(el('code', {}, token.slice(1, -1)))
    } else if (token.startsWith('**')) {
      nodes.push(el('strong', {}, ...inline(token.slice(2, -2))))
    } else if (token.startsWith('[')) {
      const close = token.indexOf('](')
      const label = token.slice(1, close)
      const url = token.slice(close + 2, -1)
      nodes.push(/^https?:\/\//i.test(url) ? link(label, url) : document.createTextNode(label))
    } else if (/^https?:\/\//i.test(token)) {
      let url = token
      while (/[.,;:!?]$/.test(url)) url = url.slice(0, -1)
      while (url.endsWith(')') && (url.match(/\(/g)?.length ?? 0) < (url.match(/\)/g)?.length ?? 0)) url = url.slice(0, -1)
      nodes.push(link(url, url))
      const rest = token.slice(url.length)
      if (rest) nodes.push(document.createTextNode(rest))
    } else {
      nodes.push(el('em', {}, ...inline(token.slice(1, -1))))
    }
    last = at + token.length
  }
  if (last < text.length) nodes.push(document.createTextNode(text.slice(last)))
  return nodes
}

type ListMatch = { indent: number; ordered: boolean; text: string }

function listMatch(line: string): ListMatch | null {
  const match = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line)
  if (!match) return null
  return { indent: match[1].replace(/\t/g, '    ').length, ordered: /\d/.test(match[2]), text: match[3] }
}

function parseList(lines: string[], start: number, indent: number, ordered: boolean): { node: HTMLElement; next: number } {
  const root = el(ordered ? 'ol' : 'ul')
  let at = start
  while (at < lines.length) {
    const match = listMatch(lines[at])
    if (!match || match.indent !== indent || match.ordered !== ordered) break
    at++
    const item = el('li')
    let text = match.text
    const task = /^\[([ xX])\]\s+(.*)$/.exec(text)
    if (task) text = task[2]
    const textLines = [text]
    const nested: HTMLElement[] = []
    while (at < lines.length) {
      const line = lines[at]
      if (line.trim() === '') break
      const child = listMatch(line)
      if (child && child.indent > indent) {
        const sub = parseList(lines, at, child.indent, child.ordered)
        nested.push(sub.node)
        at = sub.next
        continue
      }
      const leading = line.match(/^\s*/)?.[0].replace(/\t/g, '    ').length ?? 0
      if (leading > indent && !child) {
        textLines.push(line.trim())
        at++
        continue
      }
      break
    }
    const content = inline(textLines.join('\n'))
    if (task) {
      item.append(
        el(
          'label',
          { className: 'task' },
          el('input', { type: 'checkbox', checked: task[1].toLowerCase() === 'x', disabled: true }),
          el('span', {}, ...content)
        )
      )
    } else {
      item.append(el('span', {}, ...content))
    }
    item.append(...nested)
    root.append(item)
  }
  return { node: root, next: at }
}

function tableRow(line: string): string[] | null {
  if (!line.includes('|')) return null
  let cells = line.trim()
  if (cells.startsWith('|')) cells = cells.slice(1)
  if (cells.endsWith('|')) cells = cells.slice(0, -1)
  return cells.split('|').map((cell) => cell.trim())
}

function isTableSeparator(line: string): boolean {
  const cells = tableRow(line)
  return cells !== null && cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell))
}

export function markdown(source: string): HTMLElement {
  const root = el('div', { className: 'md' })
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  let at = 0
  while (at < lines.length) {
    const line = lines[at]
    if (line.trim() === '') {
      at++
      continue
    }
    if (line.trim().startsWith('```')) {
      const code: string[] = []
      at++
      while (at < lines.length && !lines[at].trim().startsWith('```')) code.push(lines[at++])
      if (at < lines.length) at++
      root.append(el('pre', {}, el('code', {}, code.join('\n'))))
      continue
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading) {
      root.append(el(`h${Math.min(6, heading[1].length + 1)}` as 'h2' | 'h3' | 'h4' | 'h5' | 'h6', {}, ...inline(heading[2])))
      at++
      continue
    }
    if (/^\s*([-*_])\1\1+\s*$/.test(line)) {
      root.append(el('hr'))
      at++
      continue
    }
    if (/^\s*>/.test(line)) {
      const quote: string[] = []
      while (at < lines.length && /^\s*>/.test(lines[at])) quote.push(lines[at++].replace(/^\s*>\s?/, ''))
      root.append(el('blockquote', {}, ...inline(quote.join('\n'))))
      continue
    }
    if (at + 1 < lines.length && line.includes('|') && isTableSeparator(lines[at + 1])) {
      const header = tableRow(line) ?? []
      const table = el('table')
      const head = el('thead')
      const headRow = el('tr')
      for (const cell of header) headRow.append(el('th', {}, ...inline(cell)))
      head.append(headRow)
      table.append(head)
      at += 2
      const body = el('tbody')
      let rows = 0
      while (at < lines.length && lines[at].trim() !== '' && lines[at].includes('|')) {
        const cells = tableRow(lines[at]) ?? []
        const row = el('tr')
        for (let index = 0; index < header.length; index++) row.append(el('td', {}, ...inline(cells[index] ?? '')))
        body.append(row)
        rows++
        at++
      }
      if (rows > 0) table.append(body)
      root.append(table)
      continue
    }
    const list = listMatch(line)
    if (list) {
      const parsed = parseList(lines, at, list.indent, list.ordered)
      root.append(parsed.node)
      at = parsed.next
      continue
    }
    const paragraph: string[] = []
    while (
      at < lines.length &&
      lines[at].trim() !== '' &&
      !/^(#{1,6})\s+|^\s*>|^\s*```|^(\s*)([-*+]|\d+[.)])\s+/.test(lines[at]) &&
      !(at + 1 < lines.length && lines[at].includes('|') && isTableSeparator(lines[at + 1]))
    ) {
      paragraph.push(lines[at++])
    }
    root.append(el('p', {}, ...inline(paragraph.join('\n'))))
  }
  return root
}
