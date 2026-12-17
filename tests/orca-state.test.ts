import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { assert, test } from 'orca/testing'
import { getActiveSessionInfo, watchActiveSession } from '../src/core/orca-state.mjs'

test('reads active chat tab and maps it to the provider session id from profile parts', () => {
  const fakeBase = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-orca-state-'))
  try {
    const require = createRequire(import.meta.url)
    const { DatabaseSync } = require('node:sqlite')
    const profileDir = path.join(fakeBase, 'profiles', 'local-default')
    fs.mkdirSync(profileDir, { recursive: true })
    const profileDb = path.join(profileDir, 'profile-state.db')
    const ps = new DatabaseSync(profileDb)
    ps.exec(`
      CREATE TABLE profile_state_documents (domain TEXT, payload TEXT);
      CREATE TABLE profile_state_document_parts (domain TEXT, part_key TEXT, payload TEXT);
    `)
    ps.prepare('INSERT INTO profile_state_documents VALUES (?, ?)').run(
      'workspaceSession',
      JSON.stringify({ activeTabIdByWorktree: { 'old-key': 'old-tab' } })
    )
    const worktree = 'repo::C:\\workspace::demo'
    ps.prepare('INSERT INTO profile_state_document_parts VALUES (?, ?, ?)').run(
      'workspaceSession',
      JSON.stringify(['activeTabIdByWorktree', worktree]),
      JSON.stringify('structured-agent-session-orca-session-1')
    )
    ps.close()

    const domainDb = path.join(fakeBase, 'agent-session-domain.db')
    const ad = new DatabaseSync(domainDb)
    ad.exec('CREATE TABLE agent_session_records (session_id TEXT, record_json TEXT)')
    ad.prepare('INSERT INTO agent_session_records VALUES (?, ?)').run(
      'orca-session-1',
      JSON.stringify({
        provider: 'antigravity',
        providerHandleChain: [{ handle: { nativeId: 'provider-session-a' } }]
      })
    )
    ad.close()

    const info = getActiveSessionInfo(worktree, { baseDir: fakeBase })
    assert.equal(info?.tabId, 'structured-agent-session-orca-session-1')
    assert.equal(info?.provider, 'antigravity')
    assert.equal(info?.providerSessionId, 'provider-session-a')
    assert.equal(info?.key.includes('provider-session-a'), true)

    // Switching the live part changes the signature used by the panel poller.
    const ps2 = new DatabaseSync(profileDb)
    ps2.prepare('UPDATE profile_state_document_parts SET payload = ? WHERE domain = ?').run(
      JSON.stringify('structured-agent-session-orca-session-2'),
      'workspaceSession'
    )
    ps2.close()
    const ad2 = new DatabaseSync(domainDb)
    ad2.prepare('INSERT INTO agent_session_records VALUES (?, ?)').run(
      'orca-session-2',
      JSON.stringify({
        provider: 'antigravity',
        providerConversationTitle: { providerSessionId: 'provider-session-b' }
      })
    )
    ad2.close()
    const info2 = getActiveSessionInfo(worktree, { baseDir: fakeBase })
    assert.equal(info2?.providerSessionId, 'provider-session-b')
    assert.notEqual(info2?.key, info?.key)
  } finally {
    fs.rmSync(fakeBase, { recursive: true, force: true })
  }
})


test('watchActiveSession notifies when Orca profile state changes', async () => {
  const fakeBase = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-orca-watch-'))
  let stop = () => {}
  try {
    const require = createRequire(import.meta.url)
    const { DatabaseSync } = require('node:sqlite')
    const profileDir = path.join(fakeBase, 'profiles', 'local-default')
    fs.mkdirSync(profileDir, { recursive: true })
    const profileDb = path.join(profileDir, 'profile-state.db')
    const ps = new DatabaseSync(profileDb)
    ps.exec('CREATE TABLE profile_state_documents (domain TEXT, payload TEXT); CREATE TABLE profile_state_document_parts (domain TEXT, part_key TEXT, payload TEXT)')
    ps.prepare('INSERT INTO profile_state_documents VALUES (?, ?)').run('workspaceSession', '{}')
    ps.close()
    let calls = 0
    stop = watchActiveSession('ws-key', () => { calls += 1 }, { baseDir: fakeBase })
    await new Promise((r) => setTimeout(r, 50))
    const ps2 = new DatabaseSync(profileDb)
    ps2.prepare('INSERT INTO profile_state_document_parts VALUES (?, ?, ?)').run(
      'workspaceSession',
      JSON.stringify(['activeTabIdByWorktree', 'ws-key']),
      JSON.stringify('structured-agent-session-x')
    )
    ps2.close()
    await new Promise((r) => setTimeout(r, 300))
    assert.ok(calls > 0)
  } finally {
    stop()
    fs.rmSync(fakeBase, { recursive: true, force: true })
  }
})

test('prefers tabGroups activeTabId over stale activeTabIdByWorktree', () => {
  const fakeBase = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-orca-groups-'))
  try {
    const require = createRequire(import.meta.url)
    const { DatabaseSync } = require('node:sqlite')
    const profileDir = path.join(fakeBase, 'profiles', 'local-default')
    fs.mkdirSync(profileDir, { recursive: true })
    const profileDb = path.join(profileDir, 'profile-state.db')
    const ps = new DatabaseSync(profileDb)
    ps.exec(`
      CREATE TABLE profile_state_documents (domain TEXT, payload TEXT);
      CREATE TABLE profile_state_document_parts (domain TEXT, part_key TEXT, payload TEXT);
    `)
    ps.prepare('INSERT INTO profile_state_documents VALUES (?, ?)').run('workspaceSession', '{}')
    const worktree = 'repo::C:\\workspace\\daily'
    ps.prepare('INSERT INTO profile_state_document_parts VALUES (?, ?, ?)').run(
      'workspaceSession',
      JSON.stringify(['activeTabIdByWorktree', worktree]),
      JSON.stringify('stale-terminal-tab-id')
    )
    ps.prepare('INSERT INTO profile_state_document_parts VALUES (?, ?, ?)').run(
      'workspaceSession',
      JSON.stringify(['activeGroupIdByWorktree', worktree]),
      JSON.stringify('group-2')
    )
    ps.prepare('INSERT INTO profile_state_document_parts VALUES (?, ?, ?)').run(
      'workspaceSession',
      JSON.stringify(['tabGroups', worktree]),
      JSON.stringify([
        { id: 'group-1', activeTabId: 'structured-agent-session-orca-old' },
        { id: 'group-2', activeTabId: 'structured-agent-session-orca-new' }
      ])
    )
    ps.close()

    const domainDb = path.join(fakeBase, 'agent-session-domain.db')
    const ad = new DatabaseSync(domainDb)
    ad.exec('CREATE TABLE agent_session_records (session_id TEXT, record_json TEXT)')
    ad.prepare('INSERT INTO agent_session_records VALUES (?, ?)').run(
      'orca-new',
      JSON.stringify({
        provider: 'antigravity',
        providerConversationTitle: { providerSessionId: 'native-new' }
      })
    )
    ad.close()

    const info = getActiveSessionInfo(worktree, { baseDir: fakeBase })
    assert.equal(info?.tabId, 'structured-agent-session-orca-new')
    assert.equal(info?.providerSessionId, 'native-new')
  } finally {
    fs.rmSync(fakeBase, { recursive: true, force: true })
  }
})
