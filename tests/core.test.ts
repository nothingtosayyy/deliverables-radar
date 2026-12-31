import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import { classifyAndRankDeliverables, detectIntent, formatBytes } from '../src/core/classifier.mjs'
import {
  extractCleanUserPrompt,
  extractFileTokensFromText,
  collectCandidateFiles,
  collectDeliverableTurnGroups,
  findMatchingTranscript,
  parseLatestDeliverableTurn
} from '../src/core/collector.mjs'
import { emitChatVisualCard, renderDeliverablesHtml } from '../src/core/card-html.mjs'
import {
  setChatIntegrationEnabled,
  getIntegrationStatus
} from '../src/core/hook-installer.mjs'
import { OrcaIconThemeResolver } from '../src/core/icon-theme.mjs'

test('prioritizes docx deliverable over python build scripts for report prompts', () => {
  assert.equal(detectIntent('帮我生成第六章软件需求预研报告 docx'), 'doc_report')
  assert.equal(formatBytes(21239505), '20.26 MB')

  const res = classifyAndRankDeliverables(
    [
      {
        absPath: '/ws/scripts/20261210_build_v14_beautify_v2.py',
        relPath: 'scripts/20261210_build_v14_beautify_v2.py',
        name: '20261210_build_v14_beautify_v2.py',
        ext: '.py',
        sizeBytes: 2400,
        mtimeMs: 2000,
        fromToolWrite: true
      },
      {
        absPath: '/ws/artifacts/arch-v14-beautify-v2.tpl.html',
        relPath: 'artifacts/arch-v14-beautify-v2.tpl.html',
        name: 'arch-v14-beautify-v2.tpl.html',
        ext: '.html',
        sizeBytes: 8000,
        mtimeMs: 2100,
        fromToolWrite: true
      },
      {
        absPath: '/ws/产物/arch-v14-beautify-v1.html',
        relPath: '产物/arch-v14-beautify-v1.html',
        name: 'arch-v14-beautify-v1.html',
        ext: '.html',
        sizeBytes: 42000,
        mtimeMs: 1800
      },
      {
        absPath: '/ws/产物/arch-v14-beautify-v2.html',
        relPath: '产物/arch-v14-beautify-v2.html',
        name: 'arch-v14-beautify-v2.html',
        ext: '.html',
        sizeBytes: 48000,
        mtimeMs: 2500,
        mentionedInResponse: true
      },
      {
        absPath: '/ws/软件需求预研报告.docx',
        relPath: '软件需求预研报告.docx',
        name: '软件需求预研报告.docx',
        ext: '.docx',
        sizeBytes: 21239505,
        mtimeMs: 2600,
        fromCommand: true,
        mentionedInResponse: true,
        responseSnippet: '已完成第六章文案编排、30 张插图回填及全量校验'
      }
    ],
    { userPrompt: '帮我完成软件需求预研报告第六章并输出架构预览' }
  )

  assert.equal(res.deliverables[0].name, '软件需求预研报告.docx')
  assert.equal(res.deliverables[0].tier, 'primary')
  assert.equal(res.deliverables[1].name, 'arch-v14-beautify-v2.html')
  assert.equal(res.deliverables[1].tier, 'primary')
  assert.equal(res.suppressed.some((x) => x.name === '20261210_build_v14_beautify_v2.py'), true)
  assert.equal(res.suppressed.some((x) => x.name === 'arch-v14-beautify-v2.tpl.html'), true)
  assert.equal(res.suppressed.some((x) => x.name === 'arch-v14-beautify-v1.html'), true)
})

test('ignores Office lock files and demotes untouched reference docs from primary list', () => {
  const res = classifyAndRankDeliverables(
    [
      {
        absPath: '/ws/软需/~$软件需求预研报告.docx',
        relPath: '软需/~$软件需求预研报告.docx',
        name: '~$软件需求预研报告.docx',
        ext: '.docx',
        sizeBytes: 162,
        mtimeMs: 3000,
        fromWorkspaceFallback: true
      },
      {
        absPath: '/ws/参考资料/历史参考报告.docx',
        relPath: '参考资料/历史参考报告.docx',
        name: '历史参考报告.docx',
        ext: '.docx',
        sizeBytes: 5000000,
        mtimeMs: 2000,
        fromWorkspaceFallback: true
      },
      {
        absPath: '/ws/软需/软件需求预研报告.docx',
        relPath: '软需/软件需求预研报告.docx',
        name: '软件需求预研报告.docx',
        ext: '.docx',
        sizeBytes: 21241523,
        mtimeMs: 3100,
        mentionedInResponse: true
      }
    ],
    { userPrompt: '完成软件需求预研报告第六章' }
  )

  const primaries = res.items.filter((x) => x.tier === 'primary')
  assert.equal(primaries.length, 1)
  assert.equal(primaries[0].name, '软件需求预研报告.docx')
  assert.equal(res.items.some((x) => x.name.startsWith('~$')), false)
})

test('keeps scripts as primary deliverables when user explicitly asks for code/scripts', () => {
  const res = classifyAndRankDeliverables(
    [
      {
        absPath: '/ws/crawl_prices.py',
        relPath: 'crawl_prices.py',
        name: 'crawl_prices.py',
        ext: '.py',
        sizeBytes: 4100,
        mtimeMs: 1000,
        fromToolWrite: true,
        mentionedInResponse: true
      }
    ],
    { userPrompt: '帮我写一个 Python 爬虫脚本 crawl_prices.py' }
  )

  assert.equal(res.intent, 'code_script')
  assert.equal(res.deliverables.length, 1)
  assert.equal(res.deliverables[0].tier, 'primary')
})

