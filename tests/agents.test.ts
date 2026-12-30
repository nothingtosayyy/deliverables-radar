import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { assert, test } from 'orca/testing'
import { collectDeliverableTurnGroups } from '../src/core/collector.mjs'
import { AGENT_CATALOG } from '../src/core/agents/catalog.mjs'
import { discoverAgentTranscripts } from '../src/core/agents/locator.mjs'
import { discoverOpencodeCandidates } from '../src/core/agents/opencode.mjs'

test('catalog covers every Orca-supported agent id', () => {
  const expected = [
    'claude', 'codebuddy', 'codex', 'qoder', 'qoder-cn', 'qwen-code', 'gemini', 'antigravity',
    'amp', 'command-code', 'opencode', 'opencode2', 'pi', 'mimo-code', 'droid', 'grok', 'devin',
    'omp', 'prime-agent', 'copilot', 'cursor', 'kimi', 'muse', 'zcode', 'dsh', 'jcode', 'kiro', 'hermes'
  ]
  assert.equal(AGENT_CATALOG.length, expected.length)
  const ids = new Set(AGENT_CATALOG.map((a) => a.id))
  for (const id of expected) assert.equal(ids.has(id), true, `missing agent ${id}`)
  for (const entry of AGENT_CATALOG) assert.ok(['L0', 'L1', 'L2'].includes(entry.level))
})

test('discovers and parses Claude Code transcripts from ~/.claude/projects', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-claude-home-'))
  try {
    const ws = path.join(fakeHome, 'ws')
    const sessionDir = path.join(fakeHome, '.claude', 'projects', 'C--fake-ws')
    fs.mkdirSync(ws, { recursive: true })
    fs.mkdirSync(sessionDir, { recursive: true })
    const doc = path.join(ws, '方案.docx')
    fs.writeFileSync(doc, 'docx')
    const transcript = path.join(sessionDir, 'claude-sess.jsonl')
    const lines = [
      { type: 'user', timestamp: '2000-01-01T00:00:00.000Z', message: { role: 'user', content: '生成方案 docx' } },
      {
        type: 'assistant',
        timestamp: '2000-01-01T00:00:05.000Z',
        message: {
          role: 'assistant',
          stop_reason: 'tool_use',
          content: [{ type: 'tool_use', id: 'c1', name: 'Write', input: { file_path: doc, content: 'x' } }]
        }
      },
      {
        type: 'user',
        timestamp: '2000-01-01T00:00:06.000Z',
        message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'c1', content: 'ok' }] }
      },
      {
        type: 'assistant',
        timestamp: '2000-01-01T00:00:07.000Z',
        message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: '已完成 方案.docx' }] }
      }
    ]
      .map((o) => JSON.stringify(o))
      .join('\n')
    fs.writeFileSync(transcript, lines, 'utf8')

    const found = discoverAgentTranscripts({ home: fakeHome })
    assert.equal(found.some((c) => c.agentId === 'claude' && c.transcriptPath === transcript), true)

    const grouped = collectDeliverableTurnGroups({ workspacePath: ws, home: fakeHome, onlyCompletedTurns: true })
    assert.equal(grouped.conversationId, 'claude-sess')
    assert.equal(grouped.groups[0].candidates.some((c) => c.name === '方案.docx'), true)
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true })
  }
})

