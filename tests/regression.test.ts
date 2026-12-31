import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import { cleanResponseSnippet, collectDeliverableTurnGroups, findMatchingTranscript, parseDeliverableTurns } from '../src/core/collector.mjs'
import { OrcaIconThemeResolver } from '../src/core/icon-theme.mjs'
import { classifyAndRankDeliverables, isHardIgnoredPath } from '../src/core/classifier.mjs'
import { formatUserMarkdownSummary, renderDeliverablesHtml } from '../src/core/card-html.mjs'
import { I18N, SUPPORTED_EXPLICIT_LANGUAGES, normalizePluginLanguage, resolveLang } from '../src/panel/i18n'

function withTranscript(rows, check) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-correctness-'))
  try {
    const transcriptPath = path.join(root, 'session.jsonl')
    fs.writeFileSync(transcriptPath, rows.map((r) => JSON.stringify(r)).join('\n'))
    check(transcriptPath, root)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}

test('keeps identical generic user requests in separate completed turns', () => {
  withTranscript([
    { role: 'user', content: '生成报告', timestamp: '2026-12-01T01:00:00Z' },
    { role: 'assistant', content: '第一次完成', timestamp: '2026-12-01T01:00:01Z' },
    { role: 'user', content: '生成报告', timestamp: '2026-12-01T02:00:00Z' },
    { role: 'assistant', content: '第二次完成', timestamp: '2026-12-01T02:00:01Z' }
  ], (file) => {
    const parsed = parseDeliverableTurns(file, { onlyCompletedTurns: true })
    assert.equal(parsed.turns.length, 2)
    assert.deepEqual(parsed.turns.map((t) => t.finalResponseText), ['第二次完成', '第一次完成'])
  })
})

test('keeps repeated and different Codex event-only user turns', () => {
  const rows = ['生成报告', '生成报告', '检查报告'].flatMap((message, i) => [
    { type: 'event_msg', timestamp: `2026-12-01T0${i + 1}:00:00Z`, payload: { type: 'user_message', message } },
    { type: 'event_msg', timestamp: `2026-12-01T0${i + 1}:00:01Z`, payload: { type: 'task_complete', last_agent_message: `完成${i}` } }
  ])
  withTranscript(rows, (file) => {
    assert.deepEqual(parseDeliverableTurns(file).turns.map((t) => t.userPrompt), ['检查报告', '生成报告', '生成报告'])
  })
})

test('deduplicates only paired Codex message representations, not subsequent requests', () => {
  const rows = [1, 2].flatMap((i) => [
    { type: 'event_msg', timestamp: `2026-12-01T0${i}:00:00Z`, payload: { type: 'user_message', message: '生成报告' } },
    { type: 'response_item', timestamp: `2026-12-01T0${i}:00:00Z`, payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '生成报告' }] } },
    { type: 'event_msg', timestamp: `2026-12-01T0${i}:00:01Z`, payload: { type: 'task_complete', last_agent_message: `完成${i}` } }
  ])
  withTranscript(rows, (file) => {
    assert.equal(parseDeliverableTurns(file).turns.length, 2)
  })
})

test('normalizes numeric seconds and milliseconds without using scan time', () => {
  for (const timestamp of [1764547200000, 1764547200, '2025-12-01T00:00:00Z']) {
    withTranscript([
      { role: 'user', content: '生成报告', timestamp },
      { role: 'assistant', content: '完成', timestamp }
    ], (file) => {
      const turn = parseDeliverableTurns(file).turns[0]
      assert.equal(turn.turnStartedAtMs, 1764547200000)
      assert.equal(turn.turnCompletedAtMs, 1764547200000)
    })
  }
})

test('leaves invalid turn timestamps unknown and excludes unproven modification-window files', () => {
  withTranscript([
    { role: 'user', content: '检查报告', timestamp: 'invalid' },
    { role: 'assistant', content: '检查完成', timestamp: 'invalid' }
  ], (file, root) => {
    fs.writeFileSync(path.join(root, '无关报告.docx'), 'doc')
    const turn = parseDeliverableTurns(file).turns[0]
    assert.equal(turn.turnStartedAtMs, 0)
    assert.equal(turn.turnCompletedAtMs, 0)
    const grouped = collectDeliverableTurnGroups({ workspacePath: root, transcriptPath: file })
    assert.equal(grouped.groups[0].candidates.some((f) => f.name === '无关报告.docx'), false)
  })
})