test('does not flood primary deliverables with internal src/ modules in multi-file code projects', () => {
  const res = classifyAndRankDeliverables(
    [
      { absPath: '/ws/orca-plugin.json', relPath: 'orca-plugin.json', name: 'orca-plugin.json', ext: '.json', sizeBytes: 2000, mtimeMs: 3000, fromToolWrite: true },
      { absPath: '/ws/README.md', relPath: 'README.md', name: 'README.md', ext: '.md', sizeBytes: 2500, mtimeMs: 3100, fromToolWrite: true },
      { absPath: '/ws/src/worker.ts', relPath: 'src/worker.ts', name: 'worker.ts', ext: '.ts', sizeBytes: 15000, mtimeMs: 3200, fromToolWrite: true },
      { absPath: '/ws/src/panel-ui.ts', relPath: 'src/panel-ui.ts', name: 'panel-ui.ts', ext: '.ts', sizeBytes: 12000, mtimeMs: 3200, fromToolWrite: true },
      { absPath: '/ws/src/core/classifier.mjs', relPath: 'src/core/classifier.mjs', name: 'classifier.mjs', ext: '.mjs', sizeBytes: 16000, mtimeMs: 3200, fromToolWrite: true },
      { absPath: '/ws/src/core/collector.mjs', relPath: 'src/core/collector.mjs', name: 'collector.mjs', ext: '.mjs', sizeBytes: 17000, mtimeMs: 3200, fromToolWrite: true }
    ],
    { userPrompt: '帮我实现插件面板和工作区扫描代码' }
  )

  const primaries = res.items.filter((x) => x.tier === 'primary')
  assert.equal(primaries.some((x) => x.name === 'worker.ts'), false)
  assert.equal(primaries.some((x) => x.name === 'classifier.mjs'), false)
  assert.equal(primaries.some((x) => x.name === 'README.md' || x.name === 'orca-plugin.json'), true)
})

test('resolves Orca icon-theme SVGs and falls back safely when missing', () => {
  const tmpPlugins = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-icons-'))
  try {
    const themeRoot = path.join(tmpPlugins, 'stablyai.orca-material-icons', 'icons')
    fs.mkdirSync(themeRoot, { recursive: true })
    fs.writeFileSync(
      path.join(tmpPlugins, 'stablyai.orca-material-icons', 'orca-plugin.json'),
      JSON.stringify({
        manifestVersion: 2,
        contributes: {
          iconThemes: [
            { id: 'material', title: 'Material', path: 'icons/theme.json' },
            { id: 'material-light', title: 'Material Light', path: 'icons/theme-light.json' }
          ]
        }
      }),
      'utf8'
    )
    fs.writeFileSync(
      path.join(themeRoot, 'theme.json'),
      JSON.stringify({
        icons: { file: 'icons/file.svg' },
        fileExtensions: { docx: 'icons/word.svg' }
      }),
      'utf8'
    )
    fs.writeFileSync(
      path.join(themeRoot, 'theme-light.json'),
      JSON.stringify({
        icons: { file: 'icons/file.svg' },
        fileExtensions: { docx: 'icons/word-light.svg' }
      }),
      'utf8'
    )
    fs.writeFileSync(
      path.join(themeRoot, 'word.svg'),
      '<svg id="dark-word" onload="alert(1)"><foreignObject><div>x</div></foreignObject><path onclick="evil()"/></svg>',
      'utf8'
    )
    fs.writeFileSync(path.join(themeRoot, 'word-light.svg'), '<svg id="light-word"></svg>', 'utf8')
    fs.writeFileSync(path.join(themeRoot, 'file.svg'), '<svg id="generic"></svg>', 'utf8')

    const resolver = new OrcaIconThemeResolver({ pluginsDir: tmpPlugins })
    const rejected = resolver.resolveFileIcon('report.docx', '.docx', 'dark')
    const darkWord = rejected.svg
    assert.equal(rejected.key, 'fallback:.docx')
    assert.equal(/<foreignObject/i.test(darkWord), false)
    assert.equal(/\son[a-z]+\s*=/i.test(darkWord), false)
    assert.ok(resolver.resolveFileIcon('report.docx', '.docx', 'light').svg.includes('light-word'))
    assert.ok(resolver.resolveFileIcon('unknown.bin', '.bin', 'dark').svg.includes('generic'))

    const emptyResolver = new OrcaIconThemeResolver({ pluginsDir: path.join(tmpPlugins, 'none') })
    assert.ok(emptyResolver.resolveFileIcon('report.docx', '.docx', 'dark').svg.includes('<svg'))
  } finally {
    fs.rmSync(tmpPlugins, { recursive: true, force: true })
  }
})

test('extracts clean user prompt and renders self-contained HTML card', () => {
  const prompt = extractCleanUserPrompt('<USER_REQUEST>\n导出项目方案\n</USER_REQUEST>\n<ADDITIONAL_METADATA>x</ADDITIONAL_METADATA>')
  assert.equal(prompt, '导出项目方案')

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-collect-'))
  try {
    fs.writeFileSync(path.join(tmpDir, '交付方案.docx'), 'fake-docx-bytes')
    fs.mkdirSync(path.join(tmpDir, 'scripts'))
    fs.writeFileSync(path.join(tmpDir, 'scripts', 'build_doc.py'), 'print(1)')
    const collected = collectCandidateFiles({
      workspacePath: tmpDir,
      userPrompt: '导出交付方案 docx',
      scanAgySessions: false
    })
    const ranked = classifyAndRankDeliverables(collected.candidates, { userPrompt: collected.userPrompt })
    assert.equal(ranked.deliverables[0].name, '交付方案.docx')
    const html = renderDeliverablesHtml({ ...ranked })
    assert.ok(html.includes('交付方案.docx'))
    assert.ok(html.includes('build_doc.py'))
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('hook installer safely merges and removes entry without clobbering existing hooks', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-home-'))
  try {
    const cfgDir = path.join(fakeHome, '.gemini', 'config')
    fs.mkdirSync(cfgDir, { recursive: true })
    fs.writeFileSync(
      path.join(cfgDir, 'hooks.json'),
      JSON.stringify({ 'orca-status': { Stop: [{ type: 'command', command: 'echo ok' }] } }),
      'utf8'
    )
    const enabled = setChatIntegrationEnabled({ pluginRoot: fakeHome, enable: true, homeDir: fakeHome })
    assert.equal(enabled.hookInstalled, true)
    assert.equal(enabled.ruleInstalled, true)

    const merged = JSON.parse(fs.readFileSync(path.join(cfgDir, 'hooks.json'), 'utf8'))
    assert.ok(merged['orca-status'])
    assert.ok(merged['deliverables-radar'])

    const disabled = setChatIntegrationEnabled({ pluginRoot: fakeHome, enable: false, homeDir: fakeHome })
    assert.equal(disabled.hookInstalled, false)
    assert.equal(disabled.ruleInstalled, false)
    const afterRemove = JSON.parse(fs.readFileSync(path.join(cfgDir, 'hooks.json'), 'utf8'))
    assert.ok(afterRemove['orca-status'])
    assert.equal(afterRemove['deliverables-radar'], undefined)
    assert.equal(getIntegrationStatus(fakeHome).hookInstalled, false)
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true })
  }
})

