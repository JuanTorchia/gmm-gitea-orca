import { Box, Button, Callout, Heading, Input, Link, read, Row, Separator, set, Stack, Text } from 'orca'
import type { Instance } from '../protocol'
import { CODEBERG, isInsecure, normalizeBaseUrl } from '../remote'
import { confirmingDisconnect, connect, connectError, connecting, disconnect, instances, screen, serverUrl, showServers, token } from '../state'

/** The page that creates tokens, once the URL is one. */
function tokenPage(url: string): string | null {
  try {
    return `${normalizeBaseUrl(url)}/user/settings/applications`
  } catch {
    return null
  }
}

function Server({ instance }: { instance: Instance }) {
  const confirming = read(confirmingDisconnect) === instance.id
  const builtIn = instance.url === CODEBERG.url && !instance.login
  return (
    <Stack gap="xs">
      <Box direction="row" align="center" justify="between" gap="sm">
        <Box minWidth={0}>
          <Text weight="medium">{instance.label}</Text>
          <Text size="xs" muted>{instance.login ? `Signed in as ${instance.login}` : 'Public repositories only'}</Text>
        </Box>
        {confirming ? null : (
          <Row gap="xs">
            {instance.login ? null : (
              <Button size="xs" variant="outline" onPress={() => showServers(instance.url)}>
                Add a token
              </Button>
            )}
            {builtIn ? null : (
              <Button size="xs" variant="ghost" onPress={() => set(confirmingDisconnect, instance.id)}>
                Disconnect
              </Button>
            )}
          </Row>
        )}
      </Box>
      {confirming ? (
        <Box direction="row" align="center" gap="xs" wrap>
          <Text size="sm">{instance.login ? 'Delete its token from Orca?' : 'Remove this server?'}</Text>
          <Button size="xs" tone="danger" onPress={() => disconnect(instance.id)}>
            Disconnect
          </Button>
          <Button size="xs" variant="ghost" onPress={() => set(confirmingDisconnect, null)}>
            Keep
          </Button>
        </Box>
      ) : null}
    </Stack>
  )
}

export function ServersView() {
  const url = read(serverUrl)
  const page = tokenPage(url)
  const error = read(connectError)
  return (
    <Stack gap="md">
      <Row>
        <Button size="sm" variant="ghost" onPress={() => set(screen, 'list')}>
          ← Issues
        </Button>
      </Row>
      <Heading level={2}>Servers</Heading>
      {(read(instances) ?? []).map((instance) => (
        <Server key={instance.id} instance={instance} />
      ))}
      <Separator />
      <Heading level={3}>Connect a server</Heading>
      <Input label="Server URL" placeholder="https://git.example.com" value={url} onChange={(value) => set(serverUrl, value)} />
      {isInsecure(url) ? (
        <Text size="xs" tone="warning">
          With http:// the token travels unencrypted. Use it only on a network you trust.
        </Text>
      ) : null}
      <Stack gap="xs">
        <Input
          label="Access token"
          type="password"
          placeholder="Optional for public repositories"
          value={read(token)}
          onChange={(value) => set(token, value)}
          onSubmit={() => void connect()}
        />
        <Text size="xs" muted>
          Permissions: issue (read and write), repository (read), user (read). Add organization (read) to filter by an organization's labels. Leave it empty to
          read public repositories only.
        </Text>
        {page ? <Link href={page}>Create a token</Link> : null}
      </Stack>
      {error ? (
        <Callout tone="danger" title="Not connected">
          {error}
        </Callout>
      ) : null}
      <Row>
        <Button icon="plug" disabled={read(connecting) || url.trim() === ''} onPress={connect}>
          {read(connecting) ? 'Connecting…' : 'Connect'}
        </Button>
      </Row>
    </Stack>
  )
}
