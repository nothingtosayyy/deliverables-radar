import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { AGENT_CATALOG } from '../src/core/agents/catalog.mjs'
import { discoverAgentTranscripts } from '../src/core/agents/locator.mjs'
import { parseDeliverableTurns } from '../src/core/collector.mjs'
import { discoverOpencodeCandidates } from '../src/core/agents/opencode.mjs'

const home = process.argv.includes('--home')
  ? process.argv[process.argv.indexOf('--home') + 1]
  : os.homedir()

const candidates = discoverAgentTranscripts({ home })
const sqliteCandidates = discoverOpencodeCandidates({ home })
const byAgent = new Map()
for (const c of [...candidates, ...sqliteCandidates]) {
  if (!byAgent.has(c.agentId)) byAgent.set(c.agentId, [])
  byAgent.get(c.agentId).push(c)
}

const report = {
  home,
  agents: AGENT_CATALOG.map((def) => {
    const roots = (def.searchRoots || []).map((rel) => path.join(home, rel))
    const foundRoots = roots.filter((root) => fs.existsSync(root))
    const files = (byAgent.get(def.id) || []).sort((a, b) => b.mtimeMs - a.mtimeMs)
    let parsedTurns = 0
    let parseError = null
    if (files[0]) {
      try {
        const parsed = parseDeliverableTurns(files[0].transcriptPath, { onlyCompletedTurns: true })
        parsedTurns = parsed?.turns?.length ?? 0
      } catch (err) {
        parseError = err instanceof Error ? err.message : String(err)
      }
    }
    return {
      id: def.id,
      label: def.label,
      level: def.level,
      existingRoots: foundRoots,
      sessionFiles: files.length,
      latest: files[0]?.transcriptPath || null,
      latestFormat: files[0]?.format || null,
      parsedTurns,
      parseError
    }
  })
}

console.log(JSON.stringify(report, null, 2))