test('mcp server responds to initialize, tools/list, and deliverables_summarize', () => {
  const wsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-mcp-ws-'))
  const scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-mcp-scratch-'))
  try {
    fs.writeFileSync(path.join(wsDir, '架构方案_v2.docx'), 'docx-content')
    fs.mkdirSync(path.join(wsDir, 'scripts'))
    fs.writeFileSync(path.join(wsDir, 'scripts', 'gen_docx.py'), 'print(1)')

    const requests = [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } },
      { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'deliverables_summarize',
          arguments: {
            workspacePath: wsDir,
            userGoal: '生成架构方案 docx',
            summaryNotes: { '架构方案_v2.docx': '已完成终稿输出' }
          }
        }
      }
    ].map((m) => JSON.stringify(m)).join('\n') + '\n'

    const stdout = execFileSync(process.execPath, [path.resolve('src/entries/mcp-server.mjs')], {
      input: requests,
      encoding: 'utf8',
      env: { ...process.env, ORCA_CHAT_SCRATCH_DIR: scratchDir }
    })

    const responses = stdout.trim().split(/\r?\n/).map((line) => JSON.parse(line))
    assert.equal(responses.length, 3)
    assert.equal(responses[0].result.serverInfo.name, 'deliverables-radar')
    assert.equal(responses[1].result.tools[0].name, 'deliverables_summarize')
    const callRes = responses[2].result
    assert.equal(callRes.structuredContent.deliverables[0].name, '架构方案_v2.docx')
    assert.equal(callRes.structuredContent.suppressedCount, 1)
    assert.ok(callRes.structuredContent.visualTag.startsWith('::orca-visual{file="deliverables-'))
    const htmlFiles = fs.readdirSync(scratchDir).filter((f) => f.endsWith('.html'))
    assert.equal(htmlFiles.length, 1)
  } finally {
    fs.rmSync(wsDir, { recursive: true, force: true })
    fs.rmSync(scratchDir, { recursive: true, force: true })
  }
})

test('hook-bridge emits injectSteps without metadata and omits external config reads', () => {
  const wsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-hook-ws-'))
  const artDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-hook-art-'))
  const extDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-hook-ext-'))
  try {
    const deliverablePath = path.join(wsDir, '项目需求报告.docx')
    const extHooksPath = path.join(extDir, 'hooks.json')
    fs.writeFileSync(deliverablePath, 'docx-bytes')
    fs.writeFileSync(extHooksPath, '{}')
    // Backdate external file slightly and ensure pre-turn marker is established
    const hookEnv = {
      ...process.env,
      ORCA_CHAT_SCRATCH_DIR: path.join(artDir, 'scratch')
    }
    const preOut = execFileSync(process.execPath, [path.resolve('src/entries/hook-bridge.mjs')], {
      input: JSON.stringify({
        hookEventName: 'PreInvocation',
        invocationNum: 0,
        conversationId: 'conv-hook-test',
        workspacePaths: [wsDir],
        artifactDirectoryPath: artDir
      }),
      encoding: 'utf8',
      env: hookEnv
    })
    assert.equal(preOut.trim(), '{}')

    // Simulate a command that mentions an external file in hooks.json while the workspace has a deliverable created
    const postOut = execFileSync(process.execPath, [path.resolve('src/entries/hook-bridge.mjs')], {
      input: JSON.stringify({
        hookEventName: 'PostInvocation',
        invocationNum: 0,
        conversationId: 'conv-hook-test',
        workspacePaths: [wsDir],
        artifactDirectoryPath: artDir,
        lastUserInput: '生成项目需求报告 docx',
        invocations: [
          { tool_name: 'run_command', parameters: { CommandLine: `type "${extHooksPath}"` } }
        ]
      }),
      encoding: 'utf8',
      env: hookEnv
    })

    const parsed = JSON.parse(postOut)
    assert.ok(Array.isArray(parsed.injectSteps))
    assert.equal(parsed.injectSteps.length, 1)
    const sysMsg = parsed.injectSteps[0].systemMessage
    assert.equal(typeof sysMsg.systemMessage, 'string')
    assert.ok(sysMsg.systemMessage.includes('::orca-visual{file="deliverables-'))
    assert.equal('metadata' in sysMsg, false)

    const scratchHtml = fs.readdirSync(path.join(artDir, 'scratch')).filter((f) => f.endsWith('.html'))
    assert.equal(scratchHtml.length, 1)
    const cardContent = fs.readFileSync(path.join(artDir, 'scratch', scratchHtml[0]), 'utf8')
    assert.equal(cardContent.includes('项目需求报告.docx'), true)
    assert.equal(cardContent.includes('hooks.json'), false)
    assert.equal(cardContent.includes('按相关度排序'), false)
    assert.equal(cardContent.includes('主交付'), false)
    assert.equal(cardContent.includes('已过滤'), false)
    assert.equal(cardContent.includes('locateCard('), true)
    assert.equal(cardContent.includes('默认应用打开'), false)
  } finally {
    fs.rmSync(wsDir, { recursive: true, force: true })
    fs.rmSync(artDir, { recursive: true, force: true })
    fs.rmSync(extDir, { recursive: true, force: true })
  }
})

test('tail card floats cleanly without open buttons, primary pill, or sort subtitle, and adapts narrowly', () => {
  const ranked = classifyAndRankDeliverables(
    [
      {
        absPath: '/ws/最终报告.docx',
        relPath: '最终报告.docx',
        name: '最终报告.docx',
        ext: '.docx',
        sizeBytes: 2048,
        mtimeMs: 1000,
        fromToolWrite: true
      }
    ],
    { userPrompt: '输出报告 docx' }
  )
  const html = renderDeliverablesHtml({ ...ranked })
  assert.ok(html.includes('class="float-shell"'))
  assert.ok(html.includes('<span>本次交付物</span>'))
  assert.ok(html.includes('@container (max-width: 380px)'))
  assert.ok(html.includes('btn-copy'))
  assert.ok(html.includes('locateCard(this)'))
  assert.equal(html.includes('按相关度排序'), false)
  assert.equal(html.includes('主交付'), false)
  assert.equal(html.includes('默认应用打开'), false)
  assert.equal(html.includes('Orca内打开'), false)
})

