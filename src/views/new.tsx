import { Button, Callout, Heading, Input, read, Row, set, Stack, Text, Textarea } from 'orca'
import { createIssue, draftBusy, draftError, draftFor, draftRepo, instanceById, screen, updateDraft } from '../state'

export function NewIssueView() {
  const ref = read(draftRepo)
  const error = read(draftError)
  const busy = read(draftBusy)
  if (!ref) return null
  const { title, body } = draftFor(ref)
  return (
    <Stack gap="md">
      <Stack gap="xs">
        <Heading level={2}>New issue</Heading>
        <Text size="xs" muted>
          {`${ref.fullName} · ${instanceById(ref.instanceId)?.label ?? 'not connected'}`}
        </Text>
      </Stack>
      <Input label="Title" value={title} maxLength={255} onChange={(value) => updateDraft(ref, { title: value })} />
      <Textarea label="Description" placeholder="Markdown" rows={8} value={body} onChange={(value) => updateDraft(ref, { body: value })} onSubmit={() => void createIssue()} />
      {error ? (
        <Callout tone="danger" title="The issue was not created">
          {error}
        </Callout>
      ) : null}
      <Row gap="xs">
        <Button icon="add" disabled={busy || title.trim() === ''} onPress={createIssue}>
          {busy ? 'Creating…' : 'Create issue'}
        </Button>
        <Button variant="ghost" disabled={busy} onPress={() => set(screen, 'list')}>
          Cancel
        </Button>
      </Row>
    </Stack>
  )
}
