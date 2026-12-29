// Job logs are text that anyone who can push code writes. They are cut, cleaned and masked here before anything shows them. No I/O.
// Every expression runs in linear time on any text: a log must not be able to hang the worker.

/** Keeps an answer under Orca's 64 KiB limit, even when every character takes three bytes. */
export const MAX_LOG = 16_000
const MAX_LINE = 300

const MASK = '***'

/** Secrets the server did not know to mask. Best effort: a secret of no known shape stays. */
const SECRETS: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|$)/g, MASK],
  [/(:\/\/)[^\s/@]+@/g, `$1${MASK}@`],
  [/\b(?:gh[pousr]_\w{20,}|github_pat_\w{20,}|glpat-[\w-]{16,}|xox[abeprs]-[\w-]{10,}|(?:AKIA|ASIA)[0-9A-Z]{16}|sk-[\w-]{20,}|npm_\w{30,}|AIza[\w-]{30,})/g, MASK],
  [/(?<![\w-])eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/g, MASK],
  [/\b(bearer|basic|authorization: token)\s+[\w.~+/=-]{12,}/gi, `$1 ${MASK}`]
]

const KEY_END = /^-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----/
const KEY_LINE = /^[A-Za-z0-9+/=]+$/

/** The rest of a key whose first line was cut off. */
function maskKeyTails(text: string): string {
  if (!text.includes('-----END ')) return text
  const kept: string[] = []
  for (const line of text.split('\n')) {
    if (!KEY_END.test(line)) {
      kept.push(line)
      continue
    }
    while (kept.length > 0 && KEY_LINE.test(kept[kept.length - 1])) kept.pop()
    kept.push(MASK)
  }
  return kept.join('\n')
}

const SECRET_NAME = /passw(?:or)?d|secret|token|api[_-]?key|access[_-]?key|private[_-]?key/i
/** A name and what separates it from its value. It starts only where a word does, so no text is read twice. */
const NAME = /(?<![\w-])([\w-]+)(["']?)([ \t]{0,3}[=:][ \t]{0,3}|[ \t]{1,3})/g
const QUOTED = /"[^"\n]+"|'[^'\n]+'/y
const BARE = /[^\s"',;&]{4,}/y
/** `:` also ends plain sentences ("unexpected token: identifier"), so there only values with a digit count. */
const WITH_DIGIT = /["']?(?=[^\s"',;]{0,200}\d)[^\s"',;]{8,}["']?/y

function valuesAfter(name: string, quote: string, gap: string): RegExp[] {
  const sign = gap.trim()
  if (sign === '=') return gap === '=' ? [QUOTED, BARE] : [QUOTED, WITH_DIGIT]
  if (sign === ':') return quote ? [QUOTED, WITH_DIGIT] : [WITH_DIGIT]
  return name.startsWith('--') ? [QUOTED, BARE] : []
}

function maskNamed(text: string): string {
  let masked = ''
  let from = 0
  NAME.lastIndex = 0
  for (let match = NAME.exec(text); match; match = NAME.exec(text)) {
    const [, name, quote, gap] = match
    if (!SECRET_NAME.test(name)) continue
    const at = NAME.lastIndex
    for (const value of valuesAfter(name, quote, gap)) {
      value.lastIndex = at
      if (!value.test(text)) continue
      masked += text.slice(from, at) + MASK
      from = value.lastIndex
      NAME.lastIndex = from
      break
    }
  }
  return masked + text.slice(from)
}

const maskKnown = (text: string, known: string[]): string => known.reduce((all, secret) => (secret.length >= 4 ? all.replaceAll(secret, MASK) : all), text)

export function maskSecrets(text: string, known: string[] = []): string {
  let masked = maskKnown(text, known)
  for (const [pattern, replacement] of SECRETS) masked = masked.replace(pattern, replacement)
  return maskNamed(maskKeyTails(masked))
}

const ANSI = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|.)/g
const TIMESTAMP = /^\ufeff?\d{4}-\d\d-\d\dT[\d:.]+Z ?/gm
const LINE_BREAK = /\r\n?|[\u2028\u2029]/g
/** Everything invisible but tabs and line breaks: marks that reorder text, and characters only a model would read. */
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\u0000-\u0008\u000b-\u001f\u007f-\u009f\ufff9-\ufffb]/gu

export const cleanText = (text: string): string => text.replace(LINE_BREAK, '\n').replace(ANSI, '').replace(INVISIBLE, '')

/** A name or message someone else wrote, on one line, short and without secrets. */
export function cleanLine(text: string, known: string[] = []): string {
  const line = maskSecrets(cleanText(text), known).replace(/\s+/g, ' ').trim()
  return line.length > MAX_LINE ? `${line.slice(0, MAX_LINE)}…` : line
}

/** The end of a log, readable. `cut` says that `raw` is already only the end of a longer one. */
export function cleanLog(raw: string, cut: boolean, known: string[] = []): { text: string; cut: boolean } {
  // The first line of a cut log is half a line, which could be half a secret.
  const whole = cut ? raw.slice(raw.search(/\s/) + 1).replace(/^.*\n/, '') : raw
  const text = maskSecrets(cleanText(whole.replace(LINE_BREAK, '\n').replace(ANSI, '').replace(TIMESTAMP, '')), known).trim()
  if (text.length <= MAX_LOG) return { text, cut }
  return { text: text.slice(-MAX_LOG).replace(/^.*\n/, ''), cut: true }
}
