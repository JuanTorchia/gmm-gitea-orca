import { Badge, Box, Button, Callout, Checkbox, EmptyState, IconButton, Input, List, ListItem, type OrcaNode, read, RelativeTime, Row, Select, set, Skeleton, Stack, Text } from 'orca'
import { type Issue, issueKey, type RepoLookup, type Scope } from '../protocol'
import { isOtherForge } from '../remote'
import {
  assignedToMe,
  chooseRepo,
  clearFilters,
  excludedLabels,
  facets,
  filtersOpen,
  instanceById,
  issueState,
  labels,
  links,
  listedInstanceId,
  listing,
  loadMore,
  lookup,
  lookupError,
  milestone,
  mineInstance,
  mineInstanceId,
  newIssue,
  openIssue,
  reload,
  repo,
  scope,
  search,
  showServers,
  signedIn,
  toggleExcludedLabel,
  toggleLabel
} from '../state'

const SCOPES: { value: Scope; label: string }[] = [
  { value: 'assigned', label: 'Assigned to me' },
  { value: 'created', label: 'Created by me' },
  { value: 'mentioned', label: 'Mentioning me' }
]
const ANY_MILESTONE = '\uE000'
/** A row has room for this many labels; the issue shows them all. */
const ROW_LABELS = 3

function SearchRow({ filters }: { filters?: boolean }) {
  return (
    <Box direction="row" gap="xs" align="center">
      <Box grow minWidth={0}>
        <Input
          label="Search issues"
          labelHidden
          type="search"
          placeholder="Search, then Enter"
          value={read(search)}
          onChange={(value) => set(search, value)}
          onSubmit={() => void reload()}
        />
      </Box>
      {filters ? (
        <IconButton
          icon="filter"
          label={read(filtersOpen) ? 'Hide filters' : 'Filter by label or milestone'}
          size="sm"
          variant={read(filtersOpen) ? 'outline' : 'ghost'}
          onPress={() => set(filtersOpen, !read(filtersOpen))}
        />
      ) : null}
    </Box>
  )
}

function StateButtons() {
  return (
    <Row gap="xs">
      {(['open', 'closed'] as const).map((state) => (
        <Button
          key={state}
          size="xs"
          variant={read(issueState) === state ? 'outline' : 'ghost'}
          icon={read(issueState) === state ? 'check' : undefined}
          onPress={() => {
            set(issueState, state)
            void reload()
          }}
        >
          {state === 'open' ? 'Open' : 'Closed'}
        </Button>
      ))}
    </Row>
  )
}

function Filters() {
  const { labels: allLabels, milestones } = read(facets)
  const chosen = read(labels)
  const excluded = read(excludedLabels)
  const availableLabels = allLabels.filter((name) => !chosen.includes(name) && !excluded.includes(name))
  const noneLeft = allLabels.length > 0 && availableLabels.length === 0
  const chosenMilestone = read(milestone)
  const milestoneOptions = [
    ...(chosenMilestone ? [{ value: ANY_MILESTONE, label: 'Any milestone' }] : []),
    ...milestones.slice(0, chosenMilestone ? 499 : 500).map((title) => ({ value: title, label: title }))
  ]
  return (
    <Stack gap="xs">
      <Select
        label="Label"
        placeholder={allLabels.length === 0 ? 'No labels' : noneLeft ? 'No labels left' : chosen.length > 0 ? 'Add a label' : 'Any label'}
        disabled={availableLabels.length === 0}
        options={availableLabels.slice(0, 500).map((name) => ({ value: name, label: name }))}
        onChange={(name) => toggleLabel(name)}
      />
      <Select
        label="Exclude label"
        placeholder={allLabels.length === 0 ? 'No labels' : noneLeft ? 'No labels left' : excluded.length > 0 ? 'Exclude another label' : 'No exclusion'}
        disabled={availableLabels.length === 0}
        options={availableLabels.slice(0, 500).map((name) => ({ value: name, label: name }))}
        onChange={(name) => toggleExcludedLabel(name)}
      />
      <Select
        label="Milestone"
        placeholder={milestones.length === 0 ? 'No milestones' : 'Any milestone'}
        value={chosenMilestone ?? undefined}
        disabled={milestones.length === 0}
        options={milestoneOptions}
        onChange={(title) => {
          set(milestone, title === ANY_MILESTONE ? null : title)
          void reload()
        }}
      />
    </Stack>
  )
}

