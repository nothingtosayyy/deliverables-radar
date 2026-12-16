import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { createRequire } from 'node:module'
import { assert, test } from 'orca/testing'
import { collectDeliverableTurnGroups } from '../src/core/collector.mjs'

function jsonl(rows) {
  return rows.map((r) => JSON.stringify(r)).join('\n')
}

test('parses Pi-family JSONL sessions (pi / omp / prime-agent)', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-pi-home-'))
  try {
    const ws = path.join(fakeHome, 'ws')
    const sessionDir = path.join(fakeHome, '.pi', 'agent', 'sessions', '--ws--')
    fs.mkdirSync(ws, { recursive: true })
    fs.mkdirSync(sessionDir, { recursive: true })
    const doc = path.join(ws, '方案.docx')
    fs.writeFileSync(doc, 'docx')
    const transcript = path.join(sessionDir, '2026-01-01_sess.jsonl')
    fs.writeFileSync(
      transcript,
      jsonl([
        { type: 'session', version: 3, id: 'pi-1', timestamp: '2000-01-01T00:00:00.000Z', cwd: ws },
        {
          type: 'message',
          id: 'm1',
          timestamp: '2000-01-01T00:00:01.000Z',
          message: { role: 'user', content: [{ type: 'text', text: '生成方案 docx' }] }
        },
        {
          type: 'message',
          id: 'm2',
          timestamp: '2000-01-01T00:00:02.000Z',
          message: {
            role: 'assistant',
            content: [
              { type: 'text', text: '正在写入' },
              { type: 'toolCall', id: 't1', name: 'write', arguments: { path: doc, content: 'x' } }
            ]
          }
        },
        {
          type: 'message',
          id: 'm3',
          timestamp: '2000-01-01T00:00:03.000Z',
          message: { role: 'assistant', content: [{ type: 'text', text: '已完成 方案.docx' }] }
        }
      ]),
      'utf8'
    )

    const grouped = collectDeliverableTurnGroups({ workspacePath: ws, home: fakeHome, onlyCompletedTurns: true })
    assert.equal(grouped.groups.length, 1)
    assert.equal(grouped.groups[0].userPrompt, '生成方案 docx')
    assert.equal(grouped.groups[0].candidates.some((c) => c.name === '方案.docx'), true)
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true })
  }
})

test('parses Copilot-style event JSONL sessions', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-copilot-home-'))
  try {
    const ws = path.join(fakeHome, 'ws')
    const sessionDir = path.join(fakeHome, '.copilot', 'session-state', 's1')
    fs.mkdirSync(ws, { recursive: true })
    fs.mkdirSync(sessionDir, { recursive: true })
    const sheet = path.join(ws, '数据.xlsx')
    fs.writeFileSync(sheet, 'xlsx')
    const transcript = path.join(sessionDir, 'events.jsonl')
    fs.writeFileSync(
      transcript,
      jsonl([
        { type: 'session.start', timestamp: '2000-01-01T00:00:00.000Z', data: { cwd: ws } },
        {
          type: 'user.message',
          timestamp: '2000-01-01T00:00:01.000Z',
          data: { content: '生成表格 xlsx' }
        },
        {
          type: 'assistant.message',
          timestamp: '2000-01-01T00:00:02.000Z',
          data: {
            content: '',
            toolRequests: [{ name: 'create_file', arguments: { file_path: sheet } }]
          }
        },
        {
          type: 'assistant.message',
          timestamp: '2000-01-01T00:00:03.000Z',
          data: { content: '已完成 数据.xlsx' }
        }
      ]),
      'utf8'
    )

    const grouped = collectDeliverableTurnGroups({ workspacePath: ws, home: fakeHome, onlyCompletedTurns: true })
    assert.equal(grouped.groups.length, 1)
    assert.equal(grouped.groups[0].userPrompt, '生成表格 xlsx')
    assert.equal(grouped.groups[0].candidates.some((c) => c.name === '数据.xlsx'), true)
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true })
  }
})

