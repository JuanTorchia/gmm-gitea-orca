import { Button, Callout, Heading, Input, read, Row, set, Stack, Text, Textarea } from 'orca'
import { createIssue, draftBody, draftBusy, draftError, draftTitle, repo, screen } from '../state'

export function NewIssueView() {
  const ref = read(repo)
  const error = read(draftError)
  const busy = read(draftBusy)
  if (!ref) return null
  return (
    <Stack gap="md">
      <Stack gap="xs">
        <Heading level={2}>New issue</Heading>
        <Text size="xs" muted>
          {ref.fullName}
        </Text>
      </Stack>
      <Input label="Title" value={read(draftTitle)} maxLength={255} onChange={(value) => set(draftTitle, value)} />
      <Textarea label="Description" placeholder="Markdown" rows={8} value={read(draftBody)} onChange={(value) => set(draftBody, value)} onSubmit={() => void createIssue()} />
      {error ? (
        <Callout tone="danger" title="The issue was not created">
          {error}
        </Callout>
      ) : null}
      <Row gap="xs">
        <Button icon="add" disabled={busy || read(draftTitle).trim() === ''} onPress={createIssue}>
          {busy ? 'Creating…' : 'Create issue'}
        </Button>
        <Button variant="ghost" disabled={busy} onPress={() => set(screen, 'list')}>
          Cancel
        </Button>
      </Row>
    </Stack>
  )
}
