import { Button, Callout, Card, CodeView, Heading, IconButton, read, RelativeTime, Row, set, shell, Skeleton, Stack, Text } from 'orca'
import type { Job, JobList } from '../protocol'
import { cancelRun, keyOfRun, openedLog, openedRun, prepareFix, refreshRun, rerun, runBusy, runNotice, toggleLog } from '../runs'
import { instanceById, links, openWorkspace, screen } from '../state'
import { refOf } from './actions'
import { StatusBadge } from './status'

const isActive = (status: Job['status']): boolean => status === 'running' || status === 'waiting'

function Log({ jobId }: { jobId: number }) {
  const state = read(openedLog)
  if (state?.jobId !== jobId) return null
  if (state.error) return <Callout tone="danger">{state.error}</Callout>
  if (!state.log) return <Skeleton lines={4} label="Loading the log" />
  const { text, cut, step } = state.log
  return (
    <Stack gap="xs">
      {text ? <CodeView code={text} label="Log" wrap maxHeight="md" /> : <Text size="xs" muted>The log is empty.</Text>}
      <Text size="xs" muted>
        {`${cut ? 'The end of the log' : 'The log'} of ${step ? `the step ${step}` : 'the job'}. What looks like a secret is masked.`}
      </Text>
    </Stack>
  )
}

function JobCard({ job, list, canChange }: { job: Job; list: JobList; canChange: boolean }) {
  const { logs, rerun: canRerun } = list.features
  const started = job.status !== 'waiting' && job.status !== 'skipped'
  const again = canRerun && canChange && job.status === 'failure' && !isActive(list.run.status)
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
        {(logs && started) || again ? (
          <Row gap="xs">
            {logs && started ? (
              <Button size="xs" variant="outline" icon="file-text" tooltip={`The log of ${job.name}`} onPress={() => toggleLog(job.id)}>
                {read(openedLog)?.jobId === job.id ? 'Hide log' : 'Show log'}
              </Button>
            ) : null}
            {again ? (
              <Button size="xs" variant="ghost" icon="refresh" tooltip={`Run ${job.name} again`} disabled={read(runBusy)} onPress={() => rerun(job.id)}>
                Run this job again
              </Button>
            ) : null}
          </Row>
        ) : null}
        <Log jobId={job.id} />
      </Stack>
    </Card>
  )
}

/** What this server's version does not offer, so a missing button is not a mystery. */
function Missing({ list }: { list: JobList }) {
  const { jobs, features, partial, server } = list
  const lacks = [
    features.logs ? null : 'logs',
    features.cancel ? null : 'cancel',
    features.rerun ? null : 'run again'
  ].filter((name) => name !== null)
  if (lacks.length === 0) return null
  return (
    <Text size="xs" muted>
      {partial ? (jobs.length === 0 ? 'No job of this run has started, or it is too old to list. ' : 'Jobs that have not started are not listed. ') : ''}
      {`The API of ${server} has no ${lacks.join(', ')}. ${server.startsWith('Forgejo') ? 'Forgejo 17 does.' : 'Gitea 28 does.'}`}
    </Text>
  )
}

export function RunView() {
  const target = read(openedRun)
  if (!target) return null
  const { run, jobs, error, fullName, instanceId } = target
  const notice = read(runNotice)
  const instance = instanceById(instanceId)
  const canChange = instance?.allowChanges === true
  const active = isActive(run.status)
  const started = read(links)[keyOfRun(target)]
  const change = jobs && (active ? jobs.features.cancel : jobs.features.rerun)
  return (
    <Stack gap="md">
      <Row justify="between">
        <Button size="sm" variant="ghost" onPress={() => set(screen, 'list')}>
          ← Actions
        </Button>
        <IconButton icon="refresh" label="Refresh" size="sm" variant="ghost" onPress={refreshRun} />
      </Row>
      <Stack gap="xs">
        <Text size="xs" muted>{`${fullName} · ${run.workflow} #${run.number}`}</Text>
        <Heading level={2}>{run.title || run.workflow}</Heading>
        <Row gap="xs" wrap>
          <StatusBadge status={run.status} />
          <Text size="xs" muted>
            {`${refOf(run)} · ${run.sha.slice(0, 8)} · ${run.event}`}
            {run.startedAt ? ' · ' : ''}
            {run.startedAt ? <RelativeTime at={run.startedAt} muted /> : null}
          </Text>
        </Row>
      </Stack>
      <Row gap="xs" wrap>
        {started ? (
          <Button icon="terminal" onPress={() => openWorkspace(keyOfRun(target))}>
            Open workspace
          </Button>
        ) : run.status === 'failure' ? (
          <Button icon="agent" disabled={read(runBusy)} onPress={prepareFix}>
            Fix with an agent
          </Button>
        ) : null}
        {change && canChange ? (
          active ? (
            <Button variant="outline" tone="danger" icon="stop" disabled={read(runBusy)} onPress={cancelRun}>
              Cancel run
            </Button>
          ) : (
            <Button variant="outline" icon="refresh" disabled={read(runBusy)} onPress={() => rerun(null)}>
              Run again
            </Button>
          )
        ) : null}
        <Button variant="outline" icon="open-external" onPress={() => shell.openExternal(run.url)}>
          Open in browser
        </Button>
      </Row>
      {change && !canChange && instance?.login ? (
        <Text size="xs" muted>{`To ${active ? 'cancel it' : 'run it again'} from here, allow changes for ${instance.label} under Servers.`}</Text>
      ) : null}
      {notice ? <Callout tone={notice.tone}>{notice.text}</Callout> : null}
      {error ? (
        <Callout tone="danger" title="Could not load the run">
          {error}
        </Callout>
      ) : null}
      {!jobs && !error ? <Skeleton lines={4} label="Loading the jobs" /> : null}
      {jobs?.jobs.map((job) => <JobCard key={String(job.id)} job={job} list={jobs} canChange={canChange} />)}
      {jobs ? <Missing list={jobs} /> : null}
    </Stack>
  )
}