test('never replaces a missing explicit tool path with a same-named file elsewhere', () => {
  withTranscript([], (file, root) => {
    fs.mkdirSync(path.join(root, 'other'))
    fs.writeFileSync(path.join(root, 'other', 'report.docx'), 'other')
    for (const target of [path.join(root, 'lost', 'report.docx'), 'lost/report.docx']) {
      fs.writeFileSync(file, [
        { type: 'USER_INPUT', content: '生成报告', created_at: '2026-12-01T01:00:00Z' },
        { type: 'PLANNER_RESPONSE', content: '', tool_calls: [{ name: 'Write', args: { file_path: target } }], status: 'RUNNING' },
        { type: 'PLANNER_RESPONSE', content: '完成', status: 'DONE', created_at: '2026-12-01T01:00:01Z' }
      ].map((r) => JSON.stringify(r)).join('\n'))
      const grouped = collectDeliverableTurnGroups({ workspacePath: root, transcriptPath: file })
      const written = grouped.groups[0].candidates.filter((f) => f.fromToolWrite)
      assert.equal(written.length, 1)
      assert.equal(written[0].absPath, path.join(root, 'lost', 'report.docx'))
      assert.equal(written[0].missing, true)
    }
  })
})

test('a later reference does not steal a deliverable from its production turn', () => {
  withTranscript([], (file, root) => {
    const report = path.join(root, '历史报告.docx')
    fs.writeFileSync(report, 'report')
    fs.utimesSync(report, new Date('2026-12-01T01:00:01Z'), new Date('2026-12-01T01:00:01Z'))
    fs.writeFileSync(file, [
      { type: 'USER_INPUT', content: '生成历史报告', created_at: '2026-12-01T01:00:00Z' },
      { type: 'PLANNER_RESPONSE', content: '', tool_calls: [{ name: 'Write', args: { file_path: report } }], status: 'RUNNING' },
      { type: 'PLANNER_RESPONSE', content: '历史报告.docx 已生成', status: 'DONE', created_at: '2026-12-01T01:00:02Z' },
      { type: 'USER_INPUT', content: '解释昨天的成果', created_at: '2026-12-02T01:00:00Z' },
      { type: 'PLANNER_RESPONSE', content: '历史报告.docx 是昨天的成果', status: 'DONE', created_at: '2026-12-02T01:00:01Z' }
    ].map((r) => JSON.stringify(r)).join('\n'))
    const grouped = collectDeliverableTurnGroups({ workspacePath: root, transcriptPath: file })
    assert.equal(grouped.groups[0].candidates.some((f) => f.absPath === report), false)
    assert.equal(grouped.groups[1].candidates.some((f) => f.absPath === report), true)
  })
})

