// Small DOM building blocks for the HTML panel.
import { labelChipColors } from '../labels'
import type { Label } from '../protocol'

export type Child = Node | string | null | undefined | false

export type ElProps = {
  className?: string
  textContent?: string
  title?: string
  ariaLabel?: string
  role?: string
  type?: string
  name?: string
  value?: string
  placeholder?: string
  maxLength?: number
  rows?: number
  disabled?: boolean
  checked?: boolean
  open?: boolean
  focusKey?: string
  scrollKey?: string
  detailsKey?: string
  href?: string
  onclick?: (event: MouseEvent) => void
  oninput?: (event: Event) => void
  onchange?: (event: Event) => void
  onkeydown?: (event: KeyboardEvent) => void
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: ElProps = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (props.className) node.className = props.className
  if (props.textContent !== undefined) node.textContent = props.textContent
  if (props.title) node.title = props.title
  if (props.ariaLabel) node.setAttribute('aria-label', props.ariaLabel)
  if (props.role) node.setAttribute('role', props.role)
  if (props.type) node.setAttribute('type', props.type)
  if (props.name) node.setAttribute('name', props.name)
  if (props.value !== undefined) (node as HTMLInputElement).value = props.value
  if (props.placeholder) node.setAttribute('placeholder', props.placeholder)
  if (props.maxLength !== undefined) node.setAttribute('maxlength', String(props.maxLength))
  if (props.rows !== undefined) node.setAttribute('rows', String(props.rows))
  if (props.disabled) (node as HTMLButtonElement).disabled = true
  if (props.checked) (node as HTMLInputElement).checked = true
  if (props.open) (node as HTMLDetailsElement).open = true
  if (props.focusKey) node.setAttribute('data-focus-key', props.focusKey)
  if (props.scrollKey) node.setAttribute('data-scroll-key', props.scrollKey)
  if (props.detailsKey) node.setAttribute('data-details-key', props.detailsKey)
  if (props.href) node.setAttribute('href', props.href)
  if (props.onclick) node.addEventListener('click', props.onclick as EventListener)
  if (props.oninput) node.addEventListener('input', props.oninput)
  if (props.onchange) node.addEventListener('change', props.onchange)
  if (props.onkeydown) node.addEventListener('keydown', props.onkeydown as EventListener)
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue
    node.append(typeof child === 'string' ? document.createTextNode(child) : child)
  }
  return node
}

/** Focuses the element carrying this key after a redraw, when it is still in the DOM. */
export function focusByKey(key: string): boolean {
  for (const node of document.querySelectorAll<HTMLElement>('[data-focus-key]')) {
    if (node.dataset.focusKey === key) {
      node.focus({ preventScroll: true })
      return true
    }
  }
  return false
}

type ButtonOptions = {
  variant?: 'primary' | 'outline' | 'ghost' | 'danger'
  size?: 'xs' | 'sm'
  disabled?: boolean
  title?: string
  className?: string
  focusKey?: string
  onclick?: (event: MouseEvent) => void
}

export function button(text: string, options: ButtonOptions = {}): HTMLButtonElement {
  return el(
    'button',
    {
      type: 'button',
      className: `btn ${options.variant ?? 'outline'} ${options.size ?? ''} ${options.className ?? ''}`.replace(/\s+/g, ' ').trim(),
      disabled: options.disabled,
      title: options.title,
      focusKey: options.focusKey,
      onclick: options.onclick
    },
    text
  )
}

type FieldOptions = {
  label: string
  labelHidden?: boolean
  value: string
  onChange: (value: string) => void
  type?: string
  placeholder?: string
  maxLength?: number
  disabled?: boolean
  focusKey?: string
  onSubmit?: () => void
}

export function inputField(options: FieldOptions): HTMLElement {
  const input = el('input', {
    type: options.type ?? 'text',
    value: options.value,
    placeholder: options.placeholder,
    maxLength: options.maxLength,
    disabled: options.disabled,
    focusKey: options.focusKey,
    oninput: (event) => options.onChange((event.target as HTMLInputElement).value),
    onkeydown: (event) => {
      if (event.key === 'Enter' && !event.isComposing && options.onSubmit) {
        event.preventDefault()
        options.onSubmit()
      }
    }
  })
  return el(
    'label',
    { className: 'field' },
    el('span', { className: options.labelHidden ? 'sr-only' : undefined }, options.label),
    input
  )
}

type TextareaOptions = {
  label: string
  value: string
  onChange: (value: string) => void
  rows?: number
  placeholder?: string
  disabled?: boolean
  focusKey?: string
  onSubmit?: () => void
}

