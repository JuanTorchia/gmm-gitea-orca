import { Button, Callout, Heading, Input, read, Row, Select, set, Skeleton, Stack, Text, Textarea } from 'orca'
import { agent, opened, screen, startForm, startWorkspace, updateStart } from '../state'

/** Orca's names for the agents it launches, and no agent at all. */
const AGENTS = [
  { value: 'claude', label: 'Claude Code' },
  { value: 'codex', label: 'Codex' },
  { value: 'gemini', label: 'Gemini' },
  { value: 'antigravity', label: 'Antigravity' },
  { value: 'opencode', label: 'OpenCode' },
  { value: 'cursor', label: 'Cursor' },
  { value: 'copilot', label: 'GitHub Copilot' },
  { value: 'grok', label: 'Grok' },
  { value: 'qwen-code', label: 'Qwen Code' },
  { value: 'droid', label: 'Droid' },
  { value: 'kimi', label: 'Kimi' },
  { value: 'pi', label: 'Pi' },
  { value: 'hermes', label: 'Hermes' },
  { value: 'none', label: 'No agent' }
]

export function StartView() {
  const target = read(opened)
  const form = read(startForm)
  if (!target || !form) return null
  const { projects } = form
  const withAgent = read(agent) !== 'none'
  return (
    <Stack gap="md">
      <Stack gap="xs">
        <Heading level={2}>Start workspace</Heading>
        <Text size="sm" muted>{`#${target.issue.number} ${target.issue.title}`}</Text>
      </Stack>
      {projects ? (
        <Stack gap="xs">
          <Select
            label="Project"
            placeholder="Choose a project"
            value={form.projectId ?? undefined}
            options={projects.slice(0, 500).map((project) => ({ value: project.id, label: project.name }))}
            onChange={(projectId) => updateStart({ projectId })}
          />
          {form.error === null && !projects.some((project) => project.matches) ? (
            <Stack gap="xs">
              <Text size="xs" tone="warning">
                {`No project in Orca has ${target.issue.repo} as a remote. Add it to Orca, or choose another project.`}
              </Text>
              <Text size="xs" muted>
                Orca does not show plugins the projects on WSL hosts or paired servers. If yours is on one, create the workspace from Orca's
                sidebar.
              </Text>
            </Stack>
          ) : null}
        </Stack>
      ) : (
        <Skeleton lines={2} label="Looking for the project" />
      )}
      <Input label="Workspace name" value={form.name} maxLength={80} onChange={(name) => updateStart({ name })} />
      <Select label="Agent" value={read(agent)} options={AGENTS} onChange={(value) => set(agent, value)} />
      {withAgent ? (
        <Stack gap="xs">
          <Textarea label="Prompt" rows={10} value={form.prompt} onChange={(prompt) => updateStart({ prompt })} />
          <Text size="xs" muted>
            The agent starts with this text. Read it first: anyone who can open issues wrote part of it.
          </Text>
        </Stack>
      ) : null}
      {form.error ? (
        <Callout tone="danger" title="The workspace did not start">
          {form.error}
        </Callout>
      ) : null}
      <Row gap="xs">
        <Button icon="play" disabled={form.busy || !form.projectId || form.name.trim() === ''} onPress={startWorkspace}>
          {form.busy ? 'Starting…' : 'Start'}
        </Button>
        <Button variant="ghost" disabled={form.busy} onPress={() => set(screen, 'issue')}>
          Cancel
        </Button>
      </Row>
    </Stack>
  )
}