test('external SVG icons reject executable and encoded markup but keep static shapes', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-svg-boundary-'))
  try {
    const theme = path.join(root, 'theme')
    fs.mkdirSync(theme)
    fs.writeFileSync(path.join(theme, 'orca-plugin.json'), JSON.stringify({ contributes: { iconThemes: [{ id: 'dark', path: 'theme.json' }] } }))
    fs.writeFileSync(path.join(theme, 'theme.json'), JSON.stringify({ fileExtensions: { docx: 'icon.svg' } }))
    const cases = [
      '<svg xmlns="http://www.w3.org/2000/svg"><a href="java&#x73;cript:void(0)"><path d="M0 0"/></a></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><script>void(0)</script><path d="M0 0"/></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div>test</div></foreignObject></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg" onload="void(0)"><path d="M0 0"/></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><use href="https://invalid.example/icon.svg#icon"/></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><animate attributeName="href" values="javascript:void(0)"/></svg>'
    ]
    for (const content of cases) {
      fs.writeFileSync(path.join(theme, 'icon.svg'), content)
      const icon = new OrcaIconThemeResolver({ pluginsDir: root }).resolveFileIcon('report.docx', '.docx')
      assert.equal(icon.key, 'fallback:.docx')
    }
    fs.writeFileSync(path.join(theme, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#123456" d="M0 0h24v24z"/></svg>')
    const safe = new OrcaIconThemeResolver({ pluginsDir: root }).resolveFileIcon('report.docx', '.docx')
    assert.equal(safe.key, 'dark:icon.svg')
    assert.ok(safe.svg.includes('#123456'))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

function writeQoderSession(dir, id, cwd, lines) {
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `${id}.jsonl`)
  fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n'), 'utf8')
  return file
}

test('prefers the active Orca session id and rejects transcripts with another cwd', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-pref-home-'))
  const prevAppData = process.env.APPDATA
  process.env.APPDATA = path.join(fakeHome, 'AppData', 'Roaming')
  try {
    const wsTarget = path.join(fakeHome, 'ws-target')
    const wsOther = path.join(fakeHome, 'ws-other')
    fs.mkdirSync(wsTarget, { recursive: true })
    fs.mkdirSync(wsOther, { recursive: true })
    const docA = path.join(wsTarget, '目标方案.docx')
    const docB = path.join(wsTarget, '新会话方案.docx')
    fs.writeFileSync(docA, 'a')
    fs.writeFileSync(docB, 'b')
    const projDir = path.join(fakeHome, '.qoder', 'projects', 'C--fake')

    const oldFile = writeQoderSession(projDir, 'session-old', wsTarget, [
      { type: 'user', timestamp: '2000-01-01T00:00:00.000Z', cwd: wsTarget, message: { role: 'user', content: '生成目标方案 docx' } },
      {
        type: 'assistant',
        timestamp: '2000-01-01T00:00:05.000Z',
        cwd: wsTarget,
        message: { role: 'assistant', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'Write', input: { file_path: docA } }] }
      },
      { type: 'assistant', timestamp: '2000-01-01T00:00:07.000Z', cwd: wsTarget, message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: '已完成 目标方案.docx' }] } }
    ])
    const newTargetFile = writeQoderSession(projDir, 'session-new', wsTarget, [
      { type: 'user', timestamp: '2000-01-02T00:00:00.000Z', cwd: wsTarget, message: { role: 'user', content: '生成新会话方案 docx' } },
      {
        type: 'assistant',
        timestamp: '2000-01-02T00:00:05.000Z',
        cwd: wsTarget,
        message: { role: 'assistant', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't2', name: 'Write', input: { file_path: docB } }] }
      },
      { type: 'assistant', timestamp: '2000-01-02T00:00:07.000Z', cwd: wsTarget, message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: '已完成 新会话方案.docx' }] } }
    ])
    const otherFile = writeQoderSession(projDir, 'session-other', wsOther, [
      { type: 'user', timestamp: '2000-01-03T00:00:00.000Z', cwd: wsOther, message: { role: 'user', content: `检查 ${wsTarget} 里的文件` } },
      { type: 'assistant', timestamp: '2000-01-03T00:00:07.000Z', cwd: wsOther, message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: '好的' }] } }
    ])
    const baseTime = new Date('2000-01-01T00:00:00Z').getTime() / 1000
    fs.utimesSync(oldFile, baseTime + 10, baseTime + 10)
    fs.utimesSync(newTargetFile, baseTime + 20, baseTime + 20)
    fs.utimesSync(otherFile, baseTime + 30, baseTime + 30)

    // Without preferred id, newest transcript whose cwd matches this workspace wins (not the other-workspace session).
    const byWorkspace = findMatchingTranscript(wsTarget, { home: fakeHome })
    assert.equal(byWorkspace?.conversationId, 'session-new')

    // Active Orca session id must win even when an older transcript matches the workspace.
    const preferred = findMatchingTranscript(wsTarget, {
      home: fakeHome,
      preferredSessionIds: ['session-old']
    })
    assert.equal(preferred?.conversationId, 'session-old')

    const grouped = collectDeliverableTurnGroups({
      workspacePath: wsTarget,
      home: fakeHome,
      onlyCompletedTurns: true,
      preferredSessionIds: ['session-old']
    })
    const ranked = classifyAndRankDeliverables(grouped.groups[0].candidates, { userPrompt: grouped.groups[0].userPrompt })
    assert.equal(ranked.items.some((x) => x.name === '目标方案.docx' && x.tier === 'primary'), true)
    assert.equal(grouped.groups[0].candidates.some((c) => c.name === '新会话方案.docx'), false)
  } finally {
    if (prevAppData === undefined) delete process.env.APPDATA
    else process.env.APPDATA = prevAppData
    fs.rmSync(fakeHome, { recursive: true, force: true })
  }
})