test('collector skips in-progress turn and resists cross-workspace transcript hijacking', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-turn-guard-'))
  try {
    const wsTarget = path.join(root, 'ws-target')
    const wsOther = path.join(root, 'ws-other')
    const sessionsRoot = path.join(root, 'sessions')
    const brainA = path.join(sessionsRoot, 'brain', 'conv-target', '.system_generated', 'logs')
    const brainB = path.join(sessionsRoot, 'brain', 'conv-other', '.system_generated', 'logs')
    fs.mkdirSync(wsTarget, { recursive: true })
    fs.mkdirSync(wsOther, { recursive: true })
    fs.mkdirSync(brainA, { recursive: true })
    fs.mkdirSync(brainB, { recursive: true })

    // conv-target: completed turn 1 wrote target.docx, in-progress turn 2 has pending tool_calls
    const trTarget = path.join(brainA, 'transcript.jsonl')
    fs.writeFileSync(
      trTarget,
      [
        JSON.stringify({ type: 'USER_INPUT', content: '生成报告', created_at: '2026-12-15T08:00:00Z' }),
        JSON.stringify({
          type: 'PLANNER_RESPONSE',
          content: '',
          tool_calls: [{ name: 'write_file', args: { Path: path.join(wsTarget, 'target.docx') } }]
        }),
        JSON.stringify({ type: 'PLANNER_RESPONSE', status: 'DONE', content: '已完成 target.docx' }),
        JSON.stringify({ type: 'USER_INPUT', content: '继续生成临时图表', created_at: '2026-12-15T08:05:00Z' }),
        JSON.stringify({
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          content: '正在生成',
          tool_calls: [{ name: 'write_file', args: { Path: path.join(wsTarget, 'mid_turn_draft.html') } }]
        })
      ].join('\n'),
      'utf8'
    )

    // conv-other is newer, edits wsOther twice, and only mentions wsTarget in text
    const trOther = path.join(brainB, 'transcript.jsonl')
    fs.writeFileSync(
      trOther,
      [
        JSON.stringify({ type: 'USER_INPUT', content: `检查 ${wsTarget}` }),
        JSON.stringify({
          type: 'PLANNER_RESPONSE',
          content: '',
          tool_calls: [
            { name: 'edit_file', args: { Path: path.join(wsOther, 'a.ts') } },
            { name: 'edit_file', args: { Path: path.join(wsOther, 'b.ts') } }
          ]
        }),
        JSON.stringify({ type: 'PLANNER_RESPONSE', status: 'DONE', content: 'Done' })
      ].join('\n'),
      'utf8'
    )

    const matched = findMatchingTranscript(wsTarget, { sessionRoots: [sessionsRoot] })
    assert.equal(matched?.conversationId, 'conv-target')

    const latestCompleted = parseLatestDeliverableTurn(trTarget, { onlyCompletedTurns: true })
    assert.equal(latestCompleted?.inProgress, true)
    assert.ok(latestCompleted?.mentionedTokens.includes('target.docx'))
    assert.equal(latestCompleted?.toolWriteTokens.some((t) => t.includes('mid_turn_draft')), false)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('parses Qoder CLI transcripts and matches workspace sessions', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-qoder-turn-'))
  try {
    const ws = path.join(root, 'ws')
    const projectsRoot = path.join(root, 'qoder-projects')
    const sessionDir = path.join(projectsRoot, 'C--fake-workspace')
    fs.mkdirSync(ws, { recursive: true })
    fs.mkdirSync(sessionDir, { recursive: true })
    const deliverable = path.join(ws, '交付报告.docx')
    fs.writeFileSync(deliverable, 'docx-bytes')

    const transcript = path.join(sessionDir, 'session-qoder.jsonl')
    const lines = [
      {
        type: 'workspace-directories',
        sessionId: 'session-qoder',
        directories: [ws]
      },
      {
        type: 'user',
        timestamp: '2026-12-15T10:00:00.000Z',
        message: { role: 'user', content: '生成交付报告 docx' }
      },
      {
        type: 'assistant',
        timestamp: '2026-12-15T10:00:05.000Z',
        message: {
          role: 'assistant',
          stop_reason: 'tool_use',
          content: [
            { type: 'tool_use', id: 't1', name: 'Write', input: { file_path: deliverable, content: 'x' } }
          ]
        }
      },
      {
        type: 'user',
        timestamp: '2026-12-15T10:00:06.000Z',
        message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] }
      },
      {
        type: 'assistant',
        timestamp: '2026-12-15T10:00:07.000Z',
        message: {
          role: 'assistant',
          stop_reason: 'end_turn',
          content: [{ type: 'text', text: '已完成 交付报告.docx' }]
        }
      },
      {
        type: 'user',
        timestamp: '2026-12-15T10:05:00.000Z',
        message: { role: 'user', content: '再继续' }
      },
      {
        type: 'assistant',
        timestamp: '2026-12-15T10:05:02.000Z',
        message: {
          role: 'assistant',
          stop_reason: 'tool_use',
          content: [
            { type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'echo working' } }
          ]
        }
      }
    ]
      .map((o) => JSON.stringify(o))
      .join('\n')
    fs.writeFileSync(transcript, lines, 'utf8')

    const matched = findMatchingTranscript(ws, { sessionRoots: [], qoderRoots: [projectsRoot] })
    assert.equal(matched?.conversationId, 'session-qoder')

    const latest = parseLatestDeliverableTurn(transcript, { onlyCompletedTurns: true })
    assert.equal(latest?.inProgress, true)
    assert.equal(latest?.userPrompt, '生成交付报告 docx')
    assert.equal(latest?.toolWriteTokens.some((t) => t.includes('交付报告.docx')), true)
    assert.ok(latest?.mentionedTokens.includes('交付报告.docx'))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('qoder integration merges hook and MCP server without clobbering existing config', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-qoder-home-'))
  try {
    const qoderDir = path.join(fakeHome, '.qoder')
    fs.mkdirSync(qoderDir, { recursive: true })
    const settingsPath = path.join(qoderDir, 'settings.json')
    const mcpPath = path.join(qoderDir, 'mcp.json')
    fs.writeFileSync(
      settingsPath,
      JSON.stringify({
        model: { name: 'auto' },
        hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo keep' }] }] }
      }),
      'utf8'
    )
    fs.writeFileSync(
      mcpPath,
      JSON.stringify({ mcpServers: { existing: { command: 'node', args: ['x.mjs'] } } }),
      'utf8'
    )

    const enabled = setChatIntegrationEnabled({ pluginRoot: fakeHome, enable: true, homeDir: fakeHome })
    assert.equal(enabled.hookInstalled, true)
    assert.equal(enabled.qoderHookInstalled, true)
    assert.equal(enabled.qoderMcpInstalled, true)

    const settingsAfter = JSON.parse(fs.readFileSync(settingsPath, 'utf8'))
    assert.equal(settingsAfter.model.name, 'auto')
    assert.equal(settingsAfter.hooks.Stop.length, 2)
    assert.ok(settingsAfter.hooks.Stop[0].hooks[0].command.includes('echo keep'))
    assert.ok(settingsAfter.hooks.Stop[1].hooks[0].command.includes('qoder-hook-bridge.mjs'))
    assert.ok(settingsAfter.mcpServers['deliverables-radar'])

    const mcpAfter = JSON.parse(fs.readFileSync(mcpPath, 'utf8'))
    assert.ok(mcpAfter.mcpServers.existing)
    assert.ok(mcpAfter.mcpServers['deliverables-radar'])
    assert.ok(mcpAfter.mcpServers['deliverables-radar'].args[0].endsWith(path.join('src', 'entries', 'mcp-server.mjs')))

    const disabled = setChatIntegrationEnabled({ pluginRoot: fakeHome, enable: false, homeDir: fakeHome })
    assert.equal(disabled.hookInstalled, false)
    assert.equal(disabled.qoderHookInstalled, false)
    assert.equal(disabled.qoderMcpInstalled, false)
    const settingsRemoved = JSON.parse(fs.readFileSync(settingsPath, 'utf8'))
    assert.equal(settingsRemoved.hooks.Stop.length, 1)
    assert.ok(settingsRemoved.hooks.Stop[0].hooks[0].command.includes('echo keep'))
    assert.equal(settingsRemoved.mcpServers['deliverables-radar'], undefined)
    const mcpRemoved = JSON.parse(fs.readFileSync(mcpPath, 'utf8'))
    assert.ok(mcpRemoved.mcpServers.existing)
    assert.equal(mcpRemoved.mcpServers['deliverables-radar'], undefined)
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true })
  }
})

