// Looks at the watched repositories once a minute and tells the person what changed.
import type { OrcaWorkerApi } from 'orca/worker'
import type { Mirror, RepoRef, Run } from './protocol'
import { look, type Watch } from './watch'

const WATCHES = 'watches'
const EVERY_MS = 60_000
const STATUS_ITEM = 'ci'

type Read = (ref: RepoRef) => Promise<{ runs: Run[]; mirrors: Mirror[] | null }>

const keyOf = (ref: RepoRef) => `${ref.instanceId}/${ref.fullName}`
const refOf = ({ instanceId, fullName }: RepoRef): RepoRef => ({ instanceId, fullName })

export function createWatcher(orca: OrcaWorkerApi, readRepo: Read) {
  /** What fails now, by server and repository; one that could not be read is not there. */
  let failing = new Map<string, string[]>()
  let unreadable = new Set<string>()
  let queue: Promise<unknown> = Promise.resolve()

  const stored = async (): Promise<Watch[]> => ((await orca.storage.get(WATCHES)) as Watch[] | null) ?? []

  /** In turn: a look that ends late must not bring back a watch removed meanwhile. */
  function inTurn<T>(run: () => Promise<T>): Promise<T> {
    const next = queue.then(run)
    queue = next.catch(() => undefined)
    return next
  }

  async function save(watches: Watch[]): Promise<void> {
    await orca.storage.set(WATCHES, watches)
  }

  /** The item in the status bar also keeps Orca from stopping this worker when no panel is open. */
  async function showStatus(watches: Watch[]): Promise<void> {
    const lines = watches.flatMap((watch) => (failing.get(keyOf(watch)) ?? []).map((line) => `${watch.fullName}: ${line}`))
    const names = watches.map((watch) => (unreadable.has(keyOf(watch)) ? `${watch.fullName} (could not be read)` : watch.fullName))
    await orca.host.call('statusBar.update', {
      id: STATUS_ITEM,
      visible: watches.length > 0,
      text: lines.length > 0 ? `CI: ${lines.length} failing` : 'CI',
      tone: lines.length > 0 ? 'danger' : 'neutral',
      tooltip: (lines.length > 0 ? lines : [`Watching ${names.join(', ')}`]).join('\n').slice(0, 256)
    })
  }

  async function lookAt(watch: Watch): Promise<Watch> {
    try {
      const { runs, mirrors } = await readRepo(watch)
      const { seen, notices, failing: lines } = look(watch.fullName, watch.seen, runs, mirrors)
      failing.set(keyOf(watch), lines)
      for (const notice of notices) await orca.host.call('notifications.show', notice).catch((error) => orca.log(`Could not notify: ${error.message}`))
      return { ...refOf(watch), seen }
    } catch (error) {
      unreadable.add(keyOf(watch))
      orca.log(`Could not look at ${watch.fullName}: ${error instanceof Error ? error.message : error}`)
      return watch
    }
  }

  const lookAtAll = () =>
    inTurn(async () => {
      const watches = await stored()
      failing = new Map()
      unreadable = new Set()
      const after = await Promise.all(watches.map(lookAt))
      if (JSON.stringify(after) !== JSON.stringify(watches)) await save(after)
      await showStatus(after)
    })

  async function change(edit: (watches: Watch[]) => Watch[]): Promise<RepoRef[]> {
    const refs = await inTurn(async () => {
      const after = edit(await stored())
      await save(after)
      await showStatus(after)
      return after.map(refOf)
    })
    orca.panels.post('watches.changed', refs)
    return refs
  }

  function start(): void {
    const again = () => {
      const timer = setTimeout(() => void lookAtAll().catch((error) => orca.log(`Could not look: ${error.message}`)).then(again), EVERY_MS)
      timer.unref?.()
    }
    void lookAtAll()
      .catch((error) => orca.log(`Could not look: ${error.message}`))
      .then(again)
  }

  return {
    start,
    list: async (): Promise<RepoRef[]> => (await stored()).map(refOf),
    async set(ref: RepoRef, on: boolean): Promise<null> {
      await change((all) => [...all.filter((watch) => keyOf(watch) !== keyOf(ref)), ...(on ? [{ ...refOf(ref), seen: null }] : [])])
      // Remembers how things are now, so that only what changes from here on is told.
      if (on) await lookAtAll()
      return null
    },
    forgetServer: (instanceId: string) => change((all) => all.filter((watch) => watch.instanceId !== instanceId))
  }
}