test('resolves renamed deliverables (e.g. plan_v2) from mentioned/written paths', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-rename-home-'))
  try {
    const ws = path.join(fakeHome, 'ws')
    const projDir = path.join(fakeHome, '.qoder', 'projects', 'C--fake')
    fs.mkdirSync(path.join(ws, '材料'), { recursive: true })
    const renamed = path.join(ws, '材料', '【20261216】算力底座两级调度联调任务计划v2.xlsx')
    fs.writeFileSync(renamed, 'xlsx')
    writeQoderSession(projDir, 'session-rename', ws, [
      { type: 'user', timestamp: '2000-01-01T00:00:00.000Z', cwd: ws, message: { role: 'user', content: '更新任务计划 xlsx' } },
      {
        type: 'assistant',
        timestamp: '2000-01-01T00:00:07.000Z',
        cwd: ws,
        message: {
          role: 'assistant',
          stop_reason: 'end_turn',
          content: [{ type: 'text', text: '已完成 算力底座两级调度联调任务计划.xlsx' }]
        }
      }
    ])

    const grouped = collectDeliverableTurnGroups({ workspacePath: ws, home: fakeHome, onlyCompletedTurns: true })
    const names = grouped.groups[0].candidates.map((c) => c.name)
    assert.equal(names.includes('【20261216】算力底座两级调度联调任务计划v2.xlsx'), true)
    const ranked = classifyAndRankDeliverables(grouped.groups[0].candidates, { userPrompt: grouped.groups[0].userPrompt })
    assert.equal(
      ranked.items.some((x) => x.name === '【20261216】算力底座两级调度联调任务计划v2.xlsx' && x.tier === 'primary'),
      true
    )
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true })
  }
})

test('chat card includes a whole-card collapse button', () => {
  const html = renderDeliverablesHtml({
    deliverables: [
      {
        absPath: '/ws/a.docx',
        relPath: 'a.docx',
        name: 'a.docx',
        ext: '.docx',
        formatLabel: 'DOCX',
        sizeBytes: 10,
        sizeLabel: '10 B',
        mtimeMs: 1,
        tier: 'primary',
        roleKey: 'doc',
        roleLabel: '文档',
        score: 50,
        summary: 'DOCX · 10 B',
        reason: '文档'
      }
    ],
    suppressed: [],
    intent: 'general'
  })
  assert.ok(html.includes('id="dr-collapse-btn"'))
  assert.ok(html.includes('id="dr-card-body"'))
  assert.ok(html.includes('toggleCardCollapse'))
  assert.ok(html.includes('折叠'))
})