test('groups candidate files by real transcript turns instead of mtime', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-turn-groups-'))
  try {
    const ws = path.join(root, 'ws')
    const projectsRoot = path.join(root, 'qoder-projects')
    const sessionDir = path.join(projectsRoot, 'C--fake-workspace')
    fs.mkdirSync(ws, { recursive: true })
    fs.mkdirSync(sessionDir, { recursive: true })
    const oldDoc = path.join(ws, '旧版报告.md')
    const helper = path.join(ws, 'build_aid.py')
    fs.writeFileSync(oldDoc, '# old report')
    fs.writeFileSync(helper, 'print(1)')

    const p = (name) => name
    const transcript = path.join(sessionDir, 'session-turns.jsonl')
    const lines = [
      { type: 'workspace-directories', sessionId: 'session-turns', directories: [ws] },
      {
        type: 'user',
        timestamp: '2000-01-01T00:00:00.000Z',
        message: { role: 'user', content: p('生成旧版报告') }
      },
      {
        type: 'assistant',
        timestamp: '2000-01-01T00:00:05.000Z',
        message: {
          role: 'assistant',
          stop_reason: 'tool_use',
          content: [{ type: 'tool_use', id: 'a1', name: 'Write', input: { file_path: oldDoc, content: 'x' } }]
        }
      },
      {
        type: 'user',
        timestamp: '2000-01-01T00:00:06.000Z',
        message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'a1', content: 'ok' }] }
      },
      {
        type: 'assistant',
        timestamp: '2000-01-01T00:00:07.000Z',
        message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: '旧版报告已完成' }] }
      },
      {
        type: 'user',
        timestamp: '2000-01-01T00:10:00.000Z',
        message: { role: 'user', content: p('写一个辅助脚本') }
      },
      {
        type: 'assistant',
        timestamp: '2000-01-01T00:10:05.000Z',
        message: {
          role: 'assistant',
          stop_reason: 'tool_use',
          content: [{ type: 'tool_use', id: 'a2', name: 'Write', input: { file_path: helper, content: 'print(1)' } }]
        }
      },
      {
        type: 'user',
        timestamp: '2000-01-01T00:10:06.000Z',
        message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'a2', content: 'ok' }] }
      },
      {
        type: 'assistant',
        timestamp: '2000-01-01T00:10:07.000Z',
        message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: '脚本已完成' }] }
      }
    ]
      .map((o) => JSON.stringify(o))
      .join('\n')
    fs.writeFileSync(transcript, lines, 'utf8')

    const grouped = collectDeliverableTurnGroups({
      workspacePath: ws,
      sessionRoots: [],
      qoderRoots: [projectsRoot],
      onlyCompletedTurns: true
    })
    assert.equal(grouped.groups.length, 2)
    assert.equal(grouped.groups[0].userPrompt, '写一个辅助脚本')
    assert.deepEqual(grouped.groups[0].candidates.map((c) => c.name), ['build_aid.py'])
    assert.equal(grouped.groups[0].turnScope, 'current')
    assert.equal(grouped.groups[1].userPrompt, '生成旧版报告')
    assert.deepEqual(grouped.groups[1].candidates.map((c) => c.name), ['旧版报告.md'])
    assert.equal(grouped.groups[1].turnScope, 'recent_session')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('keeps deleted turn deliverables marked missing in sidebar data and chat card', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-missing-'))
  const scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-missing-scratch-'))
  try {
    const ws = path.join(root, 'ws')
    const projectsRoot = path.join(root, 'qoder-projects')
    const sessionDir = path.join(projectsRoot, 'C--fake-workspace')
    fs.mkdirSync(ws, { recursive: true })
    fs.mkdirSync(sessionDir, { recursive: true })
    const deletedDoc = path.join(ws, '已删除方案.docx')
    const transcript = path.join(sessionDir, 'session-missing.jsonl')
    const lines = [
      { type: 'workspace-directories', sessionId: 'session-missing', directories: [ws] },
      { type: 'user', timestamp: '2000-01-01T00:00:00.000Z', message: { role: 'user', content: '生成方案 docx' } },
      {
        type: 'assistant',
        timestamp: '2000-01-01T00:00:05.000Z',
        message: {
          role: 'assistant',
          stop_reason: 'tool_use',
          content: [{ type: 'tool_use', id: 'm1', name: 'Write', input: { file_path: deletedDoc, content: 'x' } }]
        }
      },
      {
        type: 'user',
        timestamp: '2000-01-01T00:00:06.000Z',
        message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'm1', content: 'ok' }] }
      },
      {
        type: 'assistant',
        timestamp: '2000-01-01T00:00:07.000Z',
        message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: '已完成 已删除方案.docx' }] }
      }
    ]
      .map((o) => JSON.stringify(o))
      .join('\n')
    fs.writeFileSync(transcript, lines, 'utf8')

    const grouped = collectDeliverableTurnGroups({
      workspacePath: ws,
      sessionRoots: [],
      qoderRoots: [projectsRoot],
      onlyCompletedTurns: true
    })
    const candidates = grouped.groups[0].candidates
    assert.equal(candidates.length, 1)
    assert.equal(candidates[0].name, '已删除方案.docx')
    assert.equal(candidates[0].missing, true)

    const ranked = classifyAndRankDeliverables(candidates, { userPrompt: '生成方案 docx' })
    assert.equal(ranked.items[0].tier, 'primary')
    assert.equal(ranked.items[0].missing, true)

    const html = renderDeliverablesHtml({ deliverables: ranked.items, suppressed: [], intent: ranked.intent })
    assert.ok(html.includes('is-missing'))
    assert.ok(html.includes('已删除方案.docx'))

    const prevScratch = process.env.ORCA_CHAT_SCRATCH_DIR
    process.env.ORCA_CHAT_SCRATCH_DIR = scratchDir
    const visual = emitChatVisualCard({ deliverables: ranked.items, suppressed: [], intent: ranked.intent })
    if (prevScratch === undefined) delete process.env.ORCA_CHAT_SCRATCH_DIR
    else process.env.ORCA_CHAT_SCRATCH_DIR = prevScratch
    assert.ok(visual.visualTag && visual.visualTag.includes('deliverables-'))
    const cardHtml = fs.readFileSync(visual.filePath, 'utf8')
    assert.ok(cardHtml.includes('is-missing'))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
    fs.rmSync(scratchDir, { recursive: true, force: true })
  }
})

