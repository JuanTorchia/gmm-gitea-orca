// Git remotes and server addresses, with no I/O.
import type { Header, Instance, RepoLookup, RepoRef } from './protocol'

export const CODEBERG: Instance = {
  id: 'codeberg',
  url: 'https://codeberg.org',
  label: 'codeberg.org',
  login: null,
  sshHost: null
}

export type Remote = {
  name: string
  /** As in URL.host: the port is there only when it is not the protocol's default. */
  host: string
  hostname: string
  path: string
  ssh: boolean
}

/** Hosts Orca already serves as task sources, or that never run Gitea. */
const OTHER_FORGES = new Set(['github.com', 'ssh.github.com', 'gitlab.com', 'bitbucket.org', 'ssh.dev.azure.com', 'dev.azure.com'])

export const isOtherForge = (hostname: string): boolean => OTHER_FORGES.has(hostname) || hostname.endsWith('.ghe.com')

/** What a person typed, as a base URL; throws with a message for them. */
export function normalizeBaseUrl(input: string): string {
  const text = input.trim()
  if (!text) throw new Error('Enter the server URL, such as https://git.example.com.')
  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`)
  } catch {
    throw new Error('That is not a valid URL. Use something like https://git.example.com.')
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('The server URL must start with https:// or http://.')
  if (url.username || url.password) throw new Error('Leave the user name and password out of the URL, and use a token instead.')
  return url.origin + url.pathname.replace(/\/+$/, '').replace(/\/api\/v1$/, '')
}

/** Set by the plugin or by HTTP itself. */
const RESERVED_HEADERS = /^(authorization|host|accept|user-agent|connection|keep-alive|upgrade|expect|te|trailer|transfer-encoding|content-.*)$/i

/** The headers a person typed, without the empty rows; throws with a message that never quotes a value. */
export function cleanHeaders(rows: Header[]): Header[] {
  const headers = rows.map(({ name, value }) => ({ name: name.trim(), value: value.trim() })).filter(({ name, value }) => name || value)
  const seen = new Set<string>()
  for (const { name, value } of headers) {
    if (!name) throw new Error('An access header has a value but no name.')
    if (!/^[\w!#$%&'*+.^`|~-]+$/.test(name)) throw new Error('A header name can only have letters, digits and dashes, such as CF-Access-Client-Id.')
    if (RESERVED_HEADERS.test(name)) throw new Error(`The header ${name} cannot be changed: the plugin sets it.`)
    if (!value) throw new Error(`The header ${name} has no value.`)
    if (!/^[\x20-\x7e]+$/.test(value)) throw new Error(`The value of ${name} has characters a header cannot carry.`)
    if (seen.has(name.toLowerCase())) throw new Error(`The header ${name} is there twice.`)
    seen.add(name.toLowerCase())
  }
  return headers
}

export const labelOf = (url: string): string => url.replace(/^https?:\/\//, '')

/** Plain http sends the token unencrypted; on this computer that is fine. */
export function isInsecure(url: string): boolean {
  const match = /^http:\/\/(\[[^\]]+\]|[^/:]+)/i.exec(url.trim())
  return match !== null && !/^(localhost|127(\.\d+){3}|\[::1\])$/i.test(match[1])
}

export function parseRemote(name: string, url: string): Remote | null {
  const trimPath = (path: string) => path.replace(/^\/+|\/+$/g, '').replace(/\.git$/, '')
  if (/^(https?|ssh|git\+ssh):\/\//i.test(url)) {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      return null
    }
    const ssh = !/^https?:$/.test(parsed.protocol)
    const host = ssh && parsed.port === '22' ? parsed.hostname : parsed.host
    return { name, host: host.toLowerCase(), hostname: parsed.hostname.toLowerCase(), path: trimPath(decodeURIComponent(parsed.pathname)), ssh }
  }
  // scp-like: git@host:owner/repo.git. A single letter is a Windows drive.
  const scp = /^(?:[^@/\s]+@)?([^:/\s]{2,}):(?!\/\/)(.+)$/.exec(url)
  return scp ? { name, host: scp[1].toLowerCase(), hostname: scp[1].toLowerCase(), path: trimPath(scp[2]), ssh: true } : null
}

