// What changed in a watched repository since the last look. No I/O.
import type { Mirror, RepoRef, Run } from './protocol'

/** Workflows and branches remembered per repository. */
const MAX_LINES = 100
const MAX_NAMED = 3

type Outcome = { runId: number; failed: boolean }
/** The last finished run of each workflow and branch, and the mirrors that were failing. Null until they are seen once. */
export type Seen = { runs: Record<string, Outcome> | null; mirrors: string[] | null }
export type Watch = RepoRef & { seen: Seen | null }
export type Notice = { title: string; body: string }

const lineOf = (run: Run): string => `${run.workflow} on ${run.pull ? `pull request #${run.pull}` : (run.branch ?? run.sha.slice(0, 8))}`

function name(lines: string[]): string {
  const more = lines.length - MAX_NAMED
  return lines.slice(0, MAX_NAMED).join('\n') + (more > 0 ? `\nand ${more} more` : '')
}

/** Compares `runs`, newest first, and `mirrors` with the last look. The first look only remembers. Null is what could not be seen: it stays as it was. */
export function look(fullName: string, seen: Seen | null, runs: Run[] | null, mirrors: Mirror[] | null): { seen: Seen; notices: Notice[]; failing: string[] } {
  const latest = new Map<string, Outcome>()
  for (const run of runs ?? []) {
    if (run.status !== 'success' && run.status !== 'failure') continue
    if (!latest.has(lineOf(run))) latest.set(lineOf(run), { runId: run.id, failed: run.status === 'failure' })
  }
  const failed: string[] = []
  const recovered: string[] = []
  for (const [line, now] of latest) {
    const before = seen?.runs?.[line]
    // While a run is repeated, the one before it is the latest that finished, and it is old news.
    if (before && now.runId < before.runId) latest.set(line, before)
    else if (now.failed && !before?.failed) failed.push(line)
    else if (!now.failed && before?.failed) recovered.push(line)
  }
  const broken = mirrors ? mirrors.filter((mirror) => mirror.error).map((mirror) => mirror.target) : (seen?.mirrors ?? [])
  const newlyBroken = broken.filter((target) => !seen?.mirrors?.includes(target))
  const repaired = (seen?.mirrors ?? []).filter((target) => !broken.includes(target))
  const notices = [
    { title: `CI failed in ${fullName}`, lines: failed, known: seen?.runs },
    { title: `CI passes again in ${fullName}`, lines: recovered, known: seen?.runs },
    { title: `A mirror of ${fullName} is failing`, lines: newlyBroken, known: seen?.mirrors },
    { title: `The mirror of ${fullName} works again`, lines: repaired, known: seen?.mirrors }
  ].flatMap(({ title, lines, known }) => (known && lines.length > 0 ? [{ title, body: name(lines) }] : []))
  const remembered = Object.entries({ ...seen?.runs, ...Object.fromEntries(latest) }).sort(([, a], [, b]) => b.runId - a.runId)
  return {
    seen: {
      runs: runs ? Object.fromEntries(remembered.slice(0, MAX_LINES)) : (seen?.runs ?? null),
      mirrors: mirrors ? broken : (seen?.mirrors ?? null)
    },
    notices,
    failing: [...[...latest].filter(([, now]) => now.failed).map(([line]) => line), ...broken.map((target) => `mirror to ${target}`)]
  }
}
