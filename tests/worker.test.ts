import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import childProcess from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { promisify } from 'node:util'

const nativeExecFile = childProcess.execFile
const fixtureExecFile = (file, args, options, callback) => {
  if (args.includes('agent') && args.includes('installed')) {
    queueMicrotask(() => callback(null, JSON.stringify({ result: { agents: [{ id: 'qoder' }, { id: 'antigravity' }] } }), ''))
    return { kill() {} }
  }
  return nativeExecFile(file, args, options, callback)
}
fixtureExecFile[promisify.custom] = (...args) => new Promise((resolve, reject) => {
  fixtureExecFile(...args, (error, stdout, stderr) => error ? reject(error) : resolve({ stdout, stderr }))
})
childProcess.execFile = fixtureExecFile
syncBuiltinESMExports()
let main
try { main = await import('../src/entries/worker') }
finally { childProcess.execFile = nativeExecFile; syncBuiltinESMExports() }

async function withWorkerScenario(settings, check) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-worker-correctness-'))
  const home = path.join(root, 'home')
  const ws = path.join(root, 'ws')
  const other = path.join(root, 'other')
  const data = path.join(root, 'orca-data')
  const profile = path.join(data, 'profiles', 'local-default')
  const env = Object.fromEntries(['HOME', 'USERPROFILE', 'APPDATA', 'ORCA_USER_DATA_PATH'].map((key) => [key, process.env[key]]))
  const workers = []
  let ps
  let domain
  try {
    for (const dir of [home, ws, other, profile]) fs.mkdirSync(dir, { recursive: true })
    Object.assign(process.env, { HOME: home, USERPROFILE: home, APPDATA: path.join(home, 'AppData', 'Roaming'), ORCA_USER_DATA_PATH: data })
    const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite')
    ps = new DatabaseSync(path.join(profile, 'profile-state.db'))
    ps.exec('CREATE TABLE profile_state_documents (domain TEXT PRIMARY KEY, payload TEXT); CREATE TABLE profile_state_document_parts (domain TEXT, part_key TEXT, payload TEXT);')
    ps.prepare('INSERT INTO profile_state_documents VALUES (?, ?)').run('workspaceSession', JSON.stringify({}))
    domain = new DatabaseSync(path.join(data, 'agent-session-domain.db'))
    domain.exec('CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT);')
    const scenario = {
      root, home, ws, other, activeWorkspace: 'ws-a',
      activateSession(id) {
        ps.prepare('UPDATE profile_state_documents SET payload = ? WHERE domain = ?').run(JSON.stringify({ activeTabIdByWorktree: { 'ws-a': `structured-agent-session-${id}` } }), 'workspaceSession')
        domain.prepare('INSERT OR REPLACE INTO agent_session_records VALUES (?, ?)').run(id, JSON.stringify({ provider: 'qoder', providerConversationTitle: { providerSessionId: id } }))
      },
      transcript(id, name) {
        const dir = path.join(home, '.qoder', 'projects', 'C--fake')
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(path.join(dir, `${id}.jsonl`), [
          { type: 'user', cwd: ws, timestamp: '2026-12-01T01:00:00Z', message: { role: 'user', content: '生成报告 docx' } },
          { type: 'assistant', cwd: ws, timestamp: '2026-12-01T01:00:01Z', message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: `${name} 已完成` }] } }
        ].map((r) => JSON.stringify(r)).join('\n'))
      },
      async mount(results = {}) {
        const host = mockHost({ settings: workers.at(-1)?.host.data().settings || settings, results: {
          'workspace.readContext': () => ({ workspaceId: scenario.activeWorkspace, displayName: 'TestRepo', branch: 'main', terminals: [] }),
          'workspace.list': { workspaces: [
            { id: 'ws-a', kind: 'folder', name: 'Current', path: ws, hostId: 'local', branch: 'main' },
            { id: 'ws-b', kind: 'folder', name: 'Other', path: other, hostId: 'local', branch: 'main' }
          ], truncated: false },
          ...results
        } })
        const worker = await mountWorker(main, { host })
        workers.push(worker)
        return worker
      }
    }
    await check(scenario)
  } finally {
    for (const worker of workers) await worker.deactivate()
    ps?.close()
    domain?.close()
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    fs.rmSync(root, { recursive: true, force: true })
  }
}