test('discovers and parses Codex rollout transcripts with apply_patch and task_complete', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-codex-home-'))
  try {
    const ws = path.join(fakeHome, 'ws')
    const sessionDir = path.join(fakeHome, '.codex', 'sessions', '2026', '01', '01')
    fs.mkdirSync(ws, { recursive: true })
    fs.mkdirSync(sessionDir, { recursive: true })
    const doc = path.join(ws, '汇报.docx')
    const transcript = path.join(sessionDir, 'rollout-2026-01-01-codex-1.jsonl')
    const lines = [
      { timestamp: '2000-01-01T00:00:00.000Z', type: 'session_meta', payload: { session_id: 'codex-1', cwd: ws } },
      {
        timestamp: '2000-01-01T00:00:01.000Z',
        type: 'response_item',
        payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '导出汇报 docx' }] }
      },
      {
        timestamp: '2000-01-01T00:00:02.000Z',
        type: 'response_item',
        payload: {
          type: 'custom_tool_call',
          name: 'apply_patch',
          input: `*** Begin Patch\n*** Add File: ${doc}\n+hello\n*** End Patch`
        }
      },
      {
        timestamp: '2000-01-01T00:00:03.000Z',
        type: 'response_item',
        payload: {
          type: 'function_call',
          name: 'shell',
          arguments: JSON.stringify({ command: 'python gen.py --out report' })
        }
      },
      {
        timestamp: '2000-01-01T00:00:04.000Z',
        type: 'response_item',
        payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '已完成 汇报.docx' }] }
      },
      {
        timestamp: '2000-01-01T00:00:05.000Z',
        type: 'event_msg',
        payload: { type: 'task_complete', last_agent_message: null }
      }
    ]
      .map((o) => JSON.stringify(o))
      .join('\n')
    fs.writeFileSync(transcript, lines, 'utf8')

    const found = discoverAgentTranscripts({ home: fakeHome })
    assert.equal(found.some((c) => c.agentId === 'codex'), true)

    const grouped = collectDeliverableTurnGroups({ workspacePath: ws, home: fakeHome, onlyCompletedTurns: true })
    assert.equal(grouped.groups.length, 1)
    assert.equal(grouped.groups[0].userPrompt, '导出汇报 docx')
    assert.equal(grouped.groups[0].candidates.some((c) => c.name === '汇报.docx'), true)
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true })
  }
})

test('discovers and parses Gemini CLI chat JSON transcripts', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-gemini-home-'))
  try {
    const ws = path.join(fakeHome, 'ws')
    const chatsDir = path.join(fakeHome, '.gemini', 'tmp', 'abc123', 'chats')
    fs.mkdirSync(ws, { recursive: true })
    fs.mkdirSync(chatsDir, { recursive: true })
    const sheet = path.join(ws, '数据.xlsx')
    fs.writeFileSync(sheet, 'xlsx')
    const transcript = path.join(chatsDir, 'session-2026-01-01.json')
    fs.writeFileSync(
      transcript,
      JSON.stringify({
        sessionId: 'gem-1',
        messages: [
          { id: '1', type: 'user', timestamp: '2000-01-01T00:00:00.000Z', content: '生成数据表格 xlsx' },
          {
            id: '2',
            type: 'gemini',
            timestamp: '2000-01-01T00:00:02.000Z',
            content: '',
            toolCalls: [{ id: 'g1', name: 'write_file', args: { file_path: sheet } }]
          },
          { id: '3', type: 'gemini', timestamp: '2000-01-01T00:00:03.000Z', content: '已完成 数据.xlsx' }
        ]
      }),
      'utf8'
    )

    const found = discoverAgentTranscripts({ home: fakeHome })
    assert.equal(found.some((c) => c.agentId === 'gemini' && c.transcriptPath === transcript), true)

    const grouped = collectDeliverableTurnGroups({ workspacePath: ws, home: fakeHome, onlyCompletedTurns: true })
    assert.equal(grouped.groups.length, 1)
    assert.equal(grouped.groups[0].candidates.some((c) => c.name === '数据.xlsx'), true)
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true })
  }
})

test('discovers and parses OpenCode SQLite sessions', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-opencode-home-'))
  try {
    const ws = path.join(fakeHome, 'ws')
    const dbDir = path.join(fakeHome, '.local', 'share', 'opencode')
    fs.mkdirSync(ws, { recursive: true })
    fs.mkdirSync(dbDir, { recursive: true })
    const doc = path.join(ws, '方案.html')
    const dbPath = path.join(dbDir, 'opencode-test.db')
    const require = createRequire(import.meta.url)
    const { DatabaseSync } = require('node:sqlite')
    const db = new DatabaseSync(dbPath)
    db.exec(`
      CREATE TABLE session (id TEXT, directory TEXT, time_updated INTEGER);
      CREATE TABLE message (id TEXT, session_id TEXT, time_created INTEGER, data TEXT);
      CREATE TABLE part (id TEXT, message_id TEXT, session_id TEXT, time_created INTEGER, data TEXT);
    `)
    db.prepare('INSERT INTO session VALUES (?, ?, ?)').run('ses_test', ws, Date.now())
    db.prepare('INSERT INTO message VALUES (?, ?, ?, ?)').run(
      'msg_user',
      'ses_test',
      1000,
      JSON.stringify({ role: 'user', time: { created: 1000 } })
    )
    db.prepare('INSERT INTO part VALUES (?, ?, ?, ?, ?)').run(
      'p1',
      'msg_user',
      'ses_test',
      1001,
      JSON.stringify({ type: 'text', text: '生成页面 html' })
    )
    db.prepare('INSERT INTO message VALUES (?, ?, ?, ?)').run(
      'msg_asst',
      'ses_test',
      2000,
      JSON.stringify({ role: 'assistant', finish: 'stop', time: { created: 2000, completed: 2100 } })
    )
    db.prepare('INSERT INTO part VALUES (?, ?, ?, ?, ?)').run(
      'p2',
      'msg_asst',
      'ses_test',
      2001,
      JSON.stringify({
        type: 'tool',
        tool: 'apply_patch',
        state: { status: 'completed', input: { patchText: `*** Begin Patch\n*** Add File: ${doc}\n+x\n*** End Patch` } }
      })
    )
    db.prepare('INSERT INTO part VALUES (?, ?, ?, ?, ?)').run(
      'p3',
      'msg_asst',
      'ses_test',
      2002,
      JSON.stringify({ type: 'text', text: '已完成 方案.html' })
    )
    db.close()

    const grouped = collectDeliverableTurnGroups({ workspacePath: ws, home: fakeHome, onlyCompletedTurns: true })
    assert.equal(grouped.conversationId, 'ses_test')
    assert.equal(grouped.groups.length, 1)
    assert.equal(grouped.groups[0].candidates.some((c) => c.name === '方案.html'), true)
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true })
  }
})

