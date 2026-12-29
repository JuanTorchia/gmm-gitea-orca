import { Box, Heading, IconButton, read, Skeleton, Tab, Tabs } from 'orca'
import { ActionsView } from './views/actions'
import { IssueView } from './views/issue'
import { MineView, RepoView } from './views/list'
import { NewIssueView } from './views/new'
import { RunView } from './views/run'
import { ServersView } from './views/servers'
import { StartView } from './views/start'
import { instances, lookupError, refresh, screen, showServers, showTab, type Tab as TabName, tab } from './state'

export { setup } from './state'

function Lists() {
  return (
    <Box gap="sm">
      <Box direction="row" align="center" justify="between">
        <Heading level={2}>Gitea issues</Heading>
        <Box direction="row" gap="xs">
          <IconButton icon="refresh" label="Refresh" size="sm" variant="ghost" onPress={refresh} />
          <IconButton icon="settings" label="Servers" size="sm" variant="ghost" onPress={() => showServers()} />
        </Box>
      </Box>
      <Tabs label="View" value={read(tab)} onChange={(value) => showTab(value as TabName)}>
        <Tab value="repo" label="This repository">
          <RepoView />
        </Tab>
        <Tab value="mine" label="My issues">
          <MineView />
        </Tab>
        <Tab value="actions" label="Actions">
          <ActionsView />
        </Tab>
      </Tabs>
    </Box>
  )
}

export default function Panel() {
  if (!read(instances) && !read(lookupError)) return <Skeleton lines={5} label="Loading issues" />
  switch (read(screen)) {
    case 'issue':
      return <IssueView />
    case 'new':
      return <NewIssueView />
    case 'run':
      return <RunView />
    case 'start':
      return <StartView />
    case 'servers':
      return <ServersView />
    case 'list':
      return <Lists />
  }
}
