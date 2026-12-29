import { Button, Callout, Card, Heading, read, RelativeTime, Row, set, shell, Skeleton, Stack, Text } from 'orca'
import type { Job } from '../protocol'
import { openedRun } from '../runs'
import { screen } from '../state'
import { refOf } from './actions'
import { StatusBadge } from './status'

function JobCard({ job }: { job: Job }) {
  return (
    <Card>
      <Stack gap="xs">
        <Row gap="xs" justify="between" wrap>
          <Text size="sm" weight="medium">
            {job.name}
          </Text>
          <StatusBadge status={job.status} />
        </Row>
        {job.steps.map((step) => (
          <Row key={String(step.number)} gap="xs" justify="between">
            <Text size="xs" tone={step.status === 'failure' ? 'danger' : undefined} muted={step.status !== 'failure'}>
              {step.name}
            </Text>
            {step.status === 'failure' ? <StatusBadge status={step.status} /> : null}
          </Row>
        ))}
      </Stack>
    </Card>
  )
}

export function RunView() {
  const target = read(openedRun)
  if (!target) return null
  const { run, jobs, error, fullName } = target
  return (
    <Stack gap="md">
      <Row>
        <Button size="sm" variant="ghost" onPress={() => set(screen, 'list')}>
          ← Actions
        </Button>
      </Row>
      <Stack gap="xs">
        <Text size="xs" muted>{`${fullName} · ${run.workflow} #${run.number}`}</Text>
        <Heading level={2}>{run.title || run.workflow}</Heading>
        <Row gap="xs" wrap>
          <StatusBadge status={run.status} />
          <Text size="xs" muted>
            {`${refOf(run)} · ${run.sha.slice(0, 8)} · ${run.event}`}
            {run.startedAt ? ' · ' : ''}
            {run.startedAt ? <RelativeTime at={run.startedAt} /> : null}
          </Text>
        </Row>
      </Stack>
      <Row gap="xs" wrap>
        <Button variant="outline" icon="open-external" onPress={() => shell.openExternal(run.url)}>
          Open in browser
        </Button>
      </Row>
      {error ? (
        <Callout tone="danger" title="Could not load the jobs">
          {error}
        </Callout>
      ) : null}
      {!jobs && !error ? <Skeleton lines={4} label="Loading the jobs" /> : null}
      {jobs?.jobs.map((job) => <JobCard key={String(job.id)} job={job} />)}
      {jobs?.partial ? (
        <Text size="xs" muted>
          {jobs.jobs.length === 0 ? 'No job of this run has started, or it is too old to list. ' : 'Jobs that have not started are not listed. '}
          {`${jobs.server} does not offer more; Forgejo 16 and Gitea 1.25 do.`}
        </Text>
      ) : null}
    </Stack>
  )
}