/** Stays in view while the filters are folded, so a filtered list never looks like a full one. */
function ActiveFilters() {
  const chosen = read(labels)
  const excluded = read(excludedLabels)
  const chosenMilestone = read(milestone)
  if (chosen.length === 0 && excluded.length === 0 && !chosenMilestone) return null
  return (
    <Row gap="xs" wrap>
      {chosen.map((name) => (
        <Button key={`label:${name}`} size="xs" variant="outline" icon="close" tooltip={`Remove the label ${name}`} onPress={() => toggleLabel(name)}>
          {name}
        </Button>
      ))}
      {excluded.map((name) => (
        <Button key={`excluded:${name}`} size="xs" variant="outline" icon="close" tooltip={`Stop excluding the label ${name}`} onPress={() => toggleExcludedLabel(name)}>
          {`Exclude ${name}`}
        </Button>
      ))}
      {chosenMilestone ? (
        <Button
          key="milestone"
          size="xs"
          variant="outline"
          icon="close"
          tooltip={`Remove the milestone ${chosenMilestone}`}
          onPress={() => {
            set(milestone, null)
            void reload()
          }}
        >
          {chosenMilestone}
        </Button>
      ) : null}
    </Row>
  )
}

function IssueRow({ issue, instanceId, showRepo }: { issue: Issue; instanceId: string; showRepo: boolean }) {
  const started = read(links)[issueKey(instanceId, issue)]
  const facts = [
    `${showRepo ? issue.repo : ''}#${issue.number}`,
    issue.milestone,
    issue.comments > 0 ? `${issue.comments} ${issue.comments === 1 ? 'comment' : 'comments'}` : null
  ].filter((fact) => fact)
  const hidden = issue.labels.length - ROW_LABELS
  return (
    <ListItem onPress={() => openIssue(instanceId, issue)}>
      <Box gap="xs" width="100%" minWidth={0}>
        <Text size="sm" weight="medium">
          {issue.title}
        </Text>
        <Text size="xs" muted>
          {facts.join(' · ')} · <RelativeTime at={issue.updatedAt} format="short" />
        </Text>
        {issue.labels.length > 0 || started ? (
          <Row gap="xs" wrap>
            {started ? <Badge tone="accent">Workspace started</Badge> : null}
            {issue.labels.slice(0, ROW_LABELS).map((name) => (
              <Badge key={name}>{name}</Badge>
            ))}
            {hidden > 0 ? <Text size="xs" muted>{`+${hidden}`}</Text> : null}
          </Row>
        ) : null}
      </Box>
    </ListItem>
  )
}

function Issues({ showRepo }: { showRepo: boolean }) {
  const { issues, total, nextPage, loading, error } = read(listing)
  const instanceId = listedInstanceId()
  if (!instanceId) return null
  const filtered =
    read(search).trim() !== '' ||
    (!showRepo && (read(assignedToMe) || read(labels).length > 0 || read(excludedLabels).length > 0 || read(milestone) !== null))
  return (
    <Stack gap="sm">
      {error ? (
        <Callout tone="danger" title="Could not load the issues">
          <Stack gap="xs">
            <Text size="sm">{error}</Text>
            <Row gap="xs">
              <Button size="xs" variant="outline" onPress={reload}>
                Try again
              </Button>
              <Button size="xs" variant="ghost" onPress={() => showServers(instanceById(instanceId)?.url)}>
                Change the token
              </Button>
            </Row>
          </Stack>
        </Callout>
      ) : null}
      {loading && issues.length === 0 ? <Skeleton lines={6} label="Loading issues" /> : null}
      {!loading && !error && issues.length === 0 ? (
        <EmptyState
          icon={filtered ? 'search' : 'check'}
          title={filtered ? 'No issues match' : `No ${read(issueState)} issues`}
          description={nextPage ? 'None in the issues read so far. Load more to keep looking.' : filtered ? 'Try other words or fewer filters.' : undefined}
        >
          {filtered ? (
            <Button size="sm" variant="outline" onPress={clearFilters}>
              Clear filters
            </Button>
          ) : null}
        </EmptyState>
      ) : null}
      {issues.length > 0 ? (
        <List label="Issues">
          {issues.map((issue) => (
            <IssueRow key={issueKey(instanceId, issue)} issue={issue} instanceId={instanceId} showRepo={showRepo} />
          ))}
        </List>
      ) : null}
      {issues.length > 0 || nextPage ? (
        <Box direction="row" align="center" justify="between">
          <Text size="xs" muted>
            {total === null ? `${issues.length} shown` : `${issues.length} of ${total}`}
          </Text>
          {nextPage ? (
            <Button size="sm" variant="outline" disabled={loading} onPress={loadMore}>
              {loading ? 'Loading…' : 'Load more'}
            </Button>
          ) : null}
        </Box>
      ) : null}
    </Stack>
  )
}

