// The Servers view: connected instances and the connect form.
import type { Header, Instance } from '../protocol'
import { CODEBERG, isInsecure, normalizeBaseUrl } from '../remote'
import { allowChanges, connect, disconnect, setState, showServers, state } from '../state'
import { button, callout, checkboxField, el, inputField, link, separator, type Child } from './dom'

/** The page that creates tokens, once the URL is one. */
function tokenPage(url: string): string | null {
  try {
    return `${normalizeBaseUrl(url)}/user/settings/applications`
  } catch {
    return null
  }
}

const CLOUDFLARE_ACCESS: Header[] = [
  { name: 'CF-Access-Client-Id', value: '' },
  { name: 'CF-Access-Client-Secret', value: '' }
]

function savedInstance(url: string): Instance | undefined {
  try {
    const base = normalizeBaseUrl(url)
    return state.instances?.find((instance) => instance.url === base)
  } catch {
    return undefined
  }
}

function accessHeaders(url: string): HTMLElement {
  const rows = state.headerRows
  const saved = savedInstance(url)?.headerNames ?? []
  const change = (index: number, part: Partial<Header>) => {
    if (!state.headerRows) return
    state.headerRows = state.headerRows.map((row, at) => (at === index ? { ...row, ...part } : row))
  }
  return el(
    'details',
    { className: 'card', detailsKey: 'access-headers' },
    el('summary', {}, 'Access headers'),
    el(
      'div',
      { className: 'stack tight' },
      el(
        'span',
        { className: 'hint' },
        'For servers behind a sign-in proxy. What Cloudflare Access or another proxy asks for. They go only to this server, and are kept in the system keyring like the token.'
      ),
      rows === null && saved.length > 0
        ? el(
            'div',
            { className: 'stack tight' },
            el('span', {}, `Saved: ${saved.join(', ')}`),
            el(
              'div',
              { className: 'row' },
              button('Replace', {
                size: 'xs',
                variant: 'outline',
                focusKey: 'headers-replace',
                onclick: () => setState('headerRows', saved.map((name) => ({ name, value: '' })))
              }),
              button('Remove', { size: 'xs', variant: 'ghost', focusKey: 'headers-remove', onclick: () => setState('headerRows', []) })
            )
          )
        : null,
      rows?.length === 0 && saved.length > 0
        ? el('span', { className: 'hint error' }, 'The saved headers are removed when you connect.')
        : null,
      ...(rows ?? []).map((row, index) =>
        el(
          'div',
          { className: 'stack tight' },
          el(
            'div',
            { className: 'row' },
            inputField({
              label: `Header ${index + 1}`,
              value: row.name,
              focusKey: `header-name:${index}`,
              onChange: (name) => change(index, { name })
            }),
            button(`Remove header ${index + 1}`, {
              size: 'xs',
              variant: 'ghost',
              title: `Remove header ${index + 1}`,
              focusKey: `header-remove:${index}`,
              onclick: () =>
                setState(
                  'headerRows',
                  state.headerRows?.filter((_, at) => at !== index) ?? null
                )
            })
          ),
          inputField({
            label: `Value ${index + 1}`,
            labelHidden: true,
            type: 'password',
            placeholder: 'Its value',
            value: row.value,
            focusKey: `header-value:${index}`,
            onChange: (value) => change(index, { value })
          })
        )
      ),
      rows !== null || saved.length === 0
        ? el(
            'div',
            { className: 'row wrap' },
            rows?.length
              ? null
              : button('Cloudflare Access', {
                  size: 'xs',
                  variant: 'outline',
                  focusKey: 'headers-cloudflare',
                  onclick: () => setState('headerRows', CLOUDFLARE_ACCESS)
                }),
            button('Add a header', {
              size: 'xs',
              variant: 'ghost',
              focusKey: 'headers-add',
              onclick: () => setState('headerRows', [...(state.headerRows ?? []), { name: '', value: '' }])
            })
          )
        : null
    )
  )
}

