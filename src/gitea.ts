// The Gitea API as Forgejo and Codeberg also serve it. Runs in the worker: panels have no network.
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net'
import { normalizeLabelColor } from './labels'
import { cleanLine } from './log'
import type { Facets, Header, Issue, IssueDetail, IssuePage, IssueQuery, IssueState, Label } from './protocol'

// Node's 250ms Happy Eyeballs default drops dual-stack hosts like Codeberg on >250ms RTT links.
if (typeof setDefaultAutoSelectFamilyAttemptTimeout === 'function') setDefaultAutoSelectFamilyAttemptTimeout(2_000)

const TIMEOUT_MS = 20_000
const PAGE_SIZE = 30
const FACET_PAGE_SIZE = 50
const MAX_FACET_PAGES = 10
/** How far one request looks when the server ignored the label filter. */
const MAX_FILTERED_PAGES = 10
/** Far more than a page of issues or runs takes. */
const MAX_ANSWER_BYTES = 16 * 1024 * 1024
const MAX_ERROR_BYTES = 64 * 1024

/** `headers` pass a proxy in front of the server, such as Cloudflare Access. They go only to `url`. */
export type Server = { url: string; token: string | null; headers: Header[] }

/** What a server must never see quoted back in a message or a log. */
export const secretsOf = (server: Server): string[] => [server.token ?? '', ...server.headers.map(({ value }) => value)]

export class GiteaError extends Error {
  readonly status: number | null
  constructor(message: string, status: number | null = null) {
    super(message)
    this.status = status
  }
}

const TLS_CODES = /^(DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_|CERT_|ERR_TLS_)/

function describeNetworkError(error: unknown, host: string): string {
  if ((error as Error)?.name === 'TimeoutError') return `${host} did not answer in ${TIMEOUT_MS / 1000} seconds.`
  const code = String((error as { cause?: { code?: unknown } })?.cause?.code ?? '')
  if (TLS_CODES.test(code)) {
    return `The certificate of ${host} is not trusted (${code}). For a private CA, start Orca with NODE_EXTRA_CA_CERTS or NODE_USE_SYSTEM_CA=1.`
  }
  return `Could not reach ${host}${code ? ` (${code})` : ''}. Check the URL and your connection.`
}

/** What to do about a redirect: a proxy's sign-in page, or a server that moved. */
function describeRedirect(response: Response, url: URL, server: Server): string {
  let target: URL
  try {
    target = new URL(response.headers.get('location') ?? '', url)
  } catch {
    return `${url.host} redirects to an address that is not valid. Check the URL, including any subpath.`
  }
  const { hostname } = target
  const origin = cleanLine(target.origin, secretsOf(server))
  const access = hostname.endsWith('.cloudflareaccess.com') || /^cloudflare-access/i.test(response.headers.get('www-authenticate') ?? '')
  if (access && server.headers.length > 0) {
    return `Cloudflare Access did not accept the access headers for ${url.host}. Check their values, and that a policy with the action Service Auth allows that service token.`
  }
  if (access) {
    return `${url.host} is behind Cloudflare Access. Add the CF-Access-Client-Id and CF-Access-Client-Secret of a service token under Access headers.`
  }
  return `${url.host} redirects to ${origin}. If that is where the server is now, connect with that address. If it is a sign-in page, add the headers its proxy asks for under Access headers.`
}

class TooLarge extends Error {}