test('ignores synthetic Deliverables Radar hook turns when grouping turns', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-synthetic-turn-'))
  try {
    const ws = path.join(root, 'ws')
    const projectsRoot = path.join(root, 'qoder-projects')
    const sessionDir = path.join(projectsRoot, 'C--fake-workspace')
    fs.mkdirSync(ws, { recursive: true })
    fs.mkdirSync(sessionDir, { recursive: true })
    const transcript = path.join(sessionDir, 'session-synthetic.jsonl')
    const lines = [
      { type: 'workspace-directories', sessionId: 'session-synthetic', directories: [ws] },
      { type: 'user', timestamp: '2000-01-01T00:00:00.000Z', message: { role: 'user', content: '正常对话' } },
      {
        type: 'assistant',
        timestamp: '2000-01-01T00:00:07.000Z',
        message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: '完成' }] }
      },
      {
        type: 'user',
        timestamp: '2000-01-01T00:00:08.000Z',
        message: {
          role: 'user',
          content: '[Deliverables Radar] Ready-to-render deliverable card prepared. Include: ::orca-visual{file="deliverables-abc.html"}'
        }
      },
      {
        type: 'assistant',
        timestamp: '2000-01-01T00:00:09.000Z',
        message: {
          role: 'assistant',
          stop_reason: 'end_turn',
          content: [{ type: 'text', text: '::orca-visual{file="deliverables-abc.html"}' }]
        }
      }
    ]
      .map((o) => JSON.stringify(o))
      .join('\n')
    fs.writeFileSync(transcript, lines, 'utf8')

    const grouped = collectDeliverableTurnGroups({
      workspacePath: ws,
      sessionRoots: [],
      qoderRoots: [projectsRoot],
      onlyCompletedTurns: true
    })
    assert.equal(grouped.groups.length, 1)
    assert.equal(grouped.groups[0].userPrompt, '正常对话')
    assert.equal(grouped.groups[0].candidates.some((c) => c.name.includes('deliverables-abc')), false)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('extractFileTokensFromText decodes file:/// URLs without breaking drive prefixes', () => {
  const tokens = extractFileTokensFromText(
    '已生成 [算力汇报（2）.docx](file:///C:/Users/alice/Desktop/%E7%AE%97%E5%8A%9B%E5%BA%95%E5%BA%A7/report%20(final)%20%282%29.docx) 与 [notes](file:///tmp/out%20(1).md)。'
  )
  assert.equal(tokens.includes('C:/Users/alice/Desktop/算力底座/report (final) (2).docx'), true)
  assert.equal(tokens.includes('/tmp/out (1).md'), true)
  assert.equal(tokens.some((t) => t.startsWith('e:///')), false)
})