test('discovers and parses OpenCode v2 SQLite sessions (session_v2)', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-opencode-v2-home-'))
  try {
    const ws = path.join(fakeHome, 'ws')
    const dbDir = path.join(fakeHome, '.local', 'share', 'opencode')
    fs.mkdirSync(ws, { recursive: true })
    fs.mkdirSync(dbDir, { recursive: true })
    const doc = path.join(ws, '算力汇报.docx')
    fs.writeFileSync(doc, 'docx')
    const dbPath = path.join(dbDir, 'opencode.db')
    const require = createRequire(import.meta.url)
    const { DatabaseSync } = require('node:sqlite')
    const db = new DatabaseSync(dbPath)
    db.exec(`
      CREATE TABLE session_v2 (id TEXT PRIMARY KEY, directory TEXT, title TEXT, time_created INTEGER, time_updated INTEGER, idle_outcome TEXT);
      CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, time_updated INTEGER, data TEXT);
      CREATE TABLE session_part (id TEXT PRIMARY KEY, message_id TEXT, session_id TEXT, ordinal INTEGER, type TEXT, call_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT);
    `)
    db.prepare('INSERT INTO session_v2 VALUES (?, ?, ?, ?, ?, ?)').run('ses_v2_1', ws, 'Bot Chat', 1000, Date.now(), 'completed')
    db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      'msg_u1',
      'ses_v2_1',
      'user',
      1,
      1000,
      1000,
      JSON.stringify({ text: '生成算力汇报 docx', time: { created: 1000 } })
    )
    db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      'msg_a1',
      'ses_v2_1',
      'assistant',
      2,
      2000,
      2200,
      JSON.stringify({ finish: 'stop', time: { created: 2000, completed: 2200 } })
    )
    db.prepare('INSERT INTO session_part VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      'part_1',
      'msg_a1',
      'ses_v2_1',
      1,
      'tool',
      'call_1',
      2050,
      2100,
      JSON.stringify({
        type: 'tool',
        name: 'write',
        state: { status: 'completed', input: { filePath: doc } }
      })
    )
    db.prepare('INSERT INTO session_part VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      'part_2',
      'msg_a1',
      'ses_v2_1',
      2,
      'text',
      null,
      2150,
      2200,
      JSON.stringify({ type: 'text', text: '已完成 算力汇报.docx' })
    )
    db.close()

    const found = discoverOpencodeCandidates({ home: fakeHome })
    assert.equal(found.some((c) => c.agentId === 'opencode2' && c.conversationId === 'ses_v2_1'), true)

    const grouped = collectDeliverableTurnGroups({ workspacePath: ws, home: fakeHome, onlyCompletedTurns: true })
    assert.equal(grouped.conversationId, 'ses_v2_1')
    assert.equal(grouped.groups.length, 1)
    assert.equal(grouped.groups[0].userPrompt, '生成算力汇报 docx')
    assert.equal(grouped.groups[0].candidates.some((c) => c.name === '算力汇报.docx'), true)
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true })
  }
})
