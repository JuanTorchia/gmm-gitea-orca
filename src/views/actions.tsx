import { Box, Button, Callout, Checkbox, EmptyState, List, ListItem, read, RelativeTime, Row, Separator, set, shell, Skeleton, Stack, Text } from 'orca'
import type { Run } from '../protocol'
import { failedOnly, loadMoreRuns, mirrors, openRun, reloadRuns, runListing, runners, setWatch, thisBranchOnly, watchError, watches } from '../runs'
import { focusedBranch, repo } from '../state'
import { RepoScreen } from './list'
import { StatusBadge } from './status'

export const refOf = (run: Run): string => (run.pull ? `pull request #${run.pull}` : (run.branch ?? run.sha.slice(0, 8)))

function RunRow({ run }: { run: Run }) {
  return (
    <ListItem onPress={() => openRun(run)}>
      <Box gap="xs" width="100%" minWidth={0}>
        <Text size="sm" weight="medium">
          {run.title || run.workflow}
        </Text>
        <Row gap="xs" wrap>
          <StatusBadge status={run.status} />
          <Text size="xs" muted>
            {`${run.workflow} #${run.number} · ${refOf(run)}`}
            {run.startedAt ? ' · ' : ''}
            {run.startedAt ? <RelativeTime at={run.startedAt} format="short" muted /> : null}
          </Text>
        </Row>
      </Box>
    </ListItem>
  )
}

function Runners() {
  const all = read(runners)
  if (all.length === 0) return null
  const offline = all.filter((runner) => runner.status === 'offline')
  return (
    <Text size="xs" muted={offline.length < all.length} tone={offline.length === all.length ? 'warning' : undefined}>
      {offline.length === all.length
        ? 'No runner is online, so new jobs will wait.'
        : `Runners: ${all.map((runner) => `${runner.name} (${runner.status})`).join(', ')}`}
    </Text>
  )
}

function Mirrors() {
  return read(mirrors).map((mirror, at) =>
    mirror.error ? (
      <Callout key={String(at)} tone="danger" title={`The mirror to ${mirror.target} is failing`}>
        <Stack gap="xs">
          <Text size="xs">{mirror.error}</Text>
          {mirror.syncedAt ? (
            <Text size="xs" muted>
              Last try <RelativeTime at={mirror.syncedAt} muted />
            </Text>
          ) : null}
        </Stack>
      </Callout>
    ) : (
      <Text key={String(at)} size="xs" muted>
        {`Mirror to ${mirror.target}: `}
        {mirror.syncedAt ? 'synced ' : 'not synced yet'}
        {mirror.syncedAt ? <RelativeTime at={mirror.syncedAt} muted /> : null}
      </Text>
    )
  )
}

function Watch() {
  const ref = read(repo)
  const error = read(watchError)
  if (!ref) return null
  return (
    <Stack gap="xs">
      <Checkbox
        label="Notify me about this repository"
        description="When CI or a mirror fails, and when it works again. Checked every minute while Orca is open."
        checked={read(watches).some((watch) => watch.instanceId === ref.instanceId && watch.fullName === ref.fullName)}
        onChange={(on) => void setWatch(ref, on)}
      />
      {error ? <Text size="xs" tone="danger">{error}</Text> : null}
    </Stack>
  )
}

function Filters({ branch }: { branch: string | null }) {
  const only = read(thisBranchOnly)
  const choose = (value: boolean) => {
    set(thisBranchOnly, value)
    void reloadRuns()
  }
  return (
    <Box direction="row" align="center" gap="sm" wrap>
      {branch ? (
        <Row gap="xs">
          <Button size="xs" variant={only ? 'outline' : 'ghost'} icon={only ? 'check' : undefined} tooltip={branch} onPress={() => choose(true)}>
            This branch
          </Button>
          <Button size="xs" variant={only ? 'ghost' : 'outline'} icon={only ? undefined : 'check'} onPress={() => choose(false)}>
            All branches
          </Button>
        </Row>
      ) : null}
      <Checkbox
        label="Failed only"
        checked={read(failedOnly)}
        onChange={(checked) => {
          set(failedOnly, checked)
          void reloadRuns()
        }}
      />
    </Box>
  )
}

function Runs({ branch }: { branch: string | null }) {
  const { runs, pull, nextPage, loading, error } = read(runListing)
  const onBranch = branch !== null && read(thisBranchOnly)
  return (
    <Stack gap="sm">
      {pull ? (
        <Row gap="xs">
          <Button size="xs" variant="ghost" icon="open-external" onPress={() => shell.openExternal(pull.url)}>
            {`Pull request #${pull.number}: ${pull.title}`}
          </Button>
        </Row>
      ) : null}
      {error ? (
        <Callout tone="danger" title="Could not load the runs">
          <Stack gap="xs">
            <Text size="sm">{error}</Text>
            <Row>
              <Button size="xs" variant="outline" onPress={reloadRuns}>
                Try again
              </Button>
            </Row>
          </Stack>
        </Callout>
      ) : null}
      {loading && runs.length === 0 ? <Skeleton lines={6} label="Loading runs" /> : null}
      {!loading && !error && runs.length === 0 ? (
        <EmptyState
          icon="activity"
          title={read(failedOnly) ? 'No failed runs' : 'No runs'}
          description={onBranch ? `Nothing on ${branch} or its open pull request.` : undefined}
        />
      ) : null}
      {runs.length > 0 ? (
        <List label="Runs">
          {runs.map((run) => (
            <RunRow key={String(run.id)} run={run} />
          ))}
        </List>
      ) : null}
      {nextPage ? (
        <Row>
          <Button size="sm" variant="outline" disabled={loading} onPress={loadMoreRuns}>
            {loading ? 'Loading…' : 'Load more'}
          </Button>
        </Row>
      ) : null}
    </Stack>
  )
}

export function ActionsView() {
  const branch = focusedBranch()
  return (
    <RepoScreen>
      <Filters branch={branch} />
      <Runners />
      <Mirrors />
      <Runs branch={branch} />
      <Separator />
      <Watch />
    </RepoScreen>
  )
}