test('never freezes session A output under session B identity', async () => {
  await withWorkerScenario({ scanAgySessions: true, agentEnabled: { qoder: true } }, async (s) => {
    fs.writeFileSync(path.join(s.ws, 'report_a.docx'), 'a')
    fs.writeFileSync(path.join(s.ws, 'report_b.docx'), 'b')
    s.transcript('sess-a', 'report_a.docx')
    s.transcript('sess-b', 'report_b.docx')
    s.activateSession('sess-a')
    const worker = await s.mount()
    const a = await worker.request('deliverables.scan')
    assert.equal(a.conversationId, 'sess-a')
    assert.equal(a.deliverables.some((f) => f.name === 'report_a.docx'), true)
    s.activateSession('sess-b')
    await worker.emit('agent.status.changed', { workspaceId: 'ws-a', paneKey: 'pane-b', state: 'working', receivedAt: Date.now() })
    const b = await worker.request('deliverables.scan')
    assert.equal(b.conversationId, 'sess-b')
    assert.equal(b.deliverables.some((f) => f.name === 'report_a.docx'), false)
  })
})

test('does not publish another workspace when its background agent completes', async () => {
  await withWorkerScenario({ scanAgySessions: false }, async (s) => {
    fs.writeFileSync(path.join(s.ws, 'current_report.docx'), 'current')
    fs.writeFileSync(path.join(s.other, 'other_report.docx'), 'other')
    const worker = await s.mount()
    await worker.request('deliverables.scan')
    const count = worker.posts.length
    await worker.emit('agent.status.changed', { workspaceId: 'ws-b', paneKey: 'background', state: 'done', receivedAt: Date.now() })
    assert.equal(worker.posts.length, count)
    const current = await worker.request('deliverables.scan')
    assert.equal(current.workspaceId, 'ws-a')
  })
})

test('an older asynchronous scan cannot publish after a newer workspace scan', async () => {
  await withWorkerScenario({ scanAgySessions: false }, async (s) => {
    fs.writeFileSync(path.join(s.ws, 'old_report.docx'), 'old')
    fs.writeFileSync(path.join(s.other, 'new_report.docx'), 'new')
    let release
    let entered
    const waiting = new Promise((resolve) => { entered = resolve })
    let nextEntered
    const nextWaiting = new Promise((resolve) => { nextEntered = resolve })
    let calls = 0
    const worker = await s.mount({ 'workspace.readContext': () => {
      if (++calls === 1) return new Promise((resolve) => { release = resolve; entered() })
      nextEntered()
      return { workspaceId: 'ws-b', displayName: 'Other', branch: 'main', terminals: [] }
    } })
    const old = worker.request('deliverables.scan')
    await waiting
    const next = worker.request('deliverables.scan')
    await nextWaiting
    release({ workspaceId: 'ws-a', displayName: 'Current', branch: 'main', terminals: [] })
    const newer = await next
    assert.equal(newer.workspaceId, 'ws-b')
    const stale = await old
    assert.equal(stale.stale, true)
    const current = await worker.request('deliverables.scan')
    assert.equal(current.workspaceId, 'ws-b')
    assert.equal(worker.posts.some((p) => p.payload?.workspaceId === 'ws-a'), false)
  })
})

test('exact ignore preserves comma filenames and survives worker restart', async () => {
  await withWorkerScenario({ scanAgySessions: false }, async (s) => {
    const target = path.join(s.ws, '预算,终稿.docx')
    fs.writeFileSync(target, 'target')
    fs.writeFileSync(path.join(s.ws, '财务终稿.docx'), 'other')
    const worker = await s.mount()
    const result = await worker.request('deliverables.ignoreFile', { absPath: target, relPath: '预算,终稿.docx' })
    assert.equal(result.ok, true)
    const check = async (w) => {
      const snap = await w.request('deliverables.scan', { forceRefresh: true })
      assert.equal(snap.historyDeliverables.some((f) => f.name === '预算,终稿.docx'), false)
      assert.equal(snap.historyDeliverables.some((f) => f.name === '财务终稿.docx'), true)
    }
    await check(worker)
    const restarted = await s.mount()
    await check(restarted)
    await restarted.request('deliverables.unignoreFile', { pattern: result.ignoredPattern })
    assert.equal((await restarted.request('deliverables.scan')).historyDeliverables.length, 2)
  })
})