test('i18n covers all 8 explicit languages consistently and chat card localizes', () => {
  assert.deepEqual([...SUPPORTED_EXPLICIT_LANGUAGES], ['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'fr', 'de', 'es'])
  const baseKeys = Object.keys(I18N['zh-CN']).sort()
  const baseRoleKeys = Object.keys(I18N['zh-CN'].roleMap).sort()
  const baseOpenErrorKeys = Object.keys(I18N['zh-CN'].openErrors).sort()
  for (const code of SUPPORTED_EXPLICIT_LANGUAGES) {
    assert.deepEqual(Object.keys(I18N[code]).sort(), baseKeys, `missing top-level keys in ${code}`)
    assert.deepEqual(Object.keys(I18N[code].roleMap).sort(), baseRoleKeys, `missing roleMap keys in ${code}`)
    assert.deepEqual(Object.keys(I18N[code].openErrors).sort(), baseOpenErrorKeys, `missing openErrors keys in ${code}`)
  }
  assert.equal(resolveLang('auto', 'zh-Hant-TW'), 'zh-TW')
  assert.equal(resolveLang('auto', 'ja-JP'), 'ja')
  assert.equal(resolveLang('auto', 'ko-KR'), 'ko')
  assert.equal(resolveLang('auto', 'fr-FR'), 'fr')
  assert.equal(resolveLang('auto', 'de-DE'), 'de')
  assert.equal(resolveLang('auto', 'es-419'), 'es')
  assert.equal(resolveLang('auto', 'en-US'), 'en')
  assert.equal(normalizePluginLanguage('ja'), 'ja')
  assert.equal(normalizePluginLanguage('unknown'), 'auto')

  const sample = [
    {
      absPath: '/ws/spec.docx',
      relPath: 'spec.docx',
      name: 'spec.docx',
      ext: '.docx',
      formatLabel: 'DOCX',
      sizeBytes: 2048,
      sizeLabel: '2.0 KB',
      mtimeMs: 1,
      tier: 'primary',
      roleKey: 'doc',
      roleLabel: '文档',
      score: 60,
      summary: 'DOCX · 2.0 KB',
      reason: '文档'
    }
  ]
  const enHtml = renderDeliverablesHtml({ deliverables: sample, suppressed: [], intent: 'doc_report', lang: 'en', themeMode: 'dark' })
  assert.ok(enHtml.includes('<html lang="en" class="dark" data-dr-theme="dark">'))
  assert.ok(enHtml.includes('Copy Path'))
  assert.ok(enHtml.includes('Collapse'))
  const jaHtml = renderDeliverablesHtml({ deliverables: sample, suppressed: [], intent: 'doc_report', lang: 'ja', themeMode: 'light' })
  assert.ok(jaHtml.includes('<html lang="ja" data-dr-theme="light">'))
  assert.ok(jaHtml.includes('今回の成果物'))
  assert.ok(jaHtml.includes('パスをコピー'))
})

test('panel scroll containers reserve scrollbar gutter to prevent card width shift', () => {
  const html = fs.readFileSync(path.join(process.cwd(), 'src/panel/panel.html'), 'utf8')
  const scrollMatch = html.match(/\.dr-scroll\s*\{([^}]+)\}/)
  const aboutMatch = html.match(/\.dr-about-body\s*\{([^}]+)\}/)
  assert.ok(scrollMatch, 'missing .dr-scroll rule')
  assert.ok(aboutMatch, 'missing .dr-about-body rule')
  for (const [name, body] of [
    ['.dr-scroll', scrollMatch[1]],
    ['.dr-about-body', aboutMatch[1]]
  ] as const) {
    assert.ok(body.includes('scrollbar-gutter: stable;'), `${name} should reserve scrollbar-gutter: stable`)
    assert.ok(body.includes('overscroll-behavior: contain;'), `${name} should set overscroll-behavior: contain`)
    assert.ok(body.includes('scrollbar-width: thin;'), `${name} should set scrollbar-width: thin`)
    assert.ok(body.includes('scrollbar-color:'), `${name} should set scrollbar-color`)
  }
  assert.ok(html.includes('@supports not (scrollbar-color: auto)'), 'missing legacy scrollbar fallback')
})

test('cleanResponseSnippet strips complete/truncated markdown links and bare filenames', () => {
  assert.equal(
    cleanResponseSnippet(
      '/日常/deliverables-radar/README.en.md) 与 更新记录.md（补充 4 项原生进阶设置说明）。',
      '更新记录.md'
    ),
    '更新记录.md（补充 4 项原生进阶设置说明）。'
  )
  assert.equal(
    cleanResponseSnippet(
      '同步更新 [README.md](file:///C:/Users/demo/README.md) 与 [更新记录.md](file:///C:/Users/demo/docs/更新记录.md)',
      'README.md'
    ),
    '同步更新 README.md 与 更新记录.md'
  )
  assert.equal(
    cleanResponseSnippet('已导出 [报告.docx](file:///C:/Users/demo/报告.docx', '报告.docx'),
    '已导出 报告.docx'
  )
  assert.equal(cleanResponseSnippet('已生成 C:\\Users\\demo\\plan.xlsx 完成', 'plan.xlsx'), '已生成 完成')
  assert.equal(cleanResponseSnippet('`README.md`。', 'README.md'), '')
})

