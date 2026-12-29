import { Badge, type Tone } from 'orca'
import type { RunStatus } from '../protocol'

const STATUS: Record<RunStatus, { text: string; tone: Tone }> = {
  success: { text: 'Passed', tone: 'success' },
  failure: { text: 'Failed', tone: 'danger' },
  cancelled: { text: 'Cancelled', tone: 'neutral' },
  skipped: { text: 'Skipped', tone: 'neutral' },
  waiting: { text: 'Waiting', tone: 'warning' },
  running: { text: 'Running', tone: 'accent' },
  unknown: { text: 'Unknown', tone: 'neutral' }
}

export function StatusBadge({ status }: { status: RunStatus }) {
  const { text, tone } = STATUS[status]
  return <Badge tone={tone}>{text}</Badge>
}