test('MCP and Hook preserve the full Worker index and deleted-record retention', async () => {
  await withWorkerScenario({ scanAgySessions: true, agentEnabled: { qoder: true } }, async (s) => {
    const target = path.join(s.ws, 'retained_report.docx')
    fs.writeFileSync(target, 'report')
    s.transcript('sess-retained', 'retained_report.docx')
    s.activateSession('sess-retained')
    const worker = await s.mount()
    const before = await worker.request('deliverables.scan')
    assert.equal(before.deliverables.some((f) => f.absPath === target), true)
    const hash = crypto.createHash('sha1').update(path.resolve(s.ws)).digest('hex').slice(0, 12)
    const index = path.join(s.home, '.orca', 'deliverables-radar', `${hash}.json`)
    const original = fs.readFileSync(index, 'utf8')
    fs.unlinkSync(target)
    const mcp = spawnSync(process.execPath, [path.resolve('src/entries/mcp-server.mjs')], {
      input: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'deliverables_summarize', arguments: { workspacePath: s.ws } } }) + '\n',
      encoding: 'utf8', env: { ...process.env, ORCA_CHAT_SCRATCH_DIR: path.join(s.root, 'scratch') }
    })
    assert.equal(mcp.status, 0, mcp.stderr)
    assert.equal(fs.readFileSync(index, 'utf8'), original)
    const hook = spawnSync(process.execPath, [path.resolve('src/entries/hook-bridge.mjs')], {
      input: JSON.stringify({ hookEventName: 'PostInvocation', cwd: s.ws }), encoding: 'utf8', env: process.env
    })
    assert.equal(hook.status, 0, hook.stderr)
    assert.equal(fs.readFileSync(index, 'utf8'), original)
    const restarted = await s.mount()
    const after = await restarted.request('deliverables.scan')
    assert.equal(after.deliverables.some((f) => f.absPath === target && f.missing), true)
  })
})

test('concurrent Agent toggles preserve both settings changes', async () => {
  await withWorkerScenario({ scanAgySessions: false, agentEnabled: { qoder: true, antigravity: true } }, async (s) => {
    fs.mkdirSync(path.join(s.home, '.qoder'))
    fs.mkdirSync(path.join(s.home, '.gemini/config'), { recursive: true })
    const worker = await s.mount()
    const results = await Promise.all(['qoder', 'antigravity'].map((agentId) => worker.request('deliverables.toggleAgentIntegration', { agentId, enable: false })))
    assert.equal(results.every((result) => result.ok), true)
    assert.equal(worker.host.data().settings.agentEnabled.qoder, false)
    assert.equal(worker.host.data().settings.agentEnabled.antigravity, false)
  })
})

test('disk indexes reject corrupt shapes and never reuse persisted SVG markup', async () => {
  await withWorkerScenario({ scanAgySessions: true, agentEnabled: { qoder: true } }, async (s) => {
    const target = path.join(s.ws, 'retained_report.docx')
    fs.writeFileSync(target, 'report')
    s.transcript('sess-index', 'retained_report.docx')
    s.activateSession('sess-index')
    const first = await s.mount()
    const before = await first.request('deliverables.scan')
    const hash = crypto.createHash('sha1').update(path.resolve(s.ws)).digest('hex').slice(0, 12)
    const index = path.join(s.home, '.orca', 'deliverables-radar', `${hash}.json`)
    fs.unlinkSync(target)
    for (const corrupted of [null, { ...before, deliverables: {} }, { ...before, workspacePath: s.other }]) {
      fs.writeFileSync(index, JSON.stringify(corrupted))
      const worker = await s.mount()
      const result = await worker.request('deliverables.scan')
      assert.equal(result.deliverables.some((f) => f.absPath === target), false)
    }
    const unsafe = '<svg onload="alert(1)"><script>alert(1)</script></svg>'
    fs.writeFileSync(index, JSON.stringify({ ...before, icons: Object.fromEntries(Object.keys(before.icons).map((key) => [key, unsafe])) }))
    const worker = await s.mount()
    const result = await worker.request('deliverables.scan')
    assert.equal(result.deliverables.some((f) => f.absPath === target && f.missing), true)
    assert.equal(JSON.stringify(result.icons).includes('alert(1)'), false)
  })
})

