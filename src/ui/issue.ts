// The issue detail and new-issue views.
import {
  changeIssueState,
  createIssue,
  draftFor,
  instanceById,
  keyOf,
  openWorkspace,
  prepareStart,
  sendComment,
  setState,
  state,
  updateDraft
} from '../state'
import { badge, button, callout, el, inputField, labelChip, relativeTime, separator, skeleton, textareaField } from './dom'
import { markdown } from './markdown'

function reply(): HTMLElement {
  const target = state.opened
  if (!target) return el('div')
  const open = target.issue.state === 'open'
  const submit = button('Comment', {
    size: 'sm',
    variant: 'outline',
    focusKey: 'comment-submit',
    disabled: state.issueBusy || state.comment.trim() === '',
    onclick: () => void sendComment()
  })
  return el(
    'div',
    { className: 'stack tight' },
    textareaField({
      label: 'Comment',
      rows: 3,
      value: state.comment,
      focusKey: 'comment',
      onChange: (value) => {
        setState('comment', value, false)
        submit.disabled = state.issueBusy || value.trim() === ''
      },
      onSubmit: () => void sendComment()
    }),
    el(
      'div',
      { className: 'row' },
      submit,
      button(open ? 'Close issue' : 'Reopen issue', {
        size: 'sm',
        variant: 'ghost',
        focusKey: 'issue-state',
        disabled: state.issueBusy,
        onclick: () => void changeIssueState(open ? 'closed' : 'open')
      })
    )
  )
}

export function IssueView(): HTMLElement {
  const target = state.opened
  if (!target) return el('div')
  const { issue, detail, error, instanceId } = target
  const notice = state.issueNotice
  const started = state.links[keyOf(target)]
  const parts = [
    el('div', { className: 'row' }, button('← Issues', { size: 'sm', variant: 'ghost', focusKey: 'back', onclick: () => setState('screen', 'list') })),
    el(
      'div',
      { className: 'stack tight' },
      el('span', { className: 'hint' }, `${issue.repo}#${issue.number}`),
      el('h2', {}, issue.title),
      el(
        'span',
        { className: 'hint' },
        `Opened by ${issue.author} · ${issue.comments} ${issue.comments === 1 ? 'comment' : 'comments'} · updated `,
        relativeTime(issue.updatedAt)
      ),
      el(
        'div',
        { className: 'chips' },
        badge(issue.state === 'open' ? 'Open' : 'Closed', issue.state === 'open' ? 'success' : 'neutral'),
        ...issue.labels.map((label) => labelChip(label))
      ),
      issue.milestone ? el('span', { className: 'hint' }, `Milestone: ${issue.milestone}`) : null,
      issue.assignees.length > 0 ? el('span', { className: 'hint' }, `Assigned to ${issue.assignees.join(', ')}`) : null
    ),
    el(
      'div',
      { className: 'row wrap' },
      started
        ? button('Open workspace', { variant: 'primary', focusKey: 'open-workspace', onclick: () => void openWorkspace(keyOf(target)) })
        : button('Start workspace', { variant: 'primary', focusKey: 'start-workspace', disabled: !detail, onclick: () => void prepareStart() }),
      button('Open in browser', { variant: 'outline', focusKey: 'open-browser', onclick: () => void orca.shell?.openExternal(issue.url) })
    ),
    notice ? callout(notice.tone, null, notice.text) : null,
    error ? callout('danger', 'Could not load the issue', error) : null,
    !detail && !error ? skeleton(5, 'Loading the description') : null,
    detail
      ? detail.body.trim()
        ? markdown(detail.body)
        : el('p', { className: 'muted' }, 'No description.')
      : null,
    detail && instanceById(instanceId)?.login ? el('div', { className: 'stack' }, separator(), reply()) : null
  ]
  return el('div', { className: 'stack' }, ...parts)
}

export function NewIssueView(): HTMLElement {
  const ref = state.draftRepo
  if (!ref) return el('div')
  const { title, body } = draftFor(ref)
  const create = button(state.draftBusy ? 'Creating…' : 'Create issue', {
    variant: 'primary',
    focusKey: 'draft-create',
    disabled: state.draftBusy || title.trim() === '',
    onclick: () => void createIssue()
  })
  return el(
    'div',
    { className: 'stack' },
    el(
      'div',
      { className: 'stack tight' },
      el('h2', {}, 'New issue'),
      el('span', { className: 'hint' }, `${ref.fullName} · ${instanceById(ref.instanceId)?.label ?? 'not connected'}`)
    ),
    inputField({
      label: 'Title',
      value: title,
      maxLength: 255,
      focusKey: 'draft-title',
      onChange: (value) => {
        updateDraft(ref, { title: value }, false)
        create.disabled = state.draftBusy || value.trim() === ''
      }
    }),
    textareaField({
      label: 'Description',
      placeholder: 'Markdown',
      rows: 8,
      value: body,
      focusKey: 'draft-body',
      onChange: (value) => updateDraft(ref, { body: value }, false),
      onSubmit: () => void createIssue()
    }),
    state.draftError ? callout('danger', 'The issue was not created', state.draftError) : null,
    el(
      'div',
      { className: 'row' },
      create,
      button('Cancel', { variant: 'ghost', focusKey: 'draft-cancel', disabled: state.draftBusy, onclick: () => setState('screen', 'list') })
    )
  )
}