/** Why there is no repository to list, and what to do about it. */
function NoRepo({ found }: { found: Exclude<RepoLookup, { kind: 'found' }> }) {
  switch (found.kind) {
    case 'no-workspace':
      return <EmptyState icon="folder" title="No workspace is focused" description="Open a workspace to see its repository's issues, or look at My issues." />
    case 'no-remote':
      return <EmptyState icon="branch" title="No Git remote" description="This workspace has no remote, so there is no repository to look up." />
    case 'remote-host':
      return (
        <EmptyState
          icon="cloud"
          title="This workspace is on another machine"
          description="Its Git remotes can only be read on this computer. Its issues are still in My issues."
        />
      )
    case 'unmatched':
      return isOtherForge(found.host) ? (
        <EmptyState icon="info" title={`This repository is on ${found.host}`} description="This panel lists Gitea, Forgejo and Codeberg issues." />
      ) : (
        <EmptyState icon="plug" title={`${found.host} is not connected`} description="If it runs Gitea or Forgejo, connect it to see this repository's issues.">
          <Button icon="plug" onPress={() => showServers(found.url)}>
            Connect
          </Button>
        </EmptyState>
      )
  }
}

/** The focused workspace's repository, or why there is none. */
export function RepoScreen({ children }: { children: OrcaNode }) {
  const failure = read(lookupError)
  if (failure) {
    return (
      <Callout tone="danger" title="Could not read the workspace">
        {failure}
      </Callout>
    )
  }
  const found = read(lookup)
  if (!found) return <Skeleton lines={5} label="Looking up the repository" />
  if (found.kind !== 'found') return <NoRepo found={found} />
  const ref = read(repo)
  const index = found.repos.findIndex((entry) => entry.instanceId === ref?.instanceId && entry.fullName === ref.fullName)
  return (
    <Stack gap="sm">
      {found.repos.length > 1 ? (
        <Select
          label="Repository"
          labelHidden
          value={index >= 0 ? String(index) : undefined}
          options={found.repos.map((entry, at) => ({
            value: String(at),
            label: `${entry.fullName} · ${instanceById(entry.instanceId)?.label ?? ''} (${entry.remote})`
          }))}
          onChange={(value) => chooseRepo(found.repos[Number(value)])}
        />
      ) : (
        <Text size="xs" muted>{`${ref?.fullName ?? ''} · ${ref ? (instanceById(ref.instanceId)?.label ?? '') : ''}`}</Text>
      )}
      {children}
    </Stack>
  )
}

export function RepoView() {
  const ref = read(repo)
  const instance = ref ? instanceById(ref.instanceId) : undefined
  return (
    <RepoScreen>
      <SearchRow filters />
      <Box direction="row" align="center" gap="sm" wrap>
        <StateButtons />
        {instance?.login ? (
          <Checkbox
            label="Assigned to me"
            checked={read(assignedToMe)}
            onChange={(checked) => {
              set(assignedToMe, checked)
              void reload()
            }}
          />
        ) : null}
        {instance?.allowChanges ? (
          <Button size="xs" variant="ghost" icon="add" onPress={newIssue}>
            New issue
          </Button>
        ) : null}
      </Box>
      {read(filtersOpen) ? <Filters /> : null}
      <ActiveFilters />
      <Issues showRepo={false} />
    </RepoScreen>
  )
}

export function MineView() {
  const accounts = signedIn()
  const instance = mineInstance()
  if (!instance) {
    return (
      <EmptyState icon="plug" title="No account connected" description="Connect a Gitea, Forgejo or Codeberg account to see your issues across its repositories.">
        <Button icon="plug" onPress={() => showServers()}>
          Connect a server
        </Button>
      </EmptyState>
    )
  }
  return (
    <Stack gap="sm">
      {accounts.length > 1 ? (
        <Select
          label="Server"
          labelHidden
          value={instance.id}
          options={accounts.map((account) => ({ value: account.id, label: `${account.label} · ${account.login}` }))}
          onChange={(id) => {
            set(mineInstanceId, id)
            void reload()
          }}
        />
      ) : (
        <Text size="xs" muted>{`${instance.label} · ${instance.login}`}</Text>
      )}
      <Select
        label="Show"
        labelHidden
        value={read(scope)}
        options={SCOPES}
        onChange={(value) => {
          set(scope, value as Scope)
          void reload()
        }}
      />
      <SearchRow />
      <StateButtons />
      <Issues showRepo />
    </Stack>
  )
}