/** Reads no further than `limit`, whatever size the server announces. */
async function readJson(response: Response, limit: number): Promise<unknown> {
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of (response.body ?? []) as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length
    if (size > limit) throw new TooLarge()
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

async function describeStatus(response: Response, server: Server): Promise<string> {
  const { host } = new URL(server.url)
  // Gitea answers its API's failures with JSON, so a page comes from something in front of it.
  if ((response.status === 401 || response.status === 403) && response.headers.get('content-type')?.startsWith('text/html')) {
    return `A proxy in front of ${host} refused the request (HTTP ${response.status}). ${server.headers.length > 0 ? 'Check the values under Access headers.' : 'Add the headers it asks for under Access headers.'}`
  }
  // Some servers and proxies quote the request back, with what it carried.
  const detail = await readJson(response, MAX_ERROR_BYTES)
    .then((body) => cleanLine(String((body as { message?: unknown } | null)?.message ?? ''), secretsOf(server)))
    .catch(() => '')
  const scopes = /required[^[]*\[([^\]]+)\]/.exec(detail)?.[1]
  if (scopes) return `The token is missing a permission: ${scopes}. Create one that has it and connect again.`
  // A server that hides everything from visitors answers them with 403.
  if (response.status === 401 || (response.status === 403 && !server.token)) {
    return server.token
      ? `${host} rejected the token. It may have expired or been revoked: connect again with a new one.`
      : `${host} asks for a token. Connect it to continue.`
  }
  if (response.status === 403) return `${host} does not allow this${detail ? `: ${detail}` : ' for this account'}.`
  if (response.status === 404) {
    return server.token
      ? `Not found on ${host}. The repository may be private to another account, or have issues turned off.`
      : `Not found on ${host}. If the repository is private, connect the server with a token.`
  }
  if (response.status === 429) return `${host} is limiting requests. Wait a moment and try again.`
  return `${host} answered with HTTP ${response.status}${detail ? `: ${detail}` : ''}.`
}

type Params = Record<string, string | number | boolean | undefined>
type Reply = { data: unknown; total: number | null; hasNext: boolean }

type RequestOptions = { params?: Params; body?: object; range?: string }

async function send(server: Server, method: string, path: string, options: RequestOptions): Promise<Response> {
  const url = new URL(`${server.url}/api/v1${path}`)
  for (const [key, value] of Object.entries(options.params ?? {})) if (value !== undefined) url.searchParams.set(key, String(value))
  const headers: Record<string, string> = {
    ...Object.fromEntries(server.headers.map(({ name, value }) => [name, value])),
    Accept: 'application/json',
    'User-Agent': 'gmm-gitea-orca'
  }
  if (server.token) headers.Authorization = `token ${server.token}`
  if (options.body) headers['Content-Type'] = 'application/json'
  if (options.range) headers.Range = options.range
  let response: Response
  try {
    response = await fetch(url, {
      method,
      headers,
      body: options.body && JSON.stringify(options.body),
      // Followed redirects could carry the token and headers somewhere the person did not name.
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
  } catch (error) {
    throw new GiteaError(describeNetworkError(error, url.host))
  }
  if (response.status >= 300 && response.status < 400) {
    throw new GiteaError(describeRedirect(response, url, server), response.status)
  }
  if (!response.ok) throw new GiteaError(await describeStatus(response, server), response.status)
  return response
}

/** The last `bytes` of a text, however long it is, and whether there was more before. */
export async function readTail(server: Server, path: string, bytes: number, params: Params = {}): Promise<{ text: string; cut: boolean }> {
  const response = await send(server, 'GET', path, { params, range: `bytes=-${bytes}` }).catch((error) => {
    // An empty text has no last bytes to give.
    if (error instanceof GiteaError && error.status === 416) return null
    throw error
  })
  let tail = Buffer.alloc(0)
  let cut = response?.status === 206 && !/^bytes 0-/.test(response.headers.get('content-range') ?? '')
  try {
    // A server without ranges sends all of it.
    for await (const chunk of (response?.body ?? []) as unknown as AsyncIterable<Uint8Array>) {
      const joined = Buffer.concat([tail, chunk])
      cut ||= joined.length > bytes
      tail = joined.subarray(-bytes)
    }
  } catch (error) {
    throw new GiteaError(describeNetworkError(error, new URL(server.url).host))
  }
  return { text: tail.toString('utf8'), cut }
}

export async function request(server: Server, method: string, path: string, options: RequestOptions = {}): Promise<Reply> {
  const response = await send(server, method, path, options)
  if (response.status === 204) return { data: null, total: null, hasNext: false }
  const count = response.headers.get('x-total-count')
  try {
    return {
      data: await readJson(response, MAX_ANSWER_BYTES),
      total: count === null ? null : Number(count),
      hasNext: /rel="next"/.test(response.headers.get('link') ?? '')
    }
  } catch (error) {
    const { host } = new URL(server.url)
    if (error instanceof TooLarge) throw new GiteaError(`${host} sent an answer that is too large to read.`)
    if (!(error instanceof SyntaxError)) throw new GiteaError(describeNetworkError(error, host))
    throw new GiteaError(`${host} did not answer like a Gitea or Forgejo server. Check the URL, including any subpath.`)
  }
}

type RawIssue = {
  number: number
  title: string
  body?: string | null
  state: IssueState
  html_url: string
  user?: { login?: string } | null
  labels?: { name: string; color?: string | null }[] | null
  milestone?: { title: string } | null
  assignees?: { login: string }[] | null
  comments?: number
  updated_at: string
  repository?: { full_name: string } | null
}

/** Orca does not draw Markdown over 64 KiB; a character takes up to three bytes. */
const MAX_BODY = 20_000

function toIssue(raw: RawIssue, repo?: string): Issue {
  return {
    number: Number(raw.number),
    title: raw.title,
    state: raw.state,
    url: raw.html_url,
    author: raw.user?.login ?? 'unknown',
    labels: (raw.labels ?? []).map((label) => ({ name: label.name, color: normalizeLabelColor(label.color) })),
    milestone: raw.milestone?.title ?? null,
    assignees: (raw.assignees ?? []).map((user) => user.login),
    comments: raw.comments ?? 0,
    updatedAt: Date.parse(raw.updated_at),
    repo: raw.repository?.full_name ?? repo ?? ''
  }
}

function toDetail(raw: RawIssue, repo: string): IssueDetail {
  const body = raw.body ?? ''
  return { ...toIssue(raw, repo), body: body.length > MAX_BODY ? `${body.slice(0, MAX_BODY)}\n\n…` : body }
}

export const repoPath = (fullName: string) => `/repos/${fullName.split('/').map(encodeURIComponent).join('/')}`

export async function getLogin(server: Server): Promise<string> {
  const { data } = await request(server, 'GET', '/user')
  const login = (data as { login?: unknown } | null)?.login
  if (typeof login !== 'string') throw new GiteaError(`${new URL(server.url).host} did not answer like a Gitea or Forgejo server.`)
  return login
}

/** Checks that an anonymous address is a Gitea server. */
export async function checkVersion(server: Server): Promise<void> {
  const { data } = await request(server, 'GET', '/version')
  if (typeof (data as { version?: unknown } | null)?.version !== 'string') {
    throw new GiteaError(`${new URL(server.url).host} did not answer like a Gitea or Forgejo server.`)
  }
}

/** The host the server puts in its SSH clone URLs, or null when no repository is visible. */
export async function getSshUrl(server: Server): Promise<string | null> {
  const { data } = await request(server, 'GET', '/repos/search', { params: { limit: 1 } })
  return (data as { data?: { ssh_url?: string }[] | null } | null)?.data?.[0]?.ssh_url ?? null
}

async function readIssuePage(server: Server, login: string | null, query: IssueQuery, page: number): Promise<{ raw: RawIssue[]; total: number | null; hasNext: boolean }> {
  const shared = { type: 'issues', state: query.state, q: query.search || undefined, page, limit: PAGE_SIZE }
  const { data, total, hasNext } =
    'scope' in query
      ? await request(server, 'GET', '/repos/issues/search', { params: { ...shared, [query.scope]: true } })
      : await request(server, 'GET', `${repoPath(query.repo)}/issues`, {
          params: {
            ...shared,
            assigned_by: query.mine && login ? login : undefined,
            labels: query.labels.join(',') || undefined,
            milestones: query.milestone ?? undefined
          }
        })
  return { raw: Array.isArray(data) ? (data as RawIssue[]) : [], total, hasNext }
}

export async function listIssues(server: Server, login: string | null, query: IssueQuery): Promise<IssuePage> {
  const repo = 'scope' in query ? undefined : query.repo
  const labels = 'scope' in query ? [] : query.labels
  const excluded = 'scope' in query ? [] : query.excludedLabels
  const issues: Issue[] = []
  let total: number | null = null
  let page = query.page
  // A repository's issue list ignores a label it does not own, such as an organization's, and then
  // answers with every issue. It cannot exclude labels at all. So labels are checked here too,
  // reading on until a page fills up.
  const serverFiltersLabels = excluded.length === 0
  for (let read = 0; read < MAX_FILTERED_PAGES; read++, page++) {
    const answer = await readIssuePage(server, login, query, page)
    const matching = answer.raw.filter(
      (raw) =>
        labels.every((name) => raw.labels?.some((label) => label.name === name)) &&
        !excluded.some((name) => raw.labels?.some((label) => label.name === name))
    )
    issues.push(...matching.map((raw) => toIssue(raw, repo)))
    const filtered = matching.length !== answer.raw.length
    total = serverFiltersLabels && !filtered ? answer.total : null
    if (!answer.hasNext) return { issues, total, nextPage: null }
    if (issues.length >= PAGE_SIZE || (serverFiltersLabels && !filtered)) return { issues, total, nextPage: page + 1 }
  }
  return { issues, total, nextPage: page }
}

async function readRows(server: Server, path: string, params: Params = {}): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = []
  for (let page = 1; page <= MAX_FACET_PAGES; page++) {
    const { data, hasNext } = await request(server, 'GET', path, { params: { ...params, page, limit: FACET_PAGE_SIZE } })
    if (Array.isArray(data)) rows.push(...(data as Record<string, unknown>[]))
    if (!hasNext) break
  }
  return rows
}

async function readLabels(server: Server, path: string): Promise<Label[]> {
  const labels: Label[] = []
  for (const row of await readRows(server, path)) {
    if (typeof row.name === 'string') labels.push({ name: row.name, color: normalizeLabelColor(row.color) })
  }
  return labels
}

export async function listFacets(server: Server, fullName: string): Promise<Facets> {
  const [owner] = fullName.split('/')
  const [own, shared, milestones] = await Promise.all([
    readLabels(server, `${repoPath(fullName)}/labels`),
    // Fails when the owner is a person, or the token cannot read organizations: then there are none to offer.
    readLabels(server, `/orgs/${encodeURIComponent(owner)}/labels`).catch(() => []),
    readRows(server, `${repoPath(fullName)}/milestones`, { state: 'all' })
  ])
  const byName = new Map<string, Label>()
  for (const label of [...shared, ...own]) byName.set(label.name, label)
  const titles = milestones.map((row) => row.title as string)
  return {
    labels: [...byName.values()].sort((a, b) => a.name.localeCompare(b.name)),
    milestones: [...new Set(titles)].sort((a, b) => a.localeCompare(b))
  }
}

export async function getIssue(server: Server, fullName: string, number: number): Promise<IssueDetail> {
  const { data } = await request(server, 'GET', `${repoPath(fullName)}/issues/${number}`)
  return toDetail(data as RawIssue, fullName)
}

export async function createIssue(server: Server, fullName: string, title: string, body: string): Promise<IssueDetail> {
  const { data } = await request(server, 'POST', `${repoPath(fullName)}/issues`, { body: { title, body } })
  return toDetail(data as RawIssue, fullName)
}

export async function addComment(server: Server, fullName: string, number: number, body: string): Promise<void> {
  await request(server, 'POST', `${repoPath(fullName)}/issues/${number}/comments`, { body: { body } })
}

export async function setState(server: Server, fullName: string, number: number, state: IssueState): Promise<IssueDetail> {
  const { data } = await request(server, 'PATCH', `${repoPath(fullName)}/issues/${number}`, { body: { state } })
  return toDetail(data as RawIssue, fullName)
}
