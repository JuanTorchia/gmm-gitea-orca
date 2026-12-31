// The Start workspace / Start agent view.
import { setState, startWorkspace, state, updateStart } from '../state'
import { button, callout, el, inputField, selectField, skeleton, textareaField } from './dom'

/** Orca's names for the agents it launches, and no agent at all. */
const AGENTS = [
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
  { value: 'hermes', label: 'Hermes' },
  { value: 'none', label: 'No agent' }
]

export function StartView(): HTMLElement {
  const form = state.startForm
  if (!form) return el('div')
  const { projects } = form
  const withAgent = state.agent !== 'none'
  const here = form.useHere && form.here !== null
  const ready = here ? withAgent : form.projectId !== null && form.name.trim() !== ''
  const base = form.branch && projects?.find((project) => project.id === form.projectId)?.remote ? form.branch : null
  const startButton = button(form.busy ? 'Starting…' : 'Start', {
    variant: 'primary',
    focusKey: 'start-submit',
    disabled: form.busy || !ready,
    onclick: () => void startWorkspace()
  })
  const parts: HTMLElement[] = [
    el(
      'div',
      { className: 'stack tight' },
      el('h2', {}, here ? 'Start agent' : 'Start workspace'),
      el('span', { className: 'hint' }, form.subject)
    )
  ]
  if (form.here) {
    const radio = (value: 'here' | 'new', label: string, description?: string): HTMLElement =>
      el(
        'label',
        { className: 'check' },
        el('input', {
          type: 'radio',
          name: 'where',
          focusKey: `where:${value}`,
          checked: here ? value === 'here' : value === 'new',
          onchange: () => updateStart({ useHere: value === 'here' })
        }),
        el('span', {}, el('span', { className: 'check-label' }, label), description ? el('span', { className: 'hint' }, description) : null)
      )
    parts.push(
      el(
        'div',
        { className: 'stack tight' },
        el('span', { className: 'hint' }, 'Where'),
        radio('here', 'In this workspace', `It is already on ${form.branch}.`),
        radio('new', 'In a new workspace')
      )
    )
  }
  if (!here) {
    parts.push(
      projects
        ? el(
            'div',
            { className: 'stack tight' },
            selectField({
              label: 'Project',
              placeholder: 'Choose a project',
              value: form.projectId ?? undefined,
              focusKey: 'start-project',
              options: projects.slice(0, 500).map((project) => ({ value: project.id, label: project.name })),
              onChange: (projectId) => updateStart({ projectId })
            }),
            form.error === null && !projects.some((project) => project.remote !== null)
              ? el(
                  'div',
                  { className: 'stack tight' },
                  el('span', { className: 'hint error' }, `No project in Orca has ${form.fullName} as a remote. Add it to Orca, or choose another project.`),
                  el(
                    'span',
                    { className: 'hint' },
                    "Orca does not show plugins the projects on WSL hosts or paired servers. If yours is on one, create the workspace from Orca's sidebar."
                  )
                )
              : null
          )
        : skeleton(2, 'Looking for the project')
    )
    parts.push(
      inputField({
        label: 'Workspace name',
        value: form.name,
        maxLength: 80,
        focusKey: 'start-name',
        onChange: (name) => {
          updateStart({ name }, false)
          startButton.disabled = form.busy || !(form.projectId !== null && name.trim() !== '')
        }
      })
    )
    if (base) parts.push(el('span', { className: 'hint' }, `Starts from ${base}.`))
  }
  parts.push(
    selectField({
      label: 'Agent',
      placeholder: 'Choose an agent',
      value: here && !withAgent ? undefined : state.agent,
      focusKey: 'start-agent',
      options: here ? AGENTS.filter((entry) => entry.value !== 'none') : AGENTS,
      onChange: (value) => setState('agent', value)
    })
  )
  if (withAgent) {
    parts.push(
      el(
        'div',
        { className: 'stack tight' },
        textareaField({
          label: 'Prompt',
          rows: 10,
          value: form.prompt,
          focusKey: 'start-prompt',
          onChange: (prompt) => updateStart({ prompt }, false)
        }),
        el(
          'span',
          { className: 'hint' },
          `The agent starts with this text. Read it first: ${form.back === 'run' ? 'the logs in it come from code others may have pushed.' : 'anyone who can open issues wrote part of it.'}`
        )
      )
    )
  }
  if (form.error) parts.push(callout('danger', here ? 'The agent did not start' : 'The workspace did not start', form.error))
  parts.push(
    el(
      'div',
      { className: 'row' },
      startButton,
      button('Cancel', { variant: 'ghost', focusKey: 'start-cancel', disabled: form.busy, onclick: () => setState('screen', form.back) })
    )
  )
  return el('div', { className: 'stack' }, ...parts)
}