test('collectCandidateFiles bounds completed turns when onlyCompletedTurns is false and isolates Bot internals', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-bot-fix-'))
  try {
    const botWs = path.join(root, '.orca', 'bots', 'bot-5')
    const extDir = path.join(root, 'Desktop', '算力底座')
    const scriptsDir = path.join(botWs, 'skills', 'demo')
    const journalDir = path.join(botWs, 'memory', 'journal')
    fs.mkdirSync(botWs, { recursive: true })
    fs.mkdirSync(extDir, { recursive: true })
    fs.mkdirSync(scriptsDir, { recursive: true })
    fs.mkdirSync(journalDir, { recursive: true })

    fs.writeFileSync(path.join(botWs, 'bot.json'), '{"name":"bot-5"}')
    fs.writeFileSync(path.join(botWs, 'AGENTS.md'), '# agents')
    fs.writeFileSync(path.join(botWs, 'MEMORY.md'), '# memory')
    fs.writeFileSync(path.join(botWs, 'SOUL.md'), '# soul')
    fs.writeFileSync(path.join(scriptsDir, 'SKILL.md'), '# skill')
    const journalFile = path.join(journalDir, '2026-12.md')
    fs.writeFileSync(journalFile, '# journal update')
    const laterFile = path.join(botWs, 'later-output.docx')
    fs.writeFileSync(laterFile, 'later')
    const extDoc = path.join(extDir, '算力底座报告 (final).docx')
    fs.writeFileSync(extDoc, 'docx-content')

    const tStart = new Date('2026-12-30T01:00:00.000Z').getTime()
    const tDone = new Date('2026-12-30T01:01:00.000Z').getTime()
    const tLater = tDone + 3600_000
    fs.utimesSync(journalFile, new Date(tDone), new Date(tDone))
    fs.utimesSync(extDoc, new Date(tDone), new Date(tDone))
    fs.utimesSync(laterFile, new Date(tLater), new Date(tLater))

    const sessionFile = path.join(root, 'bot-session.jsonl')
    const extUrl = `file:///${extDir.replace(/\\/g, '/')}/${encodeURIComponent('算力底座报告 (final).docx')}`
    fs.writeFileSync(
      sessionFile,
      [
        { type: 'USER_INPUT', content: '生成算力底座报告', created_at: new Date(tStart).toISOString() },
        {
          type: 'PLANNER_RESPONSE',
          content: '',
          tool_calls: [{ name: 'run_command', args: { CommandLine: `python gen.py "${extDoc}"` } }],
          status: 'RUNNING',
          created_at: new Date(tStart + 5000).toISOString()
        },
        {
          type: 'PLANNER_RESPONSE',
          content: `已完成 [算力底座报告](${extUrl})`,
          status: 'DONE',
          created_at: new Date(tDone).toISOString()
        }
      ]
        .map((r) => JSON.stringify(r))
        .join('\n'),
      'utf8'
    )

    const collected = collectCandidateFiles({
      workspacePath: botWs,
      transcriptPath: sessionFile,
      onlyCompletedTurns: false
    })
    assert.equal(collected.candidates.some((c) => c.absPath === laterFile), false)
    assert.equal(collected.candidates.some((c) => c.absPath === extDoc), true)

    const ranked = classifyAndRankDeliverables(
      [
        ...collected.candidates,
        {
          absPath: path.join(botWs, 'bot.json'),
          relPath: 'bot.json',
          name: 'bot.json',
          ext: '.json',
          sizeBytes: 16,
          mtimeMs: tDone,
          fromWorkspaceFallback: true
        },
        {
          absPath: journalFile,
          relPath: 'memory/journal/2026-12.md',
          name: '2026-12.md',
          ext: '.md',
          sizeBytes: 16,
          mtimeMs: tDone,
          fromToolWrite: true
        },
        {
          absPath: path.join(botWs, 'MEMORY.md'),
          relPath: 'MEMORY.md',
          name: 'MEMORY.md',
          ext: '.md',
          sizeBytes: 8,
          mtimeMs: tDone,
          fromToolWrite: true
        }
      ],
      { userPrompt: '生成算力底座报告' }
    )
    assert.deepEqual(
      ranked.items.filter((d) => d.tier === 'primary').map((d) => d.name),
      ['算力底座报告 (final).docx']
    )
    assert.equal(ranked.suppressed.some((d) => d.name === 'bot.json'), true)
    assert.equal(ranked.suppressed.some((d) => d.name === '2026-12.md'), true)
    assert.equal(ranked.items.find((d) => d.name === 'MEMORY.md')?.tier, 'supporting')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('hook-bridge and qoder-hook-bridge stay silent on read-only turns and respect QODERCN_CONFIG_DIR', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-hook-readonly-'))
  try {
    const ws = path.join(root, 'ws')
    const artDir = path.join(root, 'art')
    const scratchDir = path.join(artDir, 'scratch')
    const fakeHome = path.join(root, 'home')
    const customQoderCn = path.join(root, 'custom-qodercn')
    fs.mkdirSync(ws, { recursive: true })
    fs.mkdirSync(scratchDir, { recursive: true })
    fs.mkdirSync(fakeHome, { recursive: true })
    fs.mkdirSync(customQoderCn, { recursive: true })

    // Old file from hours ago (not modified in current turn)
    const oldDoc = path.join(ws, 'old-report.docx')
    fs.writeFileSync(oldDoc, 'old-docx')
    const oldTime = new Date(Date.now() - 4 * 3600_000)
    fs.utimesSync(oldDoc, oldTime, oldTime)

    // Transcript with an earlier turn that wrote old-report.docx, and a latest read-only turn
    const transcript = path.join(root, 'transcript.jsonl')
    const t1 = new Date(Date.now() - 4 * 3600_000).toISOString()
    const t2 = new Date(Date.now() - 5000).toISOString()
    fs.writeFileSync(
      transcript,
      [
        { type: 'USER_INPUT', content: '生成旧报告', created_at: t1 },
        {
          type: 'PLANNER_RESPONSE',
          content: '已生成 old-report.docx',
          tool_calls: [{ name: 'write_file', args: { Path: oldDoc } }],
          status: 'DONE',
          created_at: t1
        },
        { type: 'USER_INPUT', content: '检查一下 old-report.docx 有没有问题', created_at: t2 },
        {
          type: 'PLANNER_RESPONSE',
          content: '已只读检查 old-report.docx，没有发现问题。',
          status: 'DONE',
          created_at: t2
        }
      ]
        .map((r) => JSON.stringify(r))
        .join('\n'),
      'utf8'
    )

    const env = {
      ...process.env,
      HOME: fakeHome,
      USERPROFILE: fakeHome,
      ORCA_CHAT_SCRATCH_DIR: scratchDir,
      QODERCN_CONFIG_DIR: customQoderCn
    }

    // 1. Antigravity hook-bridge must stay silent on read-only turn
    const agyOut = execFileSync(process.execPath, [path.resolve('src/entries/hook-bridge.mjs')], {
      input: JSON.stringify({
        hookEventName: 'PostInvocation',
        invocationNum: 0,
        conversationId: 'conv-readonly',
        workspacePaths: [ws],
        artifactDirectoryPath: artDir,
        transcriptPath: transcript,
        lastUserInput: '检查一下 old-report.docx 有没有问题'
      }),
      encoding: 'utf8',
      env
    })
    assert.equal(agyOut.trim(), '{}')
    assert.equal(fs.readdirSync(scratchDir).filter((f) => f.endsWith('.html')).length, 0)

    // 2. qoder-hook-bridge must stay silent on read-only turn
    const qoderReadOnlyOut = execFileSync(process.execPath, [path.resolve('src/entries/qoder-hook-bridge.mjs')], {
      input: JSON.stringify({
        hook_event_name: 'Stop',
        session_id: 'q-readonly',
        cwd: ws,
        transcript_path: transcript,
        lastUserInput: '检查一下 old-report.docx 有没有问题'
      }),
      encoding: 'utf8',
      env
    })
    assert.equal(qoderReadOnlyOut.trim(), '{}')

    // 3. qoder-hook-bridge emits block+visual on actual write turn, and respects stop_hook_active & QODERCN_CONFIG_DIR disable
    const newDoc = path.join(ws, '交付方案.docx')
    fs.writeFileSync(newDoc, 'new-docx-bytes')
    const writeTranscript = path.join(customQoderCn, 'projects', 'ws', 'write-session.jsonl')
    fs.mkdirSync(path.dirname(writeTranscript), { recursive: true })
    const tNow = new Date().toISOString()
    fs.writeFileSync(
      writeTranscript,
      [
        { type: 'user', timestamp: tNow, message: { role: 'user', content: '生成交付方案 docx' } },
        {
          type: 'assistant',
          timestamp: tNow,
          message: {
            role: 'assistant',
            stop_reason: 'end_turn',
            content: [
              { type: 'tool_use', name: 'Write', input: { file_path: newDoc } },
              { type: 'text', text: '已生成 交付方案.docx' }
            ]
          }
        }
      ]
        .map((r) => JSON.stringify(r))
        .join('\n'),
      'utf8'
    )

    const stopActiveOut = execFileSync(process.execPath, [path.resolve('src/entries/qoder-hook-bridge.mjs')], {
      input: JSON.stringify({
        hook_event_name: 'Stop',
        stop_hook_active: true,
        session_id: 'q-write-1',
        cwd: ws,
        transcript_path: writeTranscript
      }),
      encoding: 'utf8',
      env
    })
    assert.equal(stopActiveOut.trim(), '{}')

    const writeOut = execFileSync(process.execPath, [path.resolve('src/entries/qoder-hook-bridge.mjs')], {
      input: JSON.stringify({
        hook_event_name: 'Stop',
        session_id: 'q-write-1',
        cwd: ws,
        transcript_path: writeTranscript
      }),
      encoding: 'utf8',
      env
    })
    const parsedWrite = JSON.parse(writeOut)
    assert.equal(parsedWrite.decision, 'block')
    assert.ok(String(parsedWrite.reason).includes('::orca-visual{file="deliverables-'))

    // Disable qoder-cn via prefs.json and verify custom QODERCN_CONFIG_DIR path is suppressed
    const prefsDir = path.join(fakeHome, '.orca', 'deliverables-radar')
    fs.mkdirSync(prefsDir, { recursive: true })
    fs.writeFileSync(path.join(prefsDir, 'prefs.json'), JSON.stringify({ disabledAgents: ['qoder-cn'] }), 'utf8')
    const disabledOut = execFileSync(process.execPath, [path.resolve('src/entries/qoder-hook-bridge.mjs')], {
      input: JSON.stringify({
        hook_event_name: 'Stop',
        session_id: 'q-write-2',
        cwd: ws,
        transcript_path: writeTranscript
      }),
      encoding: 'utf8',
      env
    })
    assert.equal(disabledOut.trim(), '{}')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('classifyAndRankDeliverables deduplicates mixed-slash paths on Windows', () => {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-dedup-'))
  try {
    const file = path.join(baseDir, 'summary.docx')
    fs.writeFileSync(file, 'docx')
    const forward = file.replace(/\\/g, '/')
    const back = file.replace(/\//g, '\\')
    const ranked = classifyAndRankDeliverables(
      [
        { absPath: forward, relPath: 'summary.docx', name: 'summary.docx', ext: '.docx', sizeBytes: 4, mtimeMs: Date.now(), fromToolWrite: true },
        { absPath: back, relPath: 'summary.docx', name: 'summary.docx', ext: '.docx', sizeBytes: 4, mtimeMs: Date.now(), mentionedInResponse: true }
      ],
      { userPrompt: '生成 summary.docx' }
    )
    assert.equal(ranked.deliverables.length, 1)
    assert.equal(ranked.deliverables[0].name, 'summary.docx')
    assert.equal(ranked.deliverables[0].tier, 'primary')
    assert.ok(ranked.deliverables[0].score >= 100)
  } finally {
    fs.rmSync(baseDir, { recursive: true, force: true })
  }
})

test('transcript parse cache reuses parsed turns for unchanged files and invalidates on write', async () => {
  const { clearTranscriptParseCache, getTranscriptCacheStats, parseDeliverableTurns } = await import('../src/core/collector.mjs')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-cache-test-'))
  try {
    clearTranscriptParseCache()
    const file = path.join(dir, 'session.jsonl')
    const line1 = JSON.stringify({ type: 'USER_INPUT', content: '生成报告', created_at: '2026-12-31T01:00:00Z' })
    const line2 = JSON.stringify({ type: 'PLANNER_RESPONSE', content: '已完成 report.docx', status: 'DONE', created_at: '2026-12-31T01:00:05Z' })
    fs.writeFileSync(file, `${line1}\n${line2}\n`, 'utf8')

    const first = parseDeliverableTurns(file)
    assert.ok(first && first.turns.length === 1)
    const afterFirst = getTranscriptCacheStats()
    assert.equal(afterFirst.parsedMisses, 1)
    assert.equal(afterFirst.parsedHits, 0)

    const second = parseDeliverableTurns(file)
    assert.ok(second && second.turns.length === 1)
    const afterSecond = getTranscriptCacheStats()
    assert.equal(afterSecond.parsedHits, 1)

    // Append another turn (changes size) and verify cache invalidates cleanly
    const line3 = JSON.stringify({ type: 'USER_INPUT', content: '再生成一份表', created_at: '2026-12-31T01:01:00Z' })
    const line4 = JSON.stringify({ type: 'PLANNER_RESPONSE', content: '已完成 metrics.xlsx', status: 'DONE', created_at: '2026-12-31T01:01:05Z' })
    fs.writeFileSync(file, `${line1}\n${line2}\n${line3}\n${line4}\n`, 'utf8')
    const third = parseDeliverableTurns(file)
    assert.ok(third && third.turns.length === 2)
    assert.equal(getTranscriptCacheStats().parsedMisses, 2)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
