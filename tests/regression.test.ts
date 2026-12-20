import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import { cleanResponseSnippet, collectDeliverableTurnGroups, findMatchingTranscript } from '../src/core/collector.mjs'
import { classifyAndRankDeliverables, isHardIgnoredPath } from '../src/core/classifier.mjs'
import { renderDeliverablesHtml } from '../src/core/card-html.mjs'
import { I18N, SUPPORTED_EXPLICIT_LANGUAGES, normalizePluginLanguage, resolveLang } from '../src/panel/i18n'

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
