import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from '../src/entries/worker'

test('separates current session vs history deliverables, freezes during working, and opens in Orca', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-ws-root-'))
  const wsDir = path.join(tmpRoot, 'ws')
  const fakeHome = path.join(tmpRoot, 'home')
  const prevUserProfile = process.env.USERPROFILE
  const prevHome = process.env.HOME
  fs.mkdirSync(wsDir, { recursive: true })
  fs.mkdirSync(fakeHome, { recursive: true })
  process.env.USERPROFILE = fakeHome
  process.env.HOME = fakeHome
  try {
    fs.writeFileSync(path.join(wsDir, '最终PRD.md'), '# PRD\n')
    fs.writeFileSync(path.join(wsDir, 'preview.png'), 'png')
    fs.mkdirSync(path.join(wsDir, 'scripts'))
    fs.writeFileSync(path.join(wsDir, 'scripts', 'build_prd.py'), 'print(1)')

    const host = mockHost({
      settings: { scanAgySessions: false, filterProcessDeliverables: true, filenameClickMode: 'system', language: 'zh-CN' },
      results: {
        'workspace.readContext': {
          workspaceId: 'ws-1',
          branch: 'main',
          displayName: 'TestRepo',
          terminals: []
        },
        'workspace.list': {
          workspaces: [
            {
              id: 'ws-1',
              kind: 'folder',
              name: 'TestRepo',
              path: wsDir,
              branch: 'main',
              hostId: 'local'
            }
          ],
          truncated: false
        },
        'editor.open': { opened: true }
      }
    })

    const worker = await mountWorker(main, { host })

    // When no active session transcript exists, workspace deliverables go into historyDeliverables
    const snap1 = await worker.request('deliverables.scan', { theme: 'dark' })
    assert.equal(snap1.workspaceName, 'TestRepo')
    assert.equal(snap1.historyDeliverables.some((d) => d.name === '最终PRD.md'), true)
    assert.equal(snap1.historyDeliverables.some((d) => d.name === 'preview.png'), false)
    assert.equal(snap1.others.length, 0)
    assert.equal(snap1.otherCount >= 2, true)
    assert.ok(snap1.icons[snap1.historyDeliverables[0].iconKey].includes('<svg'))

    // Disable filtering, filenameClickMode, themeMode, and language via updateSettings
    const updated = await worker.request('deliverables.updateSettings', {
      filterProcessDeliverables: false,
      filenameClickMode: 'orca',
      themeMode: 'dark',
      language: 'en'
    })
    assert.equal(updated.ok, true)
    assert.equal(updated.settings.filterProcessDeliverables, false)
    assert.equal(updated.settings.filenameClickMode, 'orca')
    assert.equal(updated.settings.themeMode, 'dark')
    assert.equal(updated.settings.language, 'en')

    // Working agent status must keep cached snapshot frozen without emitting updates
    const postsBefore = worker.posts.length
    await worker.emit('agent.status.changed', {
      workspaceId: 'ws-1',
      paneKey: 'pane-1',
      state: 'working',
      receivedAt: Date.now()
    })
    assert.equal(worker.posts.length, postsBefore)

    // Completing turn after a new deliverable lands emits deliverables.updated with refreshedNotice
    fs.writeFileSync(path.join(wsDir, '验收清单.xlsx'), 'xlsx-bytes')
    await worker.emit('agent.status.changed', {
      workspaceId: 'ws-1',
      paneKey: 'pane-1',
      state: 'done',
      receivedAt: Date.now()
    })
    assert.equal(worker.posts.length, postsBefore + 1)
    const lastPost = worker.posts[worker.posts.length - 1]
    assert.equal(lastPost.event, 'deliverables.updated')
    assert.equal((lastPost.payload as { refreshedNotice?: boolean }).refreshedNotice, true)

    const snap2 = await worker.request('deliverables.scan', { theme: 'light' })
    assert.equal(snap2.others.some((d) => d.name === 'preview.png'), true)
    assert.equal(snap2.others.some((d) => d.name === 'build_prd.py'), true)

    // Open in Orca
    const openRes = await worker.request('deliverables.open', {
      absPath: path.join(wsDir, '最终PRD.md'),
      relPath: '最终PRD.md',
      mode: 'orca'
    })
    assert.equal(openRes.ok, true)
    assert.equal(openRes.openedWith, 'orca')
    assert.equal(Object.values(openRes).every((v) => v !== undefined), true)
    assert.equal(worker.host.callsOf('editor.open').length, 1)

    const missingRes = await worker.request('deliverables.open', {
      absPath: path.join(wsDir, 'missing.docx'),
      relPath: 'missing.docx',
      mode: 'orca'
    })
    assert.equal(missingRes.ok, false)
    assert.equal(missingRes.openedWith, 'orca')
    assert.equal(missingRes.errorCode, 'file_missing')
    assert.equal(Object.values(missingRes).every((v) => v !== undefined), true)
    const outsideDir = path.join(tmpRoot, 'outside-dir')
    fs.mkdirSync(outsideDir, { recursive: true })
    const outsideFile = path.join(outsideDir, `dr-outside-${Date.now()}.txt`)
    fs.writeFileSync(outsideFile, 'outside')
    const linkDir = path.join(wsDir, 'escape-link')
    let linkCreated = false
    try {
      fs.symlinkSync(outsideDir, linkDir, 'junction')
      linkCreated = true
    } catch {
      linkCreated = false
    }
    try {
      const deniedRes = await worker.request('deliverables.open', {
        absPath: outsideFile,
        relPath: 'outside.txt',
        mode: 'system'
      })
      assert.equal(deniedRes.ok, false)
      assert.equal(deniedRes.errorCode, 'outside_workspace_denied')
      const deniedRevealRes = await worker.request('deliverables.open', {
        absPath: outsideFile,
        relPath: 'outside.txt',
        mode: 'reveal'
      })
      assert.equal(deniedRevealRes.ok, false)
      assert.equal(deniedRevealRes.openedWith, 'reveal')
      assert.equal(deniedRevealRes.errorCode, 'outside_workspace_denied')
      if (linkCreated) {
        const escapedPath = path.join(linkDir, path.basename(outsideFile))
        const escapedRes = await worker.request('deliverables.open', {
          absPath: escapedPath,
          relPath: `escape-link/${path.basename(outsideFile)}`,
          mode: 'system'
        })
        assert.equal(escapedRes.ok, false)
        assert.equal(escapedRes.errorCode, 'outside_workspace_denied')
      }
      assert.equal(worker.host.callsOf('editor.open').length, 1)
    } finally {
      if (linkCreated) fs.rmSync(linkDir, { force: true })
      fs.rmSync(outsideDir, { recursive: true, force: true })
    }
    // Native settings change (without updateSettings RPC) also syncs prefs.json on next scan
    const prefsFile = path.join(fakeHome, '.orca', 'deliverables-radar', 'prefs.json')
    const nativeHost = mockHost({
      settings: { scanAgySessions: false, language: 'ja', themeMode: 'light' },
      results: {
        'workspace.readContext': {
          workspaceId: 'ws-1',
          branch: 'main',
          displayName: 'TestRepo',
          terminals: []
        },
        'workspace.list': {
          workspaces: [
            { id: 'ws-1', kind: 'folder', name: 'TestRepo', path: wsDir, branch: 'main', hostId: 'local' }
          ],
          truncated: false
        }
      }
    })
    const worker2 = await mountWorker(main, { host: nativeHost })
    await worker2.request('deliverables.scan', { theme: 'dark', forceRefresh: true })
    const syncedPrefs = JSON.parse(fs.readFileSync(prefsFile, 'utf8'))
    assert.equal(syncedPrefs.language, 'ja')
    assert.equal(syncedPrefs.themeMode, 'light')
    await worker2.deactivate()
    assert.deepEqual(worker.refusals, [])

    await worker.deactivate()
  } finally {
    if (prevUserProfile === undefined) delete process.env.USERPROFILE
    else process.env.USERPROFILE = prevUserProfile
    if (prevHome === undefined) delete process.env.HOME
    else process.env.HOME = prevHome
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('per-agent master switch disables right sidebar for that agent and re-enabling restores it', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-master-switch-'))
  const wsDir = path.join(tmpRoot, 'ws')
  const fakeHome = path.join(tmpRoot, 'home')
  const orcaData = path.join(tmpRoot, 'orca-data')
  const profileDir = path.join(orcaData, 'profiles', 'local-default')
  const prevOrcaData = process.env.ORCA_USER_DATA_PATH
  const prevUserProfile = process.env.USERPROFILE
  const prevHome = process.env.HOME
  try {
    fs.mkdirSync(wsDir, { recursive: true })
    fs.mkdirSync(path.join(fakeHome, '.gemini', 'config'), { recursive: true })
    fs.mkdirSync(profileDir, { recursive: true })
    fs.writeFileSync(path.join(wsDir, '最终报告.docx'), 'docx-bytes')

    const require = createRequire(import.meta.url)
    const { DatabaseSync } = require('node:sqlite')
    const ps = new DatabaseSync(path.join(profileDir, 'profile-state.db'))
    ps.exec('CREATE TABLE profile_state_documents (domain TEXT PRIMARY KEY, payload TEXT); CREATE TABLE profile_state_document_parts (domain TEXT, part_key TEXT, payload TEXT);')
    ps.prepare('INSERT INTO profile_state_documents VALUES (?, ?)').run(
      'workspaceSession',
      JSON.stringify({
        activeTabIdByWorktree: { 'ws-agy': 'structured-agent-session-sess-1' }
      })
    )
    ps.close()

    const ad = new DatabaseSync(path.join(orcaData, 'agent-session-domain.db'))
    ad.exec('CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT);')
    ad.prepare('INSERT INTO agent_session_records VALUES (?, ?)').run(
      'sess-1',
      JSON.stringify({
        provider: 'antigravity',
        providerConversationTitle: { providerSessionId: 'agy-conv-1' }
      })
    )
    ad.close()

    process.env.ORCA_USER_DATA_PATH = orcaData
    process.env.USERPROFILE = fakeHome
    process.env.HOME = fakeHome

    const host = mockHost({
      settings: {
        scanAgySessions: false,
        agentEnabled: { antigravity: true }
      },
      results: {
        'workspace.readContext': {
          workspaceId: 'ws-agy',
          branch: 'main',
          displayName: 'AgyRepo',
          terminals: []
        },
        'workspace.list': {
          workspaces: [
            { id: 'ws-agy', kind: 'folder', name: 'AgyRepo', path: wsDir, branch: 'main', hostId: 'local' }
          ],
          truncated: false
        }
      }
    })

    const worker = await mountWorker(main, { host })
    const enabledSnap = await worker.request('deliverables.scan', { theme: 'dark' })
    assert.equal(enabledSnap.disabledAgent ?? null, null)
    assert.equal(enabledSnap.historyDeliverables.some((d) => d.name === '最终报告.docx'), true)

    const offRes = await worker.request('deliverables.toggleAgentIntegration', {
      agentId: 'antigravity',
      enable: false
    })
    assert.equal(offRes.ok, true)
    assert.equal(offRes.integration.enabledAgents?.includes('antigravity') || false, false)

    const disabledSnap = await worker.request('deliverables.scan', { theme: 'dark' })
    assert.equal(disabledSnap.turnScope, 'disabled')
    assert.deepEqual(disabledSnap.disabledAgent, { id: 'antigravity', label: 'Antigravity' })
    assert.equal(disabledSnap.deliverables.length, 0)
    assert.equal(disabledSnap.historyDeliverables.length, 0)

    const onRes = await worker.request('deliverables.toggleAgentIntegration', {
      agentId: 'antigravity',
      enable: true
    })
    assert.equal(onRes.ok, true)
    assert.equal(onRes.integration.enabledAgents?.includes('antigravity'), true)
    assert.equal(fs.existsSync(path.join(fakeHome, '.gemini', 'config', 'hooks.json')), true)

    const restoredSnap = await worker.request('deliverables.scan', { theme: 'dark' })
    assert.equal(restoredSnap.disabledAgent ?? null, null)
    assert.equal(restoredSnap.historyDeliverables.some((d) => d.name === '最终报告.docx'), true)

    await worker.deactivate()
  } finally {
    if (prevOrcaData === undefined) delete process.env.ORCA_USER_DATA_PATH
    else process.env.ORCA_USER_DATA_PATH = prevOrcaData
    if (prevUserProfile === undefined) delete process.env.USERPROFILE
    else process.env.USERPROFILE = prevUserProfile
    if (prevHome === undefined) delete process.env.HOME
    else process.env.HOME = prevHome
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})
