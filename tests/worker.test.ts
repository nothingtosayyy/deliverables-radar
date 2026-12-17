import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from '../src/entries/worker'

test('separates current session vs history deliverables, freezes during working, and opens in Orca', async () => {
  const wsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-ws-'))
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

    // Disable filtering, filenameClickMode, and language via updateSettings
    const updated = await worker.request('deliverables.updateSettings', {
      filterProcessDeliverables: false,
      filenameClickMode: 'orca',
      language: 'en'
    })
    assert.equal(updated.ok, true)
    assert.equal(updated.settings.filterProcessDeliverables, false)
    assert.equal(updated.settings.filenameClickMode, 'orca')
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
      mode: 'system'
    })
    assert.equal(missingRes.ok, false)
    assert.equal(Object.values(missingRes).every((v) => v !== undefined), true)
    const outsideFile = path.join(os.tmpdir(), `dr-outside-${Date.now()}.txt`)
    fs.writeFileSync(outsideFile, 'outside')
    try {
      const deniedRes = await worker.request('deliverables.open', {
        absPath: outsideFile,
        relPath: 'outside.txt',
        mode: 'system'
      })
      assert.equal(deniedRes.ok, false)
      assert.equal(worker.host.callsOf('editor.open').length, 1)
    } finally {
      fs.rmSync(outsideFile, { force: true })
    }
    assert.deepEqual(worker.refusals, [])

    await worker.deactivate()
  } finally {
    fs.rmSync(wsDir, { recursive: true, force: true })
  }
})