export function textareaField(options: TextareaOptions): HTMLElement {
  return el(
    'label',
    { className: 'field' },
    el('span', {}, options.label),
    el('textarea', {
      value: options.value,
      rows: options.rows ?? 4,
      placeholder: options.placeholder,
      disabled: options.disabled,
      focusKey: options.focusKey,
      oninput: (event) => options.onChange((event.target as HTMLTextAreaElement).value),
      onkeydown: (event) => {
        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && options.onSubmit) {
          event.preventDefault()
          options.onSubmit()
        }
      }
    })
  )
}

type SelectOptions = {
  label: string
  labelHidden?: boolean
  value?: string
  placeholder?: string
  options: readonly { value: string; label: string; disabled?: boolean }[]
  disabled?: boolean
  focusKey?: string
  onChange: (value: string) => void
}

export function selectField(options: SelectOptions): HTMLElement {
  const select = el('select', {
    value: options.value ?? '',
    disabled: options.disabled,
    focusKey: options.focusKey,
    onchange: (event) => {
      const value = (event.target as HTMLSelectElement).value
      if (value !== '') options.onChange(value)
    }
  })
  if (options.placeholder !== undefined) {
    const placeholder = el('option', { value: '' }, options.placeholder)
    if (options.value === undefined) placeholder.selected = true
    select.append(placeholder)
  }
  for (const entry of options.options) {
    const item = el('option', { value: entry.value }, entry.label)
    if (entry.value === options.value) item.selected = true
    if (entry.disabled) item.disabled = true
    select.append(item)
  }
  return el('label', { className: 'field' }, el('span', { className: options.labelHidden ? 'sr-only' : undefined }, options.label), select)
}

type CheckboxOptions = {
  label: string
  description?: string
  checked: boolean
  disabled?: boolean
  focusKey?: string
  onChange: (checked: boolean) => void
}

export function checkboxField(options: CheckboxOptions): HTMLElement {
  const input = el('input', {
    type: 'checkbox',
    checked: options.checked,
    disabled: options.disabled,
    focusKey: options.focusKey,
    onchange: (event) => options.onChange((event.target as HTMLInputElement).checked)
  })
  return el(
    'label',
    { className: 'check' },
    input,
    el('span', {}, el('span', { className: 'check-label' }, options.label), options.description ? el('span', { className: 'hint' }, options.description) : null)
  )
}

export function callout(tone: 'success' | 'danger' | 'warning' | 'neutral', title: string | null, ...children: Child[]): HTMLElement {
  return el('div', { className: `callout tone-${tone}` }, title ? el('strong', {}, title) : null, ...children)
}

export function badge(text: string, tone: 'neutral' | 'accent' | 'success' | 'warning' | 'danger' = 'neutral'): HTMLElement {
  return el('span', { className: `badge tone-${tone}` }, text)
}

export function labelChip(label: Label, title?: string): HTMLElement {
  const colors = labelChipColors(label.color)
  const chip = el('span', { className: `label-chip${colors ? '' : ' uncoloured'}`, title: title ?? label.name }, label.name)
  if (colors) {
    chip.style.setProperty('--c', colors.background)
    chip.style.setProperty('--ct', colors.text)
  }
  return chip
}

export function separator(): HTMLElement {
  return el('hr', { className: 'separator' })
}

export function skeleton(lines: number, label: string): HTMLElement {
  return el(
    'div',
    { className: 'skeleton', role: 'status', ariaLabel: label },
    ...Array.from({ length: lines }, () => el('span', { className: 'bone' }))
  )
}

export function emptyState(title: string, description?: string, ...children: Child[]): HTMLElement {
  return el('div', { className: 'empty' }, el('h2', {}, title), description ? el('p', { className: 'muted' }, description) : null, ...children)
}

export function relativeTime(at: number, short = false): HTMLElement {
  const seconds = Math.round((at - Date.now()) / 1000)
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 31_536_000],
    ['month', 2_592_000],
    ['day', 86_400],
    ['hour', 3_600],
    ['minute', 60]
  ]
  const [unit, size] = units.find(([, length]) => Math.abs(seconds) >= length) ?? ['second', 1]
  const text = new Intl.RelativeTimeFormat(orca.locale, { numeric: 'auto', style: short ? 'short' : 'long' }).format(Math.trunc(seconds / size), unit)
  return el('time', { className: 'muted', title: new Date(at).toLocaleString(orca.locale) }, text)
}

export function link(text: string, href: string, onclick?: (event: MouseEvent) => void): HTMLAnchorElement {
  return el(
    'a',
    {
      href,
      onclick: (event) => {
        event.preventDefault()
        if (onclick) onclick(event)
        else void orca.shell?.openExternal(href)
      }
    },
    text
  )
}
