// A small, safe Markdown renderer for issue bodies. Text becomes DOM nodes, never HTML.
import { el, link, type Child } from './dom'

function inline(text: string): Node[] {
  const nodes: Node[] = []
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\)|_[^_]+_|\*[^*]+\*)/g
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
    } else {
      nodes.push(el('em', {}, ...inline(token.slice(1, -1))))
    }
    last = at + token.length
  }
  if (last < text.length) nodes.push(document.createTextNode(text.slice(last)))
  return nodes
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
    const list = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line)
    if (list) {
      const ordered = /\d/.test(list[2])
      const items: Child[] = []
      while (at < lines.length) {
        const item = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[at])
        if (!item || /\d/.test(item[2]) !== ordered) break
        items.push(el('li', {}, ...inline(item[3])))
        at++
      }
      root.append(el(ordered ? 'ol' : 'ul', {}, ...items))
      continue
    }
    const paragraph: string[] = []
    while (at < lines.length && lines[at].trim() !== '' && !/^(#{1,6})\s+|^\s*>|^\s*```|^(\s*)([-*+]|\d+[.)])\s+/.test(lines[at])) {
      paragraph.push(lines[at++])
    }
    root.append(el('p', {}, ...inline(paragraph.join('\n'))))
  }
  return root
}
