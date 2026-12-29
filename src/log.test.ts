import { assert, test } from 'orca/testing'
import { cleanLog, MAX_LOG, maskSecrets } from './log'

test('makes a runner log readable', () => {
  const raw = '2026-12-29T03:49:27.7791054Z \u001b[31mFAIL\u001b[0m a.test\r\n2026-12-29T03:49:27.7792989Z \texpected 3\u202e got 4\u0007\n'
  assert.deepEqual(cleanLog(raw, false), { text: 'FAIL a.test\n\texpected 3 got 4', cut: false })
})

test('masks what looks like a secret and the ones it knows', () => {
  const leaks = [
    'using known-value here',
    `git clone https://juan:hunter22@git.example.com/a.git`,
    `token ghp_${'a'.repeat(36)}`,
    'AWS AKIAABCDEFGHIJKLMNOP',
    'Authorization: Bearer abcdef0123456789',
    'DB_PASSWORD=hunter22 npm test',
    '"apiKey": "hunter22-value"',
    'jwt eyJhbGciOiJI.eyJzdWIiOiIx.c2lnbmF0dXJl',
    '-----BEGIN OPENSSH PRIVATE KEY-----\nhunter22\n-----END OPENSSH PRIVATE KEY-----'
  ]
  for (const leak of leaks) {
    const masked = maskSecrets(leak, ['known-value'])
    assert.ok(masked.includes('***'), leak)
    assert.ok(!/hunter22|known-value|aaaa|KLMNOP|abcdef|c2lnb/.test(masked), masked)
  }
  assert.ok(!maskSecrets(`${'A1b2'.repeat(16)}\n${'C3d4'.repeat(16)}\n-----END RSA PRIVATE KEY-----`).includes('C3d4'))
})

test('leaves alone the errors that only talk about tokens', () => {
  for (const line of ['SyntaxError: Unexpected token: identifier', 'secret is not set', 'at tokenize (lexer.ts:12:3)']) assert.equal(maskSecrets(line), line)
})

test('keeps the end, from a whole line on', () => {
  const lines = Array.from({ length: 5_000 }, (_, at) => `line ${at}`).join('\n')
  const { text, cut } = cleanLog(lines, false)
  assert.ok(cut)
  assert.ok(text.length <= MAX_LOG)
  assert.match(text, /^line \d+\n/)
  assert.ok(text.endsWith('line 4999'))
  assert.deepEqual(cleanLog('half-a-secret and more\nwhole line', true), { text: 'whole line', cut: true })
})
