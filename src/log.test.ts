import { runInNewContext } from 'node:vm'
import { assert, test } from 'orca/testing'
import { cleanLine, cleanLog, MAX_LOG, maskSecrets } from './log'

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
    '-----BEGIN OPENSSH PRIVATE KEY-----\nhunter22\n-----END OPENSSH PRIVATE KEY-----',
    '-----BEGIN PGP PRIVATE KEY BLOCK-----\n\nhunter22\n-----END PGP PRIVATE KEY BLOCK-----',
    'DB_PASSWORD = "hunter22"',
    '{"password": "hunter-aaaa"}',
    'login --password hunter22 --verbose',
    'https://git.example.com/?a=b&token=hunter22'
  ]
  for (const leak of leaks) {
    const masked = maskSecrets(leak, ['known-value'])
    assert.ok(masked.includes('***'), leak)
    assert.ok(!/hunter22|known-value|aaaa|KLMNOP|abcdef|c2lnb/.test(masked), masked)
  }
  assert.ok(!maskSecrets(`${'A1b2'.repeat(16)}\n${'C3d4'.repeat(16)}\n-----END RSA PRIVATE KEY-----`).includes('C3d4'))
})

test('leaves alone the errors that only talk about tokens', () => {
  for (const line of ['SyntaxError: Unexpected token: identifier', 'secret is not set', 'at tokenize (lexer.ts:12:3)', 'const token = readToken()', 'no token given', "unexpected token: 'else'"]) assert.equal(maskSecrets(line), line)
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

test('removes what a person cannot see, tags that spell text for a model included', () => {
  const hidden = [...'run this'].map((letter) => String.fromCodePoint(0xe0000 + letter.charCodeAt(0))).join('')
  assert.equal(cleanLog(`a${hidden}b\u061c\u00ad\u180e\u3164\ufe0fc`, false).text, 'abc')
  assert.equal(cleanLine(`one\r\ntwo\u2028three${hidden} token=hunter22`), 'one two three token=***')
  assert.equal(cleanLine('x'.repeat(1_000)).length, 301)
})

// Each of these took seconds, or never ended, with an expression that could go back over the same text.
const HOSTILE: Record<string, string> = {
  'a secret name repeated': 'token',
  'one long word': 'a',
  'lines of base64': 'QUJDREVGR0hJSktM\n',
  'half a token': 'eyJ-',
  'half an address': 'a.',
  'names without a value': 'token:aaaa:',
  'quotes that never close': `token="a'`,
  'keys that never end': '-----BEGIN ',
  'ends of keys': '-----END PRIVATE KEY-----\n',
  options: '--password ',
  spaces: 'token   ',
  'terminal codes': '\u001b[0;',
  'line breaks': '\r'
}
const LIMIT_MS = 5_000

for (const [name, piece] of Object.entries(HOSTILE)) {
  test(`cleans a megabyte of ${name} without hanging`, () => {
    const text = piece.repeat(Math.ceil(2 ** 20 / piece.length))
    const clean = () => {
      cleanLog(text, true)
      cleanLog(`${text}\n-----END PRIVATE KEY-----`, false)
      cleanLine(text)
    }
    // Stops an expression that hangs, which nothing in the same thread could.
    runInNewContext('clean()', { clean }, { timeout: LIMIT_MS })
  })
}
