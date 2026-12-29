import { Box, Button, Callout, Checkbox, Collapsible, Heading, IconButton, Input, Link, read, Row, Separator, set, Stack, Text, update } from 'orca'
import type { Header, Instance } from '../protocol'
import { CODEBERG, isInsecure, normalizeBaseUrl } from '../remote'
import { allowChanges, confirmingDisconnect, connect, connectError, connecting, disconnect, headerRows, instances, screen, serverUrl, showServers, token } from '../state'

/** The page that creates tokens, once the URL is one. */
function tokenPage(url: string): string | null {
  try {
    return `${normalizeBaseUrl(url)}/user/settings/applications`
  } catch {
    return null
  }
}

const CLOUDFLARE_ACCESS: Header[] = [
  { name: 'CF-Access-Client-Id', value: '' },
  { name: 'CF-Access-Client-Secret', value: '' }
]

function savedInstance(url: string): Instance | undefined {
  try {
    const base = normalizeBaseUrl(url)
    return read(instances)?.find((instance) => instance.url === base)
  } catch {
    return undefined
  }
}

function AccessHeaders({ url }: { url: string }) {
  const rows = read(headerRows)
  const saved = savedInstance(url)?.headerNames ?? []
  const change = (index: number, part: Partial<Header>) =>
    update(headerRows, (all) => all && all.map((row, at) => (at === index ? { ...row, ...part } : row)))
  return (
    <Collapsible title="Access headers" description="For servers behind a sign-in proxy">
      <Stack gap="sm">
        <Text size="xs" muted>
          What Cloudflare Access or another proxy asks for. They go only to this server, and are kept in the system keyring like the token.
        </Text>
        {rows === null && saved.length > 0 ? (
          <Stack gap="xs">
            <Text size="sm">{`Saved: ${saved.join(', ')}`}</Text>
            <Row gap="xs">
              <Button size="xs" variant="outline" onPress={() => set(headerRows, saved.map((name) => ({ name, value: '' })))}>
                Replace
              </Button>
              <Button size="xs" variant="ghost" onPress={() => set(headerRows, [])}>
                Remove
              </Button>
            </Row>
          </Stack>
        ) : null}
        {rows?.length === 0 && saved.length > 0 ? <Text size="xs" tone="warning">The saved headers are removed when you connect.</Text> : null}
        {(rows ?? []).map((row, index) => (
          <Stack key={String(index)} gap="xs">
            <Box direction="row" align="end" gap="xs">
              <Box grow minWidth={0}>
                <Input label={`Header ${index + 1}`} value={row.name} onChange={(name) => change(index, { name })} />
              </Box>
              <IconButton
                icon="remove"
                label={`Remove header ${index + 1}`}
                size="sm"
                variant="ghost"
                onPress={() => update(headerRows, (all) => all && all.filter((_, at) => at !== index))}
              />
            </Box>
            <Input
              label={`Value ${index + 1}`}
              labelHidden
              type="password"
              placeholder="Its value"
              value={row.value}
              onChange={(value) => change(index, { value })}
            />
          </Stack>
        ))}
        {rows !== null || saved.length === 0 ? (
          <Row gap="xs" wrap>
            {rows?.length ? null : (
              <Button size="xs" variant="outline" icon="cloud" onPress={() => set(headerRows, CLOUDFLARE_ACCESS)}>
                Cloudflare Access
              </Button>
            )}
            <Button size="xs" variant="ghost" icon="add" onPress={() => update(headerRows, (all) => [...(all ?? []), { name: '', value: '' }])}>
              Add a header
            </Button>
          </Row>
        ) : null}
      </Stack>
    </Collapsible>
  )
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
      {instance.login ? (
        <Checkbox
          label="Allow changes from this panel"
          description="Create issues, and run CI again or cancel it. The token must be able to write to issues and repositories."
          checked={instance.allowChanges === true}
          onChange={(allow) => void allowChanges(instance.id, allow)}
        />
      ) : null}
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
          ← Back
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
          With http:// the token and the access headers travel unencrypted. Use it only on a network you trust.
        </Text>
      ) : null}
      <Stack gap="xs">
        <Input
          label="Access token"
          type="password"
          placeholder={savedInstance(url)?.login ? 'Saved. Leave it empty to keep it' : 'Optional for public repositories'}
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
      <AccessHeaders url={url} />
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