test('Orca settings failure restores integration config, preferences and backups', async () => {
  await withWorkerScenario({ scanAgySessions: false }, async (s) => {
    const dir = path.join(s.home, '.qoder')
    fs.mkdirSync(dir)
    const config = path.join(dir, 'settings.json')
    fs.writeFileSync(config, '{"model":"keep"}')
    const worker = await s.mount({ 'settings.set': () => { throw new Error('settings persistence failed') } })
    const result = await worker.request('deliverables.toggleAgentIntegration', { agentId: 'qoder', enable: true })
    assert.equal(result.ok, false)
    assert.match(result.error, /settings persistence failed/)
    assert.equal(fs.readFileSync(config, 'utf8'), '{"model":"keep"}')
    assert.equal(fs.existsSync(`${config}.bak-deliverables`), false)
    assert.equal(fs.existsSync(path.join(dir, 'mcp.json')), false)
    const prefs = path.join(s.home, '.orca/deliverables-radar/prefs.json')
    assert.equal(fs.existsSync(prefs), false)
  })
})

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

    // Disable filtering, filenameClickMode, themeMode, cardSize, and language via updateSettings
    const updated = await worker.request('deliverables.updateSettings', {
      filterProcessDeliverables: false,
      filenameClickMode: 'orca',
      themeMode: 'dark',
      cardSize: 'compact',
      language: 'en'
    })
    assert.equal(updated.ok, true)
    assert.equal(updated.settings.filterProcessDeliverables, false)
    assert.equal(updated.settings.filenameClickMode, 'orca')
    assert.equal(updated.settings.themeMode, 'dark')
    assert.equal(updated.settings.cardSize, 'compact')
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

