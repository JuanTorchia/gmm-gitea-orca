// Push mirrors: the copies a server keeps of a repository on another one, such as GitHub.
import { GiteaError, repoPath, request, type Server } from './gitea'
import { cleanLog } from './log'
import type { Mirror } from './protocol'

const MAX_ERROR = 300
const MAX_ERROR_READ = 8_000

type RawMirror = { remote_address?: string; last_update?: string | null; last_error?: string }

/** `github.com/acme/app`, without the user name or password an address can carry. */
function targetOf(address: string): string {
  const [, host = '', path = ''] = /^(?:[a-z+]+:\/\/)?(?:[^@/]*@)?([^/:]+(?::\d+)?)[:/](.*)$/i.exec(address) ?? []
  return host ? `${host}/${path.replace(/\.git$/, '')}` : 'another server'
}

/** Git repeats itself on every retry, so the first lines say it all. */
function errorOf(text: string): string | null {
  const lines = [...new Set(cleanLog(text.slice(0, MAX_ERROR_READ), false).text.split('\n').map((line) => line.replace(/^[\s-]+/, '').trim()))].filter((line) => line)
  return lines.join('\n').slice(0, MAX_ERROR) || null
}

/** Null when there are none to see: it takes being an administrator of the repository, and a server that has them on. */
export async function listMirrors(server: Server, fullName: string): Promise<Mirror[] | null> {
  try {
    const { data } = await request(server, 'GET', `${repoPath(fullName)}/push_mirrors`, { params: { limit: 50 } })
    return (Array.isArray(data) ? (data as RawMirror[]) : []).map((raw) => {
      const at = Date.parse(raw.last_update ?? '')
      return { target: targetOf(raw.remote_address ?? ''), syncedAt: at > 0 ? at : null, error: errorOf(raw.last_error ?? '') }
    })
  } catch (error) {
    if (error instanceof GiteaError && (error.status === 403 || error.status === 404 || (error.status === 400 && /disabled/i.test(error.message)))) return null
    throw error
  }
}
