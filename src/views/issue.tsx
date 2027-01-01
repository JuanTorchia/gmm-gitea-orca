import { Badge, Box, Button, Callout, Heading, Markdown, read, RelativeTime, Row, Separator, set, shell, Skeleton, Stack, Text, Textarea } from 'orca'
import { changeIssueState, comment, instanceById, issueBusy, issueNotice, keyOf, links, opened, openWorkspace, prepareStart, screen, sendComment } from '../state'

function Reply() {
  const target = read(opened)
  if (!target) return null
  const open = target.issue.state === 'open'
  return (
    <Stack gap="xs">
      <Textarea label="Comment" rows={3} value={read(comment)} onChange={(value) => set(comment, value)} onSubmit={() => void sendComment()} />
      <Row gap="xs">
        <Button size="sm" variant="outline" disabled={read(issueBusy) || read(comment).trim() === ''} onPress={sendComment}>
          Comment
        </Button>
        <Button size="sm" variant="ghost" disabled={read(issueBusy)} onPress={() => changeIssueState(open ? 'closed' : 'open')}>
          {open ? 'Close issue' : 'Reopen issue'}
        </Button>
      </Row>
    </Stack>
  )
}

export function IssueView() {
  const target = read(opened)
  if (!target) return null
  const { issue, detail, error, instanceId } = target
  const notice = read(issueNotice)
  const started = read(links)[keyOf(target)]
  return (
    <Stack gap="md">
      <Row>
        <Button size="sm" variant="ghost" onPress={() => set(screen, 'list')}>
          ← Issues
        </Button>
      </Row>
      <Stack gap="xs">
        <Text size="xs" muted>{`${issue.repo}#${issue.number}`}</Text>
        <Heading level={2}>{issue.title}</Heading>
        <Text size="xs" muted>
          {`Opened by ${issue.author} · ${issue.comments} ${issue.comments === 1 ? 'comment' : 'comments'} · updated `}
          <RelativeTime at={issue.updatedAt} />
        </Text>
        <Row gap="xs" wrap>
          <Badge tone={issue.state === 'open' ? 'success' : 'neutral'}>{issue.state === 'open' ? 'Open' : 'Closed'}</Badge>
          {issue.labels.map((name) => (
            <Badge key={name}>{name}</Badge>
          ))}
        </Row>
        {issue.milestone ? <Text size="xs" muted>{`Milestone: ${issue.milestone}`}</Text> : null}
        {issue.assignees.length > 0 ? <Text size="xs" muted>{`Assigned to ${issue.assignees.join(', ')}`}</Text> : null}
      </Stack>
      <Row gap="xs" wrap>
        {started ? (
          <Button icon="terminal" onPress={() => openWorkspace(keyOf(target))}>
            Open workspace
          </Button>
        ) : (
          <Button icon="play" disabled={!detail} onPress={prepareStart}>
            Start workspace
          </Button>
        )}
        <Button variant="outline" icon="open-external" onPress={() => shell.openExternal(issue.url)}>
          Open in browser
        </Button>
      </Row>
      {notice?.kind === 'workspace' && notice.tone === 'success' ? (
        <Callout tone="success" title="Workspace started">
          <Stack gap="xs">
            <Text>{notice.text}</Text>
            <Text>Open the workspace and make a commit. In Source Control, choose Publish Branch, then Create PR.</Text>
            <Text size="xs" muted>
              Orca must recognize and authenticate the Git provider separately. If Create PR is unavailable, continue from the original issue.
            </Text>
          </Stack>
        </Callout>
      ) : notice ? (
        <Callout tone={notice.tone}>{notice.text}</Callout>
      ) : null}
      {error ? (
        <Callout tone="danger" title="Could not load the issue">
          {error}
        </Callout>
      ) : null}
      {!detail && !error ? <Skeleton lines={5} label="Loading the description" /> : null}
      {detail ? (
        <Box minWidth={0}>{detail.body.trim() ? <Markdown content={detail.body} /> : <Text muted>No description.</Text>}</Box>
      ) : null}
      {detail && instanceById(instanceId)?.login ? (
        <Stack gap="md">
          <Separator />
          <Reply />
        </Stack>
      ) : null}
    </Stack>
  )
}
