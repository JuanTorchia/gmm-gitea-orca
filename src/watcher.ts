// Looks at the watched repositories once a minute and tells the person what changed.
import type { OrcaWorkerApi } from 'orca/worker'
import type { Mirror, RepoRef, Run } from './protocol'
import { look, type Watch } from './watch'

const WATCHES = 'watches'
const EVERY_MS = 60_000
/** A repository that keeps failing is asked for less and less often, down to this. */
const MAX_WAIT = 30
const STATUS_ITEM = 'ci'

/** Runs or mirrors are null when they could not be seen; `problems` says why when that is an error. */
export type Sight = { runs: Run[] | null; mirrors: Mirror[] | null; problems: string[] }
type Trouble = { count: number; message: string; until: number }

const keyOf = (ref: RepoRef) => `${ref.instanceId}/${ref.fullName}`
const refOf = ({ instanceId, fullName }: RepoRef): RepoRef => ({ instanceId, fullName })
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function createWatcher(orca: OrcaWorkerApi, readRepo: (ref: RepoRef) => Promise<Sight>) {
  /** What fails now, by server and repository. */
  const failing = new Map<string, string[]>()
  const troubles = new Map<string, Trouble>()
  let queue: Promise<unknown> = Promise.resolve()

  const stored = async (): Promise<Watch[]> => ((await orca.storage.get(WATCHES)) as Watch[] | null) ?? []

  /** For what reads and writes the stored watches. Never waits for a server, which can take its time to answer. */
  function inTurn<T>(run: () => Promise<T>): Promise<T> {
    const next = queue.then(run)
    queue = next.catch(() => undefined)
    return next
  }

  /** The item in the status bar also keeps Orca from stopping this worker when no panel is open. */
  async function showStatus(watches: Watch[]): Promise<void> {
    const lines = watches.flatMap((watch) => (failing.get(keyOf(watch)) ?? []).map((line) => `${watch.fullName}: ${line}`))
    const names = watches.map((watch) => (troubles.has(keyOf(watch)) ? `${watch.fullName} (could not be read)` : watch.fullName))
    await orca.host.call('statusBar.update', {
      id: STATUS_ITEM,
      visible: watches.length > 0,
      text: lines.length > 0 ? `CI: ${lines.length} failing` : 'CI',
      tone: lines.length > 0 ? 'danger' : 'neutral',
      tooltip: (lines.length > 0 ? lines : [`Watching ${names.join(', ')}`]).join('\n').slice(0, 256)
    })
  }

  function noteTrouble(ref: RepoRef, { runs, mirrors, problems }: Sight): void {
    const key = keyOf(ref)
    if (problems.length === 0) return void troubles.delete(key)
    const before = troubles.get(key)
    const message = problems.join(' ')
    // While a part of it can be seen, it is looked at as often as the others.
    const count = runs || mirrors ? 0 : (before?.count ?? 0) + 1
    // Half a turn early, so that a timer that is a little late does not skip one more.
    troubles.set(key, { count, message, until: count === 0 ? 0 : Date.now() + EVERY_MS * (Math.min(2 ** (count - 1), MAX_WAIT) - 0.5) })
    if (message !== before?.message) orca.log(`Could not look at ${ref.fullName}: ${message}`)
  }

  async function lookAt(watches: Watch[]): Promise<void> {
    const sights = new Map<string, Sight>()
    await Promise.all(
      watches.map(async (watch) => {
        const sight = await readRepo(watch).catch((error): Sight => ({ runs: null, mirrors: null, problems: [messageOf(error)] }))
        sights.set(keyOf(watch), sight)
      })
    )
    await inTurn(async () => {
      // Read again: one could have been removed while its server answered.
      const now = await stored()
      const after: Watch[] = []
      for (const watch of now) {
        const sight = sights.get(keyOf(watch))
        if (!sight) {
          after.push(watch)
          continue
        }
        noteTrouble(watch, sight)
        const { seen, notices, failing: lines } = look(watch.fullName, watch.seen, sight.runs, sight.mirrors)
        failing.set(keyOf(watch), lines)
        for (const notice of notices) await orca.host.call('notifications.show', notice).catch((error) => orca.log(`Could not notify: ${messageOf(error)}`))
        after.push({ ...refOf(watch), seen })
      }
      if (JSON.stringify(after) !== JSON.stringify(now)) await orca.storage.set(WATCHES, after)
      await showStatus(after)
    })
  }

  async function lookAtDue(): Promise<void> {
    const watches = await inTurn(stored)
    await lookAt(watches.filter((watch) => (troubles.get(keyOf(watch))?.until ?? 0) <= Date.now()))
  }

  async function change(edit: (watches: Watch[]) => Watch[]): Promise<void> {
    const refs = await inTurn(async () => {
      const after = edit(await stored())
      await orca.storage.set(WATCHES, after)
      await showStatus(after)
      return after.map(refOf)
    })
    orca.panels.post('watches.changed', refs)
  }

  function start(): void {
    void lookAtDue()
      .catch((error) => orca.log(`Could not look: ${messageOf(error)}`))
      .then(() => {
        const timer = setTimeout(start, EVERY_MS)
        timer.unref?.()
      })
  }

  return {
    start,
    list: async (): Promise<RepoRef[]> => (await stored()).map(refOf),
    async set(ref: RepoRef, on: boolean): Promise<string | null> {
      const watch: Watch = { ...refOf(ref), seen: null }
      troubles.delete(keyOf(ref))
      await change((all) => [...all.filter((entry) => keyOf(entry) !== keyOf(ref)), ...(on ? [watch] : [])])
      if (!on) return null
      // Remembers how things are now, so that only what changes from here on is told.
      await lookAt([watch])
      return troubles.get(keyOf(ref))?.message ?? null
    },
    /** Connecting a server again can be what its repositories were waiting for. */
    retry(instanceId: string): void {
      for (const [key, trouble] of troubles) if (key.startsWith(`${instanceId}/`)) troubles.set(key, { ...trouble, count: 0, until: 0 })
    },
    forgetServer: (instanceId: string) => change((all) => all.filter((watch) => watch.instanceId !== instanceId))
  }
}