test('groups older transcript turns into historyGroups ahead of workspace fallback', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-hist-groups-'))
  const wsDir = path.join(tmpRoot, 'ws')
  const fakeHome = path.join(tmpRoot, 'home')
  const prevUserProfile = process.env.USERPROFILE
  const prevHome = process.env.HOME
  const prevAppData = process.env.APPDATA
  try {
    fs.mkdirSync(wsDir, { recursive: true })
    const projDir = path.join(fakeHome, '.qoder', 'projects', 'C--fake')
    fs.mkdirSync(projDir, { recursive: true })
    const f1 = path.join(wsDir, '架构图.html')
    const f2 = path.join(wsDir, '预算表.xlsx')
    const f3 = path.join(wsDir, '旧方案.docx')
    const f4 = path.join(wsDir, '遗留笔记.md')
    fs.writeFileSync(f1, '<html></html>')
    fs.writeFileSync(f2, 'xlsx')
    fs.writeFileSync(f3, 'docx')
    fs.writeFileSync(f4, '# legacy')
    const lines = [
      { type: 'user', timestamp: '2026-12-01T01:00:00.000Z', cwd: wsDir, message: { role: 'user', content: '起草旧方案 docx' } },
      { type: 'assistant', timestamp: '2026-12-01T01:00:05.000Z', cwd: wsDir, message: { role: 'assistant', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'Write', input: { file_path: f3 } }] } },
      { type: 'assistant', timestamp: '2026-12-01T01:00:08.000Z', cwd: wsDir, message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: '已完成 旧方案.docx' }] } },
      { type: 'user', timestamp: '2026-12-01T02:00:00.000Z', cwd: wsDir, message: { role: 'user', content: '整理预算表 xlsx' } },
      { type: 'assistant', timestamp: '2026-12-01T02:00:05.000Z', cwd: wsDir, message: { role: 'assistant', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't2', name: 'Write', input: { file_path: f2 } }] } },
      { type: 'assistant', timestamp: '2026-12-01T02:00:08.000Z', cwd: wsDir, message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: '已完成 预算表.xlsx' }] } },
      { type: 'user', timestamp: '2026-12-01T03:00:00.000Z', cwd: wsDir, message: { role: 'user', content: '绘制架构图 html' } },
      { type: 'assistant', timestamp: '2026-12-01T03:00:05.000Z', cwd: wsDir, message: { role: 'assistant', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't3', name: 'Write', input: { file_path: f1 } }] } },
      { type: 'assistant', timestamp: '2026-12-01T03:00:08.000Z', cwd: wsDir, message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: '已完成 架构图.html' }] } }
    ]
    fs.writeFileSync(path.join(projDir, 'sess-3turns.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n'), 'utf8')

    process.env.USERPROFILE = fakeHome
    process.env.HOME = fakeHome
    process.env.APPDATA = path.join(fakeHome, 'AppData', 'Roaming')

    const host = mockHost({
      settings: { scanAgySessions: true, filterProcessDeliverables: true },
      results: {
        'workspace.readContext': { workspaceId: 'ws-h', branch: 'main', displayName: 'HistRepo', terminals: [] },
        'workspace.list': {
          workspaces: [{ id: 'ws-h', kind: 'folder', name: 'HistRepo', path: wsDir, branch: 'main', hostId: 'local' }],
          truncated: false
        }
      }
    })
    const worker = await mountWorker(main, { host })
    const snap = await worker.request('deliverables.scan', { theme: 'light', forceRefresh: true })
    assert.deepEqual(snap.deliverables.map((d) => d.name), ['架构图.html'])
    assert.ok(Array.isArray(snap.historyGroups) && snap.historyGroups.length === 3)
    assert.equal(snap.historyGroups![0].source, 'turn')
    assert.ok(snap.historyGroups![0].label.includes('整理预算表'))
    assert.deepEqual(snap.historyGroups![0].items.map((d) => d.name), ['预算表.xlsx'])
    assert.equal(snap.historyGroups![1].source, 'turn')
    assert.ok(snap.historyGroups![1].label.includes('起草旧方案'))
    assert.deepEqual(snap.historyGroups![1].items.map((d) => d.name), ['旧方案.docx'])
    assert.equal(snap.historyGroups![2].source, 'workspace')
    assert.deepEqual(snap.historyGroups![2].items.map((d) => d.name), ['遗留笔记.md'])
    assert.deepEqual(
      snap.historyDeliverables.map((d) => d.name),
      snap.historyGroups!.flatMap((g) => g.items.map((d) => d.name))
    )
    await worker.deactivate()
  } finally {
    if (prevUserProfile === undefined) delete process.env.USERPROFILE
    else process.env.USERPROFILE = prevUserProfile
    if (prevHome === undefined) delete process.env.HOME
    else process.env.HOME = prevHome
    if (prevAppData === undefined) delete process.env.APPDATA
    else process.env.APPDATA = prevAppData
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('deliverables.ignoreFile appends normalized relPath to extraExcludedGlobs and filters it out', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-ignore-file-'))
  const wsDir = path.join(tmpRoot, 'ws')
  const fakeHome = path.join(tmpRoot, 'home')
  const prevUserProfile = process.env.USERPROFILE
  const prevHome = process.env.HOME
  try {
    fs.mkdirSync(path.join(wsDir, 'docs'), { recursive: true })
    fs.mkdirSync(fakeHome, { recursive: true })
    fs.writeFileSync(path.join(wsDir, 'docs', 'noise.md'), '# noise')
    fs.writeFileSync(path.join(wsDir, 'docs', 'keep.md'), '# keep')
    process.env.USERPROFILE = fakeHome
    process.env.HOME = fakeHome

    const host = mockHost({
      settings: { scanAgySessions: false, extraExcludedGlobs: 'draft/' },
      results: {
        'workspace.readContext': { workspaceId: 'ws-i', branch: 'main', displayName: 'IgnoreRepo', terminals: [] },
        'workspace.list': {
          workspaces: [{ id: 'ws-i', kind: 'folder', name: 'IgnoreRepo', path: wsDir, branch: 'main', hostId: 'local' }],
          truncated: false
        }
      }
    })
    const worker = await mountWorker(main, { host })
    const before = await worker.request('deliverables.scan', { theme: 'light' })
    assert.equal(before.historyDeliverables.some((d) => d.name === 'noise.md'), true)

    const ig1 = await worker.request('deliverables.ignoreFile', { relPath: '.\\docs\\noise.md' })
    assert.equal(ig1.ok, true)
    assert.equal(ig1.ignoredPattern, 'docs/noise.md')

    // Calling again should not duplicate the pattern
    const ig2 = await worker.request('deliverables.ignoreFile', { relPath: 'docs/noise.md' })
    assert.equal(ig2.ok, true)

    const after = await worker.request('deliverables.scan', { theme: 'light', forceRefresh: true })
    assert.equal(after.historyDeliverables.some((d) => d.name === 'noise.md'), false)
    assert.equal(after.historyDeliverables.some((d) => d.name === 'keep.md'), true)
    await worker.deactivate()
  } finally {
    if (prevUserProfile === undefined) delete process.env.USERPROFILE
    else process.env.USERPROFILE = prevUserProfile
    if (prevHome === undefined) delete process.env.HOME
    else process.env.HOME = prevHome
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('deliverables.ignoreFile with absPath ignores only that file and unignoreFile restores it', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-exact-ignore-'))
  const wsDir = path.join(tmpRoot, 'ws')
  const fakeHome = path.join(tmpRoot, 'home')
  const prevUserProfile = process.env.USERPROFILE
  const prevHome = process.env.HOME
  try {
    fs.mkdirSync(path.join(wsDir, 'sub'), { recursive: true })
    fs.mkdirSync(fakeHome, { recursive: true })
    const rootDoc = path.join(wsDir, 'notes.md')
    const nestedDoc = path.join(wsDir, 'sub', 'notes.md')
    fs.writeFileSync(rootDoc, '# root notes')
    fs.writeFileSync(nestedDoc, '# nested notes')
    process.env.USERPROFILE = fakeHome
    process.env.HOME = fakeHome

    const host = mockHost({
      settings: { scanAgySessions: false, chatCardMaxItems: 6 },
      results: {
        'workspace.readContext': { workspaceId: 'ws-e', branch: 'main', displayName: 'ExactRepo', terminals: [] },
        'workspace.list': {
          workspaces: [{ id: 'ws-e', kind: 'folder', name: 'ExactRepo', path: wsDir, branch: 'main', hostId: 'local' }],
          truncated: false
        }
      }
    })
    const worker = await mountWorker(main, { host })
    const before = await worker.request('deliverables.scan', { theme: 'light' })
    assert.equal(before.settings.chatCardMaxItems, 6)
    assert.equal(before.historyDeliverables.length, 2)

    const ig = await worker.request('deliverables.ignoreFile', {
      relPath: 'notes.md',
      absPath: rootDoc
    })
    assert.equal(ig.ok, true)
    assert.ok(ig.ignoredPattern.startsWith('file:'))

    const during = await worker.request('deliverables.scan', { theme: 'light', forceRefresh: true })
    assert.equal(during.historyDeliverables.some((d) => d.relPath === 'notes.md'), false)
    assert.equal(during.historyDeliverables.some((d) => d.relPath.replace(/\\/g, '/') === 'sub/notes.md'), true)
    assert.ok((during.settings.extraExcludedGlobs || []).includes(ig.ignoredPattern))

    const restored = await worker.request('deliverables.unignoreFile', { pattern: ig.ignoredPattern })
    assert.equal(restored.ok, true)
    const after = await worker.request('deliverables.scan', { theme: 'light', forceRefresh: true })
    assert.equal(after.historyDeliverables.length, 2)
    await worker.deactivate()
  } finally {
    if (prevUserProfile === undefined) delete process.env.USERPROFILE
    else process.env.USERPROFILE = prevUserProfile
    if (prevHome === undefined) delete process.env.HOME
    else process.env.HOME = prevHome
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('agent.status.changed refreshes Bot workspace when matching via workspaceListId and hides Bot internal files', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-bot-worker-'))
  const botWs = path.join(tmpRoot, '.orca', 'bots', 'bot-1')
  const fakeHome = path.join(tmpRoot, 'home')
  const prevUserProfile = process.env.USERPROFILE
  const prevHome = process.env.HOME
  const prevAppData = process.env.APPDATA
  try {
    fs.mkdirSync(path.join(botWs, 'memory', 'journal'), { recursive: true })
    fs.mkdirSync(fakeHome, { recursive: true })
    fs.writeFileSync(path.join(botWs, 'bot.json'), '{"name":"bot-1"}')
    fs.writeFileSync(path.join(botWs, 'AGENTS.md'), '# bot rules')
    fs.writeFileSync(path.join(botWs, 'MEMORY.md'), '# bot memory')
    fs.writeFileSync(path.join(botWs, 'memory', 'journal', '2026-12.md'), '# journal')

    process.env.USERPROFILE = fakeHome
    process.env.HOME = fakeHome
    process.env.APPDATA = path.join(fakeHome, 'AppData', 'Roaming')

    const host = mockHost({
      settings: { scanAgySessions: false, filterProcessDeliverables: true },
      results: {
        'workspace.readContext': { workspaceId: 'ws-bot', branch: 'main', displayName: 'Bot', terminals: [] },
        'workspace.list': {
          workspaces: [{ id: 'ws-bot', kind: 'folder', name: 'Bot', path: botWs, branch: 'main', hostId: 'local' }],
          truncated: false
        }
      }
    })
    const worker = await mountWorker(main, { host })
    const initial = await worker.request('deliverables.scan', { theme: 'dark', forceRefresh: true })
    assert.equal(initial.deliverables.length, 0)
    assert.equal(initial.historyDeliverables.some((d) => d.name === 'bot.json'), false)
    assert.equal(initial.historyDeliverables.some((d) => d.name === '2026-12.md'), false)
    assert.equal(initial.others.some((d) => d.name === 'bot.json'), false)
    assert.equal(initial.others.some((d) => d.name === '2026-12.md'), false)

    const postsBefore = worker.posts.length
    const outReport = path.join(botWs, '交付报告.docx')
    fs.writeFileSync(outReport, 'docx-v1')
    await worker.emit('agent.status.changed', {
      workspaceId: null,
      workspaceListId: 'ws-bot',
      paneKey: 'bot-pane',
      state: 'working',
      receivedAt: Date.now()
    })
    await worker.emit('agent.status.changed', {
      workspaceId: null,
      workspaceListId: 'ws-bot',
      paneKey: 'bot-pane',
      state: 'done',
      receivedAt: Date.now()
    })
    assert.equal(worker.posts.length > postsBefore, true)
    const lastPost = worker.posts[worker.posts.length - 1]
    assert.equal(lastPost.event, 'deliverables.updated')
    const last = lastPost.payload as { historyDeliverables: Array<{ name: string }> }
    assert.equal(last.historyDeliverables.some((d) => d.name === '交付报告.docx'), true)
    assert.equal(last.historyDeliverables.some((d) => d.name === 'MEMORY.md'), false)
    await worker.deactivate()
  } finally {
    if (prevUserProfile === undefined) delete process.env.USERPROFILE
    else process.env.USERPROFILE = prevUserProfile
    if (prevHome === undefined) delete process.env.HOME
    else process.env.HOME = prevHome
    if (prevAppData === undefined) delete process.env.APPDATA
    else process.env.APPDATA = prevAppData
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('switching to missing/remote workspace returns non-stale empty snapshot and ignoreFile syncs extraExcludedGlobs to prefs.json', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-worker-batch1-'))
  const ws = path.join(tmpRoot, 'ws')
  fs.mkdirSync(ws, { recursive: true })
  const docPath = path.join(ws, 'spec.docx')
  fs.writeFileSync(docPath, 'docx')

  const prevUserProfile = process.env.USERPROFILE
  const prevHome = process.env.HOME
  const prevAppData = process.env.APPDATA
  try {
    const fakeHome = path.join(tmpRoot, 'home')
    fs.mkdirSync(fakeHome, { recursive: true })
    process.env.USERPROFILE = fakeHome
    process.env.HOME = fakeHome
    process.env.APPDATA = path.join(fakeHome, 'AppData', 'Roaming')

    const prefsDir = path.join(fakeHome, '.orca', 'deliverables-radar')
    fs.mkdirSync(prefsDir, { recursive: true })
    fs.writeFileSync(path.join(prefsDir, 'prefs.json'), '{corrupt', 'utf8')

    const host = mockHost({
      settings: { scanAgySessions: false, filterProcessDeliverables: true },
      results: {
        'workspace.readContext': { workspaceId: 'ws-local', branch: 'main', displayName: 'Local', terminals: [] },
        'workspace.list': {
          workspaces: [
            { id: 'ws-local', kind: 'folder', name: 'Local', path: ws, branch: 'main', hostId: 'local' },
            { id: 'ws-remote', kind: 'folder', name: 'Remote', path: '', branch: 'main', hostId: 'ssh-box' }
          ],
          truncated: false
        }
      }
    })
    const worker = await mountWorker(main, { host })
    const localSnap = await worker.request('deliverables.scan', { workspaceId: 'ws-local', theme: 'dark', forceRefresh: true })
    assert.equal(localSnap.stale || false, false)

    const ignored = await worker.request('deliverables.ignoreFile', { absPath: docPath, relPath: 'spec.docx' })
    assert.equal(ignored.ok, true)
    const prefs = JSON.parse(fs.readFileSync(path.join(prefsDir, 'prefs.json'), 'utf8'))
    assert.ok(Array.isArray(prefs.extraExcludedGlobs))
    assert.equal(prefs.extraExcludedGlobs.some((p: string) => p.toLowerCase().includes('spec.docx')), true)

    const remoteSnap = await worker.request('deliverables.scan', { workspaceId: 'ws-remote', theme: 'dark', forceRefresh: true })
    assert.equal(remoteSnap.stale || false, false)
    assert.equal(remoteSnap.turnScope, 'empty')
    assert.equal(remoteSnap.workspaceId, 'ws-remote')

    await worker.deactivate()
  } finally {
    if (prevUserProfile === undefined) delete process.env.USERPROFILE
    else process.env.USERPROFILE = prevUserProfile
    if (prevHome === undefined) delete process.env.HOME
    else process.env.HOME = prevHome
    if (prevAppData === undefined) delete process.env.APPDATA
    else process.env.APPDATA = prevAppData
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('deliverables.togglePin persists pinned deliverables and Bot workspace tracks newCount + markSeen', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-pin-bot-'))
  const botWs = path.join(tmpRoot, '.orca', 'bots', 'bot-pin')
  fs.mkdirSync(botWs, { recursive: true })
  const oldDoc = path.join(botWs, '基线方案.docx')
  fs.writeFileSync(oldDoc, 'v1')
  const past = new Date(Date.now() - 60_000)
  fs.utimesSync(oldDoc, past, past)

  const prevUserProfile = process.env.USERPROFILE
  const prevHome = process.env.HOME
  const prevAppData = process.env.APPDATA
  try {
    const fakeHome = path.join(tmpRoot, 'home')
    fs.mkdirSync(fakeHome, { recursive: true })
    process.env.USERPROFILE = fakeHome
    process.env.HOME = fakeHome
    process.env.APPDATA = path.join(fakeHome, 'AppData', 'Roaming')

    const host = mockHost({
      settings: { scanAgySessions: false, filterProcessDeliverables: true },
      results: {
        'workspace.readContext': { workspaceId: 'ws-bot-pin', branch: 'main', displayName: 'BotPin', terminals: [] },
        'workspace.list': {
          workspaces: [{ id: 'ws-bot-pin', kind: 'folder', name: 'BotPin', path: botWs, branch: 'main', hostId: 'local' }],
          truncated: false
        }
      }
    })
    const worker = await mountWorker(main, { host })

    // 1. First scan establishes Bot seen baseline (newCount === 0)
    const first = await worker.request('deliverables.scan', { workspaceId: 'ws-bot-pin', theme: 'dark', forceRefresh: true })
    assert.equal(first.isBotWorkspace, true)
    assert.equal(first.newCount, 0)

    // 2. Pin oldDoc and verify it appears in pinnedDeliverables
    const pinRes = await worker.request('deliverables.togglePin', { absPath: oldDoc, pinned: true })
    assert.equal(pinRes.ok, true)
    assert.equal(pinRes.pinned, true)
    const afterPin = await worker.request('deliverables.scan', { workspaceId: 'ws-bot-pin', theme: 'dark', forceRefresh: true })
    assert.equal(afterPin.pinnedDeliverables?.length, 1)
    assert.equal(afterPin.pinnedDeliverables?.[0].name, '基线方案.docx')
    assert.equal(afterPin.pinnedDeliverables?.[0].pinned, true)

    // 3. Create a brand-new background Bot output (mtime in future relative to baseline)
    const newDoc = path.join(botWs, '定时日报.docx')
    fs.writeFileSync(newDoc, 'fresh-report')
    const future = new Date(Date.now() + 5000)
    fs.utimesSync(newDoc, future, future)
    const withNew = await worker.request('deliverables.scan', { workspaceId: 'ws-bot-pin', theme: 'dark', forceRefresh: true })
    assert.equal(withNew.newCount, 1)
    assert.equal(withNew.historyDeliverables.some((d) => d.name === '定时日报.docx' && d.isNew === true), true)

    // 4. Mark seen resets newCount to 0 (with future timestamp slightly backdated to now)
    fs.utimesSync(newDoc, new Date(Date.now() - 1000), new Date(Date.now() - 1000))
    const seenRes = await worker.request('deliverables.markSeen', { workspaceId: 'ws-bot-pin' })
    assert.equal(seenRes.ok, true)
    const afterSeen = await worker.request('deliverables.scan', { workspaceId: 'ws-bot-pin', theme: 'dark', forceRefresh: true })
    assert.equal(afterSeen.newCount, 0)

    // 5. Unpin removes it from pinnedDeliverables
    const unpinRes = await worker.request('deliverables.togglePin', { absPath: oldDoc, pinned: false })
    assert.equal(unpinRes.ok, true)
    assert.equal(unpinRes.pinned, false)
    const afterUnpin = await worker.request('deliverables.scan', { workspaceId: 'ws-bot-pin', theme: 'dark', forceRefresh: true })
    assert.equal(afterUnpin.pinnedDeliverables?.length, 0)

    await worker.deactivate()
  } finally {
    if (prevUserProfile === undefined) delete process.env.USERPROFILE
    else process.env.USERPROFILE = prevUserProfile
    if (prevHome === undefined) delete process.env.HOME
    else process.env.HOME = prevHome
    if (prevAppData === undefined) delete process.env.APPDATA
    else process.env.APPDATA = prevAppData
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  }
})