test('parses DSH zstd event sessions', () => {
  if (typeof zlib.zstdCompressSync !== 'function' || typeof zlib.zstdDecompressSync !== 'function') return
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-dsh-home-'))
  try {
    const ws = path.join(fakeHome, 'ws')
    const sessionDir = path.join(fakeHome, '.dsh', 'sessions', '--ws--', 'session-1')
    fs.mkdirSync(ws, { recursive: true })
    fs.mkdirSync(sessionDir, { recursive: true })
    const doc = path.join(ws, '报告.docx')
    fs.writeFileSync(doc, 'docx')
    const transcript = path.join(sessionDir, 'session.v4.jsonl.zstd')
    const raw = jsonl([
      { type: 'session', version: 4, id: 'dsh-1', createdAt: 1, cwd: ws },
      { type: 'message/user', seq: 1, time: 2000, data: { content: '导出报告 docx' } },
      {
        type: 'message/assistant',
        seq: 2,
        time: 3000,
        data: { content: '已完成 报告.docx' }
      }
    ])
    fs.writeFileSync(transcript, zlib.zstdCompressSync(Buffer.from(raw, 'utf8')))
    const grouped = collectDeliverableTurnGroups({ workspacePath: ws, home: fakeHome, onlyCompletedTurns: true })
    assert.equal(grouped.groups.length, 1)
    assert.equal(grouped.groups[0].userPrompt, '导出报告 docx')
    assert.equal(grouped.groups[0].candidates.some((c) => c.name === '报告.docx'), true)
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true })
  }
})

test('parses ZCode opencode-compatible SQLite sessions', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-zcode-home-'))
  try {
    const ws = path.join(fakeHome, 'ws')
    const dbDir = path.join(fakeHome, '.zcode', 'cli', 'db')
    fs.mkdirSync(ws, { recursive: true })
    fs.mkdirSync(dbDir, { recursive: true })
    const doc = path.join(ws, '方案.html')
    const dbPath = path.join(dbDir, 'db.sqlite')
    const require = createRequire(import.meta.url)
    const { DatabaseSync } = require('node:sqlite')
    const db = new DatabaseSync(dbPath)
    db.exec(`
      CREATE TABLE session (id TEXT, directory TEXT, time_updated INTEGER);
      CREATE TABLE message (id TEXT, session_id TEXT, time_created INTEGER, data TEXT);
      CREATE TABLE part (id TEXT, message_id TEXT, session_id TEXT, time_created INTEGER, data TEXT);
    `)
    db.prepare('INSERT INTO session VALUES (?, ?, ?)').run('ses_z1', ws, Date.now())
    db.prepare('INSERT INTO message VALUES (?, ?, ?, ?)').run(
      'm1',
      'ses_z1',
      1000,
      JSON.stringify({ role: 'user', time: { created: 1000 } })
    )
    db.prepare('INSERT INTO part VALUES (?, ?, ?, ?, ?)').run(
      'p1',
      'm1',
      'ses_z1',
      1001,
      JSON.stringify({ type: 'text', text: '生成页面 html' })
    )
    db.prepare('INSERT INTO message VALUES (?, ?, ?, ?)').run(
      'm2',
      'ses_z1',
      2000,
      JSON.stringify({ role: 'assistant', finish: 'stop', time: { created: 2000, completed: 2100 } })
    )
    db.prepare('INSERT INTO part VALUES (?, ?, ?, ?, ?)').run(
      'p2',
      'm2',
      'ses_z1',
      2001,
      JSON.stringify({ type: 'tool', tool: 'write', state: { status: 'completed', input: { filePath: doc } } })
    )
    db.prepare('INSERT INTO part VALUES (?, ?, ?, ?, ?)').run(
      'p3',
      'm2',
      'ses_z1',
      2002,
      JSON.stringify({ type: 'text', text: '已完成 方案.html' })
    )
    db.close()

    const grouped = collectDeliverableTurnGroups({ workspacePath: ws, home: fakeHome, onlyCompletedTurns: true })
    assert.equal(grouped.conversationId, 'ses_z1')
    assert.equal(grouped.groups.length, 1)
    assert.equal(grouped.groups[0].candidates.some((c) => c.name === '方案.html'), true)
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true })
  }
})