test('panel wires expand-all toggle and accessible floating tooltip for turn headers', () => {
  const html = fs.readFileSync(path.join(process.cwd(), 'src/panel/panel.html'), 'utf8')
  const ui = fs.readFileSync(path.join(process.cwd(), 'src/panel/panel-ui.ts'), 'utf8')
  assert.ok(html.includes('.dr-tooltip'), 'missing .dr-tooltip style')
  assert.ok(html.includes('.dr-compact-row'), 'missing .dr-compact-row style for compact card size')
  assert.ok(html.includes('data-dr-card-size="medium"'), 'missing medium card size CSS rules')
  assert.ok(ui.includes("role: 'tooltip'"), 'missing tooltip ARIA role')
  assert.ok(ui.includes("'aria-describedby'"), 'missing aria-describedby link on turn header')
  assert.ok(ui.includes('toggleAllSections'), 'missing global expand/collapse-all handler')
  assert.ok(ui.includes("activeTab === 'files' && hasAnyDeliverables"), 'global expand-all should live in top header')
  assert.ok(ui.includes("ev.key === 'Escape'"), 'missing Escape dismissal for tooltip')
})

test('check-repo script verifies version consistency across all 6 locations', () => {
  const script = fs.readFileSync(path.join(process.cwd(), 'scripts/check-repo.mjs'), 'utf8')
  for (const needle of [
    'src/panel/panel-ui.ts',
    'src/entries/mcp-server.mjs',
    'README.md',
    'README.en.md',
    'docs/更新记录.md'
  ]) {
    assert.ok(script.includes(needle), `missing version check for ${needle}`)
  }
})

test('chat card folds overflow deliverables beyond maxVisibleItems (default 5)', () => {
  const items = Array.from({ length: 7 }, (_, i) => ({
    absPath: `/ws/doc-${i + 1}.md`,
    relPath: `doc-${i + 1}.md`,
    name: `doc-${i + 1}.md`,
    ext: '.md',
    formatLabel: 'MD',
    sizeBytes: 100,
    sizeLabel: '100 B',
    mtimeMs: i + 1,
    tier: 'primary' as const,
    roleKey: 'doc',
    roleLabel: '文档',
    score: 50,
    summary: 'MD · 100 B',
    reason: '文档'
  }))
  const html = renderDeliverablesHtml({ deliverables: items, suppressed: [], intent: 'doc_report' })
  assert.ok(html.includes('class="overflow-fold"'), 'missing overflow-fold details block')
  assert.ok(html.includes('展开其余 2 项交付物'), 'expected 2 folded overflow items for default limit 5')
  assert.ok(html.includes('doc-7.md'), 'overflow item should stay inside the card markup')
  const htmlExpandedLimit = renderDeliverablesHtml({
    deliverables: items,
    suppressed: [],
    intent: 'doc_report',
    maxVisibleItems: 8
  })
  assert.equal(htmlExpandedLimit.includes('<details class="overflow-fold">'), false)
})

test('isHardIgnoredPath matches file: rules strictly without affecting same-named files', () => {
  const rootReadme = path.resolve('/ws-a/README.md')
  const nestedReadme = path.resolve('/ws-a/docs/README.md')
  const otherWsReadme = path.resolve('/ws-b/README.md')
  const rules = [`file:${rootReadme.replace(/\\/g, '/')}`, 'draft/']
  assert.equal(isHardIgnoredPath('README.md', rules, rootReadme), true)
  assert.equal(isHardIgnoredPath('docs/README.md', rules, nestedReadme), false)
  assert.equal(isHardIgnoredPath('README.md', rules, otherWsReadme), false)
  assert.equal(isHardIgnoredPath('draft/note.md', rules, path.resolve('/ws-a/draft/note.md')), true)
})

