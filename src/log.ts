// Job logs are text that anyone who can push code writes. They are cut, cleaned and masked here before anything shows them. No I/O.

/** Keeps an answer under Orca's 64 KiB limit, even when every character takes three bytes. */
export const MAX_LOG = 16_000

const MASK = '***'

/** Secrets the server did not know to mask. Best effort: a secret of no known shape stays. */
const SECRETS: [RegExp, string][] = [
  // Without its first line when the log was cut inside the key.
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, MASK],
  [/^(?:[A-Za-z0-9+/=]{16,}\n)+-----END [A-Z ]*PRIVATE KEY-----/gm, MASK],
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, `$1${MASK}@`],
  [/\b(?:gh[pousr]_\w{20,}|github_pat_\w{20,}|glpat-[\w-]{16,}|xox[abeprs]-[\w-]{10,}|(?:AKIA|ASIA)[0-9A-Z]{16}|sk-[\w-]{20,}|npm_\w{30,}|AIza[\w-]{30,})/g, MASK],
  [/\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/g, MASK],
  [/\b(bearer|basic|authorization: token)\s+[\w.~+/=-]{12,}/gi, `$1 ${MASK}`],
  // `:` also ends plain sentences ("unexpected token: identifier"), so there only values with a digit count.
  [/([\w-]*(?:passw(?:or)?d|secret|token|api[_-]?key|access[_-]?key|private[_-]?key)[\w-]*["']?=)("[^"\n]+"|'[^'\n]+'|[^\s"',;&]{4,})/gi, `$1${MASK}`],
  [/([\w-]*(?:passw(?:or)?d|secret|token|api[_-]?key|access[_-]?key|private[_-]?key)[\w-]*["']?:\s*)["']?(?=[^\s"',;]*\d)[^\s"',;]{8,}["']?/gi, `$1${MASK}`]
]

export function maskSecrets(text: string, known: string[] = []): string {
  let masked = text
  for (const secret of known) if (secret.length >= 4) masked = masked.replaceAll(secret, MASK)
  for (const [pattern, replacement] of SECRETS) masked = masked.replace(pattern, replacement)
  return masked
}

const ANSI = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|.)/g
const TIMESTAMP = /^\ufeff?\d{4}-\d\d-\d\dT[\d:.]+Z ?/gm
/** Everything invisible but tabs and line breaks, with the marks that reorder text. */
const INVISIBLE = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g

/** The end of a log, readable. `cut` says that `raw` is already only the end of a longer one. */
export function cleanLog(raw: string, cut: boolean, known: string[] = []): { text: string; cut: boolean } {
  // The first line of a cut log is half a line, which could be half a secret.
  const whole = cut ? raw.slice(raw.search(/\s/) + 1).replace(/^.*\n/, '') : raw
  const text = maskSecrets(whole.replace(/\r\n?/g, '\n').replace(ANSI, '').replace(TIMESTAMP, '').replace(INVISIBLE, ''), known).trim()
  if (text.length <= MAX_LOG) return { text, cut }
  return { text: text.slice(-MAX_LOG).replace(/^.*\n/, ''), cut: true }
}
