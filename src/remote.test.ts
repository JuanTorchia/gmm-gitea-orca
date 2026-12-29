import { assert, test } from 'orca/testing'
import type { Instance } from './protocol'
import { cleanHeaders, CODEBERG, gitRemoteArgs, isInsecure, matchRemotes, normalizeBaseUrl, parseRemote, parseRemotes } from './remote'

const server = (id: string, url: string, sshHost: string | null = null): Instance => ({ id, url, label: id, login: 'juan', sshHost })
const names = (remote: string, ...instances: Instance[]) =>
  matchRemotes(parseRemotes(`origin\t${remote} (fetch)\norigin\t${remote} (push)\n`), instances).map((repo) => `${repo.instanceId} ${repo.fullName}`)

test('normalizes what a person types as the server URL', () => {
  assert.equal(normalizeBaseUrl(' git.example.com/ '), 'https://git.example.com')
  assert.equal(normalizeBaseUrl('http://10.0.0.5:3000'), 'http://10.0.0.5:3000')
  assert.equal(normalizeBaseUrl('https://example.com/gitea/api/v1/'), 'https://example.com/gitea')
  assert.throws(() => normalizeBaseUrl('ftp://example.com'), /https:\/\//)
  assert.throws(() => normalizeBaseUrl('https://juan:secret@example.com'), /token instead/)
  assert.throws(() => normalizeBaseUrl('  '), /Enter the server URL/)
})

test('checks access headers without quoting their values', () => {
  assert.deepEqual(cleanHeaders([{ name: ' X-Key ', value: ' abc ' }, { name: '', value: ' ' }]), [{ name: 'X-Key', value: 'abc' }])
  assert.throws(() => cleanHeaders([{ name: 'X Key', value: 'abc' }]), /letters, digits and dashes/)
  assert.throws(() => cleanHeaders([{ name: 'authorization', value: 'abc' }]), /the plugin sets it/)
  assert.throws(() => cleanHeaders([{ name: 'X-Key', value: '' }]), /has no value/)
  assert.throws(() => cleanHeaders([{ name: '', value: 'abc' }]), /no name/)
  assert.throws(() => cleanHeaders([{ name: 'X-Key', value: 'a' }, { name: 'x-key', value: 'b' }]), /twice/)
  assert.throws(() => cleanHeaders([{ name: 'X-Key', value: 'se\ncret' }]), (error) => !String(error).includes('cret'))
})

test('warns about plain http only outside this computer', () => {
  assert.equal(isInsecure('http://git.example.com'), true)
  assert.equal(isInsecure('http://localhost:3000'), false)
  assert.equal(isInsecure('http://127.0.0.1:3000'), false)
  assert.equal(isInsecure('https://git.example.com'), false)
})

test('reads the remote forms Git accepts', () => {
  assert.deepEqual(parseRemote('origin', 'git@codeberg.org:forgejo/forgejo.git'), {
    name: 'origin',
    host: 'codeberg.org',
    hostname: 'codeberg.org',
    path: 'forgejo/forgejo',
    ssh: true
  })
  assert.equal(parseRemote('origin', 'ssh://git@git.example.com:2222/acme/app.git')?.host, 'git.example.com:2222')
  assert.equal(parseRemote('origin', 'ssh://git@git.example.com:22/acme/app.git')?.host, 'git.example.com')
  assert.equal(parseRemote('origin', 'https://user:pw@git.example.com/acme/app')?.path, 'acme/app')
  assert.equal(parseRemote('origin', '/srv/git/app.git'), null)
  assert.equal(parseRemote('origin', 'C:\\repos\\app'), null)
})

test('lists origin before upstream before the rest, once each', () => {
  const output = ['fork', 'upstream', 'origin'].map((name) => `${name}\tgit@h.io:a/${name}.git (fetch)\n${name}\tgit@h.io:a/${name}.git (push)`).join('\n')
  assert.deepEqual(parseRemotes(output).map((remote) => remote.name), ['origin', 'upstream', 'fork'])
})

test('matches a remote to its server', () => {
  const main = server('main', 'https://git.example.com')
  assert.deepEqual(names('https://git.example.com/acme/app.git', main), ['main acme/app'])
  assert.deepEqual(names('git@git.example.com:acme/app.git', main), ['main acme/app'])
  assert.deepEqual(names('https://other.example.com/acme/app.git', main), [])
  assert.deepEqual(names('https://codeberg.org/forgejo/forgejo.git', main, CODEBERG), ['codeberg forgejo/forgejo'])
})

test('tells servers on one host apart by port, subpath and SSH port', () => {
  const a = server('a', 'http://localhost:3310', 'localhost:3322')
  const b = server('b', 'http://localhost:3311', 'localhost:3323')
  assert.deepEqual(names('http://localhost:3311/acme/app.git', a, b), ['b acme/app'])
  assert.deepEqual(names('ssh://git@localhost:3322/acme/app.git', a, b), ['a acme/app'])
  const sub = server('sub', 'https://example.com/gitea')
  assert.deepEqual(names('https://example.com/gitea/acme/app.git', sub), ['sub acme/app'])
  assert.deepEqual(names('https://example.com/acme/app.git', sub), [])
})

test('finds a server whose SSH host differs from its web host', () => {
  assert.deepEqual(names('git@ssh.example.com:acme/app.git', server('s', 'https://git.example.com', 'ssh.example.com')), ['s acme/app'])
})

test('trusts a folder in WSL, which Windows Git sees as owned by someone else', () => {
  for (const path of ['\\\\wsl.localhost\\Ubuntu\\home\\me\\app', '\\\\WSL$\\Ubuntu\\home\\me\\app', '//wsl.localhost/Ubuntu/home/me/app', '\\\\?\\UNC\\wsl.localhost\\Ubuntu\\app']) {
    assert.deepEqual(gitRemoteArgs(path), ['-c', 'safe.directory=*', '-C', path, 'remote', '-v'])
  }
  for (const path of ['C:\\src\\app', '/home/me/app', '\\\\nas\\wsl$\\app', '/srv/wsl.localhost/app']) {
    assert.deepEqual(gitRemoteArgs(path), ['-C', path, 'remote', '-v'])
  }
})