test('chat card treats maxVisibleItems=0 as unlimited and panel header uses product name', () => {
  const items = Array.from({ length: 8 }, (_, i) => ({
    absPath: `/ws/out-${i + 1}.md`,
    relPath: `out-${i + 1}.md`,
    name: `out-${i + 1}.md`,
    ext: '.md',
    formatLabel: 'MD',
    sizeBytes: 50,
    sizeLabel: '50 B',
    mtimeMs: i + 1,
    tier: 'primary' as const,
    roleKey: 'doc',
    roleLabel: '文档',
    score: 50,
    summary: 'MD · 50 B',
    reason: '文档'
  }))
  const html = renderDeliverablesHtml({
    deliverables: items,
    suppressed: [],
    intent: 'doc_report',
    maxVisibleItems: 0
  })
  assert.equal(html.includes('<details class="overflow-fold">'), false)
  assert.ok(html.includes('out-8.md'))
  const ui = fs.readFileSync(path.join(process.cwd(), 'src/panel/panel-ui.ts'), 'utf8')
  assert.ok(ui.includes("h(Text, { type: 'large', weight: 'bold' }, 'Deliverables Radar')"))
  assert.equal(ui.includes('h(Text, { type: \'large\', weight: \'bold\' }, t.title)'), false)
})

test('compact cards wrap action icons onto a second row at narrow sidebar widths', () => {
  const html = fs.readFileSync(path.join(process.cwd(), 'src/panel/panel.html'), 'utf8')
  assert.ok(html.includes('@container (max-width: 360px)'), 'missing narrow container breakpoint')
  assert.ok(html.includes('flex-wrap: wrap;'), 'missing flex-wrap on .dr-compact-row')
  assert.ok(html.includes('flex: 0 0 100%;'), 'missing full-row wrap on .dr-compact-actions')
})

test('chat card shell drops outer corner shadow and keeps html background transparent', () => {
  const html = renderDeliverablesHtml({
    deliverables: [],
    suppressed: [],
    intent: 'general',
    themeMode: 'dark'
  })
  assert.ok(html.includes('background: transparent !important;'))
  assert.ok(html.includes('box-shadow: none;'))
  assert.ok(html.includes('html[data-dr-theme="dark"] .float-shell'))
  assert.equal(/html\[data-dr-theme="dark"\]\s*\{[^}]*color-scheme:/.test(html), false)
})

test('settings tab renders drill-down menu and subpage navigation', () => {
  const css = fs.readFileSync(path.join(process.cwd(), 'src/panel/panel.html'), 'utf8')
  const ui = fs.readFileSync(path.join(process.cwd(), 'src/panel/panel-ui.ts'), 'utf8')
  assert.ok(css.includes('.dr-settings-menu'), 'missing .dr-settings-menu styles')
  assert.ok(css.includes('.dr-subpage-head'), 'missing .dr-subpage-head styles')
  assert.ok(ui.includes('setSettingsPage'), 'missing drill-down state handler')
  assert.ok(ui.includes("settingsPage === 'appearance'"))
  assert.ok(ui.includes("settingsPage === 'content'"))
})

test('chat card fixes copy-button keyboard bubbling, narrow toast, details fold toggle, light-in-dark guard, and markdown bracket escaping', () => {
  const sample = [
    {
      absPath: 'C:/ws/[终稿]$100.docx',
      relPath: '[终稿]$100.docx',
      name: '[终稿]$100.docx',
      ext: '.docx',
      sizeBytes: 1200,
      sizeLabel: '1.2 KB',
      mtimeMs: Date.now(),
      tier: 'primary' as const,
      roleKey: 'doc',
      roleLabel: '文档',
      formatLabel: 'DOCX',
      score: 90,
      summary: 'DOCX · 1.2 KB',
      reason: ''
    }
  ]
  const html = renderDeliverablesHtml({
    deliverables: sample,
    suppressed: [{ ...sample[0], name: 'build.py', relPath: 'scripts/build.py', tier: 'process', reason: '辅助脚本' }],
    intent: 'doc_report',
    themeMode: 'light',
    lang: 'zh-CN'
  })
  assert.ok(html.includes('onkeydown="event.stopPropagation()"'))
  assert.ok(html.includes('window.getComputedStyle'))
  assert.ok(html.includes('clearTimeout(btn.__drCopyTimer)'))
  assert.ok(html.includes('html.dark:not([data-dr-theme="light"]) .float-shell'))
  assert.ok(html.includes('details[open] > summary .fold-when-open'))
  assert.ok(html.includes("tpl.split('__NAME__').join(name)"))

  const md = formatUserMarkdownSummary(sample, [], 'zh-CN')
  assert.ok(md.includes('[\\[终稿\\]$100.docx]('))
})

