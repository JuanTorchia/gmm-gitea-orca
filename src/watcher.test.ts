import { mock } from 'node:test'
import type { OrcaWorkerApi } from 'orca/worker'
import { assert, test } from 'orca/testing'
import { createWatcher } from './watcher'

const MINUTE = 60_000

test('asks a repository that keeps failing less often, says so once, and goes back to every minute', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  try {
    const storage: Record<string, unknown> = { watches: [{ instanceId: 'a', fullName: 'acme/app', seen: null }] }
    const logs: string[] = []
    const orca = {
      storage: { get: async (key: string) => storage[key] ?? null, set: async (key: string, value: unknown) => void (storage[key] = value) },
      host: { call: async () => null },
      panels: { post: () => undefined },
      log: (line: string) => void logs.push(line)
    } as unknown as OrcaWorkerApi
    let down = true
    let minute = 0
    const asked: number[] = []
    const watcher = createWatcher(orca, async () => {
      asked.push(minute)
      if (down) throw new Error('the token was revoked')
      return { runs: [], mirrors: [], problems: [] }
    })
    const settle = () => new Promise((resolve) => setImmediate(resolve))
    const pass = async (minutes: number) => {
      for (let turn = 0; turn < minutes; turn++) {
        minute++
        mock.timers.tick(MINUTE)
        await settle()
      }
    }
    watcher.start()
    await settle()
    await pass(100)
    assert.deepEqual(asked, [0, 1, 3, 7, 15, 31, 61, 91])
    assert.equal(logs.length, 1)
    down = false
    asked.length = 0
    await pass(24)
    assert.deepEqual(asked, [121, 122, 123, 124])
  } finally {
    mock.timers.reset()
  }
})