// With either slash, and as Windows APIs spell it: \\?\UNC\wsl.localhost\Ubuntu\...
const WSL_PATH = /^[\\/]{2}(?:[?.][\\/]UNC[\\/])?(?:wsl\.localhost|wsl\$)[\\/]/i

/**
 * Windows Git takes a folder inside WSL for someone else's and refuses to read it. Listing remotes
 * runs nothing from the repository, so there the owner does not matter.
 */
export const gitRemoteArgs = (path: string): string[] => [
  ...(WSL_PATH.test(path) ? ['-c', 'safe.directory=*'] : []),
  '-C',
  path,
  'remote',
  '-v'
]

/** Reads `git remote -v`: fetch URLs only, `origin` first, then `upstream`. */
export function parseRemotes(output: string): Remote[] {
  const rank = (name: string) => ['origin', 'upstream'].indexOf(name) >>> 0
  return output
    .split('\n')
    .flatMap((line) => {
      const match = /^(\S+)\t(.+) \(fetch\)/.exec(line)
      const remote = match && parseRemote(match[1], match[2])
      return remote ? [remote] : []
    })
    .sort((a, b) => rank(a.name) - rank(b.name))
}

const ownerAndRepo = (path: string): string | null => /^[^/]+\/[^/]+$/.exec(path)?.[0] ?? null

/** The remote's repository on `instance`, with how sure the match is (lower is better). */
function match(remote: Remote, instance: Instance): { fullName: string; rank: number } | null {
  const base = new URL(instance.url)
  if (!remote.ssh) {
    const prefix = base.pathname.replace(/^\/|\/$/g, '')
    if (remote.host !== base.host || (prefix && !remote.path.startsWith(`${prefix}/`))) return null
    const fullName = ownerAndRepo(prefix ? remote.path.slice(prefix.length + 1) : remote.path)
    return fullName ? { fullName, rank: 0 } : null
  }
  const fullName = ownerAndRepo(remote.path)
  if (!fullName) return null
  if (instance.sshHost === remote.host) return { fullName, rank: 0 }
  // The port may come from ~/.ssh/config, so the host name alone still counts.
  if (instance.sshHost?.replace(/:\d+$/, '') === remote.hostname) return { fullName, rank: 1 }
  return base.hostname === remote.hostname ? { fullName, rank: 2 } : null
}

/** Each remote's repository on the servers that fit it best; a repository appears once. */
export function matchRemotes(remotes: Remote[], instances: Instance[]): (RepoRef & { remote: string })[] {
  const found: (RepoRef & { remote: string })[] = []
  for (const remote of remotes) {
    const hits = instances.flatMap((instance) => {
      const hit = match(remote, instance)
      return hit ? [{ ...hit, instanceId: instance.id }] : []
    })
    const best = Math.min(...hits.map((hit) => hit.rank))
    for (const { instanceId, fullName, rank } of hits) {
      const known = found.some((repo) => repo.instanceId === instanceId && sameRepo(repo.fullName, fullName))
      if (rank === best && !known) found.push({ instanceId, fullName, remote: remote.name })
    }
  }
  return found
}

/** Gitea owner and repository names ignore case. */
export const sameRepo = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

/**
 * The remote a folder is a checkout of. Only the first one counts: in a fork, the repository it came from
 * is a remote too, and its branches have the same names. When the first is on a server that is not
 * connected, the same owner and name there make it a mirror, and any other a fork.
 */
export function ownRemote([first]: Remote[], [repo]: { fullName: string; remote: string }[]): string | null {
  if (!first || !repo) return null
  return repo.remote === first.name || sameRepo(first.path.split('/').slice(-2).join('/'), repo.fullName) ? repo.remote : null
}

/** Whether a workspace is on `branch` of that repository. */
export function isCheckout(found: RepoLookup | null, ref: RepoRef, branch: string | null): boolean {
  if (found?.kind !== 'found' || branch === null || found.branch !== branch) return false
  return found.repos.some((repo) => repo.remote === found.own && repo.instanceId === ref.instanceId && sameRepo(repo.fullName, ref.fullName))
}

/** A first guess at the web address of an unknown server. */
export const guessUrl = (remote: Remote): string => `https://${remote.ssh ? remote.hostname : remote.host}`