test('chat card localizes suppressed reasons and French/German/Spanish singular forms, and manifest follows Rule 6 copy limits', () => {
  const suppressed = [
    {
      absPath: 'C:/ws/scripts/build.py',
      relPath: 'scripts/build.py',
      name: 'build.py',
      ext: '.py',
      sizeBytes: 120,
      sizeLabel: '120 B',
      mtimeMs: Date.now(),
      tier: 'process' as const,
      roleKey: 'process',
      roleLabel: '过程文件',
      formatLabel: 'PY',
      score: 10,
      summary: 'PY · 120 B',
      reason: '构建/校验类过程脚本'
    }
  ]
  const enHtml = renderDeliverablesHtml({ deliverables: [], suppressed, intent: 'doc_report', lang: 'en' })
  assert.ok(enHtml.includes('Build / check script'))
  assert.equal(enHtml.includes('构建/校验类过程脚本'), false)

  const frHtml = renderDeliverablesHtml({ deliverables: [], suppressed, intent: 'doc_report', lang: 'fr' })
  assert.ok(frHtml.includes('1 fichier technique masqué'))
  assert.ok(frHtml.includes('Script de build / vérif.'))

  const manifest = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'orca-plugin.json'), 'utf8'))
  assert.equal(manifest.contributes.hooks, undefined)
  for (const setting of manifest.contributes.settings) {
    assert.ok(setting.title.length <= 6, `Setting title exceeds 6 chars: ${setting.key} -> ${setting.title}`)
    assert.equal(/[（(]/.test(setting.description), false, `Setting description has parenthetical: ${setting.key}`)
  }
})

test('panel category filter accurately filters doc/sheet/visual/code items', async () => {
  const { filterItems } = await import('../src/panel/helpers')
  const base = {
    sizeBytes: 100,
    sizeLabel: '100 B',
    mtimeMs: Date.now(),
    tier: 'primary' as const,
    score: 80,
    summary: 'test',
    reason: '',
    iconKey: 'file'
  }
  const items = [
    { ...base, absPath: 'C:/ws/a.docx', relPath: 'a.docx', name: 'a.docx', ext: '.docx', roleKey: 'doc', roleLabel: '文档', formatLabel: 'DOCX' },
    { ...base, absPath: 'C:/ws/b.xlsx', relPath: 'b.xlsx', name: 'b.xlsx', ext: '.xlsx', roleKey: 'sheet', roleLabel: '表格', formatLabel: 'XLSX' },
    { ...base, absPath: 'C:/ws/c.png', relPath: 'c.png', name: 'c.png', ext: '.png', roleKey: 'image', roleLabel: '图片', formatLabel: 'PNG' },
    { ...base, absPath: 'C:/ws/d.ts', relPath: 'd.ts', name: 'd.ts', ext: '.ts', roleKey: 'code', roleLabel: '代码', formatLabel: 'TS' }
  ]
  assert.equal(filterItems(items, '', 'all').length, 4)
  assert.deepEqual(filterItems(items, '', 'doc').map((i) => i.name), ['a.docx'])
  assert.deepEqual(filterItems(items, '', 'sheet').map((i) => i.name), ['b.xlsx'])
  assert.deepEqual(filterItems(items, '', 'visual').map((i) => i.name), ['c.png'])
  assert.deepEqual(filterItems(items, '', 'code').map((i) => i.name), ['d.ts'])
})

test('collapse buttons remain interactive while category filter or search query is active', () => {
  const ui = fs.readFileSync(path.join(process.cwd(), 'src/panel/panel-ui.ts'), 'utf8')
  assert.equal(ui.includes('hasSearchQuery ? false : historyCollapsed'), false)
  assert.equal(ui.includes('hasSearchQuery ? true : explicit'), false)
})