function serverBlock(instance: Instance): HTMLElement {
  const confirming = state.confirmingDisconnect === instance.id
  const builtIn = instance.url === CODEBERG.url && !instance.login
  const parts: Child[] = [
    el(
      'div',
      { className: 'row between wrap' },
      el(
        'div',
        { className: 'stack tight' },
        el('strong', {}, instance.label),
        el('span', { className: 'hint' }, instance.login ? `Signed in as ${instance.login}` : 'Public repositories only')
      ),
      confirming
        ? null
        : el(
            'div',
            { className: 'row' },
            instance.login
              ? null
              : button('Add a token', { size: 'xs', variant: 'outline', onclick: () => showServers(instance.url) }),
            builtIn
              ? null
              : button('Disconnect', { size: 'xs', variant: 'ghost', onclick: () => setState('confirmingDisconnect', instance.id) })
          )
    )
  ]
  if (instance.login) {
    parts.push(
      checkboxField({
        label: 'Allow changes from this panel',
        description: 'Create issues, and run CI again or cancel it. The token must be able to write to issues and repositories.',
        checked: instance.allowChanges === true,
        onChange: (allow) => void allowChanges(instance.id, allow)
      })
    )
  }
  if (confirming) {
    parts.push(
      el(
        'div',
        { className: 'row wrap' },
        el('span', {}, instance.login ? 'Delete its token from Orca?' : 'Remove this server?'),
        button('Disconnect', { size: 'xs', variant: 'outline', className: 'danger', onclick: () => void disconnect(instance.id) }),
        button('Keep', { size: 'xs', variant: 'ghost', onclick: () => setState('confirmingDisconnect', null) })
      )
    )
  }
  return el('div', { className: 'stack tight' }, ...parts)
}

export function ServersView(): HTMLElement {
  const url = state.serverUrl
  const saved = savedInstance(url)
  const connectButton = button(state.connecting ? 'Connecting…' : 'Connect', {
    variant: 'primary',
    focusKey: 'connect',
    disabled: state.connecting || url.trim() === '',
    onclick: () => void connect()
  })
  const warningSlot = el('div')
  const linkSlot = el('div')
  const tokenField = inputField({
    label: 'Access token',
    type: 'password',
    placeholder: saved?.login ? 'Saved. Leave it empty to keep it' : 'Optional for public repositories',
    value: state.token,
    focusKey: 'token',
    onChange: (value) => setState('token', value, false),
    onSubmit: () => void connect()
  })
  const tokenInput = tokenField.querySelector('input')
  const updateUrlHints = (value: string) => {
    warningSlot.replaceChildren(
      ...(isInsecure(value)
        ? [el('span', { className: 'hint error' }, 'With http:// the token and the access headers travel unencrypted. Use it only on a network you trust.')]
        : [])
    )
    const page = tokenPage(value)
    linkSlot.replaceChildren(...(page ? [link('Create a token', page)] : []))
    const saved = savedInstance(value)
    if (tokenInput) tokenInput.placeholder = saved?.login ? 'Saved. Leave it empty to keep it' : 'Optional for public repositories'
  }
  updateUrlHints(url)
  return el(
    'div',
    { className: 'stack' },
    el('div', { className: 'row' }, button('← Back', { size: 'sm', variant: 'ghost', focusKey: 'back', onclick: () => setState('screen', 'list') })),
    el('h2', {}, 'Servers'),
    ...(state.instances ?? []).map((instance) => serverBlock(instance)),
    separator(),
    el('h3', {}, 'Connect a server'),
    inputField({
      label: 'Server URL',
      placeholder: 'https://git.example.com',
      value: url,
      focusKey: 'server-url',
      onChange: (value) => {
        setState('serverUrl', value, false)
        connectButton.disabled = state.connecting || value.trim() === ''
        updateUrlHints(value)
      }
    }),
    warningSlot,
    el(
      'div',
      { className: 'stack tight' },
      tokenField,
      el(
        'span',
        { className: 'hint' },
        "Permissions: issue (read and write), repository (read), user (read). Add organization (read) to filter by an organization's labels. Leave it empty to read public repositories only."
      ),
      linkSlot
    ),
    accessHeaders(url),
    state.connectError ? callout('danger', 'Not connected', state.connectError) : null,
    el('div', { className: 'row' }, connectButton)
  )
}
