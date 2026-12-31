import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { classifyAndRankDeliverables } from '../core/classifier.mjs'
import { collectCandidateFiles } from '../core/collector.mjs'
import { emitChatVisualCard } from '../core/card-html.mjs'
import { getDeliverablesIndexDir, readGlobalPrefs } from '../core/hook-installer.mjs'
import { atomicWrite } from '../core/file-transaction.mjs'

const SERVER_INFO = {
  name: 'deliverables-radar',
  version: '0.1.58'
}

const TOOLS = [
  {
    name: 'deliverables_summarize',
    description:
      'Call this tool once near the end of any turn that creates or updates user-facing deliverables (documents, reports, spreadsheets, diagrams, HTML previews, exported images, or requested code artifacts). It collects and ranks deliverables, filters out intermediate process scripts, saves a local MCP index, and returns the exact ::orca-visual inline deliverable card line to include at the very bottom of your final reply.',
    inputSchema: {
      type: 'object',
      properties: {
        workspacePath: {
          type: 'string',
          description: 'Absolute path to the active workspace (defaults to current working directory).'
        },
        userGoal: {
          type: 'string',
          description: 'Optional user request text used to prioritize relevant deliverable formats.'
        },
        filePaths: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional explicit candidate file paths produced in this turn.'
        },
        summaryNotes: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description: 'Optional mapping from filename or relative path to a concise 1-line delivery note.'
        },
        includeProcess: {
          type: 'boolean',
          description: 'Whether to keep intermediate scripts in the main list instead of folding them.'
        }
      }
    }
  }
]

function writeIndexSnapshot(workspacePath, snapshot) {
  try {
    const dir = getDeliverablesIndexDir(os.homedir())
    fs.mkdirSync(dir, { recursive: true })
    const hash = crypto.createHash('sha1').update(path.resolve(workspacePath)).digest('hex').slice(0, 12)
    atomicWrite(path.join(dir, `${hash}.mcp.json`), JSON.stringify(snapshot, null, 2))
  } catch (err) {
    process.stderr.write(`[deliverables-radar mcp] index write warning: ${String(err)}\n`)
  }
}

function handleSummarize(args = {}) {
  const workspacePath = path.resolve(args.workspacePath || process.cwd())
  const prefs = readGlobalPrefs(os.homedir())
  const extraExcludes = Array.isArray(prefs.extraExcludedGlobs) ? prefs.extraExcludedGlobs : []
  const collected = collectCandidateFiles({
    workspacePath,
    userPrompt: args.userGoal || '',
    explicitFiles: Array.isArray(args.filePaths) ? args.filePaths : [],
    scanAgySessions: true,
    extraExcludes
  })

  const ranked = classifyAndRankDeliverables(collected.candidates, {
    userPrompt: args.userGoal || collected.userPrompt || '',
    extraExcludes,
    includeArchivedVersions: prefs.includeArchivedVersions === true
  })

  const includeProcess =
    args.includeProcess !== undefined ? Boolean(args.includeProcess) : prefs.filterProcessDeliverables === false
  const primaryAndSupporting = includeProcess ? ranked.items : ranked.deliverables
  const suppressed = includeProcess ? [] : ranked.suppressed

  const visual = emitChatVisualCard({
    deliverables: primaryAndSupporting,
    suppressed,
    intent: ranked.intent,
    conversationId: collected.conversationId,
    summaryNotes: args.summaryNotes && typeof args.summaryNotes === 'object' ? args.summaryNotes : {},
    lang: prefs.language,
    themeMode: prefs.themeMode,
    maxVisibleItems: prefs.chatCardMaxItems
  })

  writeIndexSnapshot(workspacePath, {
    workspacePath,
    conversationId: collected.conversationId,
    intent: ranked.intent,
    turnScope: collected.turnScope,
    deliverables: primaryAndSupporting,
    suppressed,
    updatedAtMs: Date.now()
  })

  const lines = []
  if (visual.visualTag) {
    lines.push('Include this exact line at the bottom of your reply (outside code blocks):')
    lines.push(visual.visualTag)
  } else if (visual.markdownFallback) {
    lines.push('Include this concise deliverable list at the bottom of your reply:')
    lines.push(visual.markdownFallback)
  } else {
    lines.push('No user-facing deliverable files detected for this turn.')
  }

  return {
    content: [
      {
        type: 'text',
        text: lines.join('\n\n')
      }
    ],
    structuredContent: {
      intent: ranked.intent,
      visualTag: visual.visualTag,
      deliverablesCount: primaryAndSupporting.length,
      suppressedCount: suppressed.length,
      deliverables: primaryAndSupporting.map((d) => ({
        name: d.name,
        relPath: d.relPath,
        absPath: d.absPath,
        tier: d.tier,
        role: d.roleLabel,
        size: d.sizeLabel
      }))
    }
  }
}

function sendResponse(id, result) {
  if (id === undefined || id === null) return
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`)
}

function sendError(id, code, message) {
  if (id === undefined || id === null) return
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`)
}

function handleMessage(rawLine) {
  let msg
  try {
    msg = JSON.parse(rawLine)
  } catch {
    return
  }
  const { id, method, params } = msg || {}
  if (!method) return

  if (method === 'initialize') {
    sendResponse(id, {
      protocolVersion: params?.protocolVersion || '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: SERVER_INFO
    })
    return
  }

  if (method === 'notifications/initialized' || method === 'ping') {
    if (id !== undefined) sendResponse(id, {})
    return
  }

  if (method === 'tools/list') {
    sendResponse(id, { tools: TOOLS })
    return
  }

  if (method === 'tools/call') {
    const toolName = params?.name
    if (toolName === 'deliverables_summarize') {
      try {
        sendResponse(id, handleSummarize(params?.arguments || {}))
      } catch (err) {
        sendError(id, -32603, err instanceof Error ? err.message : String(err))
      }
      return
    }
    sendError(id, -32601, `Unknown tool: ${String(toolName)}`)
    return
  }

  if (id !== undefined) {
    sendError(id, -32601, `Method not found: ${method}`)
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity })
rl.on('line', (line) => {
  const trimmed = line.trim()
  if (trimmed) handleMessage(trimmed)
})
