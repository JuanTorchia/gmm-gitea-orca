import { Box, Heading, IconButton, read, Skeleton, Tab, Tabs } from 'orca'
import { IssueView } from './views/issue'
import { MineView, RepoView } from './views/list'
import { ServersView } from './views/servers'
import { StartView } from './views/start'
import { instances, lookupError, refresh, screen, showServers, showTab, tab } from './state'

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
      <Tabs label="Issues" value={read(tab)} onChange={(value) => showTab(value === 'mine' ? 'mine' : 'repo')}>
        <Tab value="repo" label="This repository">
          <RepoView />
        </Tab>
        <Tab value="mine" label="My issues">
          <MineView />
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
    case 'start':
      return <StartView />
    case 'servers':
      return <ServersView />
    case 'list':
      return <Lists />
  }
}
