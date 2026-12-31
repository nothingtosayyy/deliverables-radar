import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import { AGENT_CATALOG } from '../src/core/agents/catalog.mjs'
import { FileTransaction } from '../src/core/file-transaction.mjs'
import { ADDITIONAL_AGENT_IDS, CORE_INTEGRATION_IDS, KNOWN_INTEGRATION_AGENTS } from '../src/core/agents/integrations.mjs'
import { ensureAntigravityMcpSynced, getIntegrationStatus, setAgentIntegrationEnabled, setChatIntegrationEnabled, writeGlobalPrefs } from '../src/core/hook-installer.mjs'

function withConfigHome(check) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-config-safety-'))
  const write = (rel, content) => {
    const file = path.join(home, rel)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
    return file
  }
  const toggle = (agentId, enable) => setAgentIntegrationEnabled({ pluginRoot: home, homeDir: home, agentId, enable })
  try { check({ home, write, toggle }) } finally { fs.rmSync(home, { recursive: true, force: true }) }
}

test('OpenCode owners retain shared config until the last enabled owner disables', () => {
  for (const order of [['opencode', 'opencode2'], ['opencode2', 'opencode']]) {
    withConfigHome(({ home, write, toggle }) => {
      const file = write('.opencode.json', '{"mcp":{"other":{}}}')
      const first = toggle(order[0], true)
      assert.equal(first.installedAgents.includes(order[0]), true)
      assert.equal(first.installedAgents.includes(order[1]), false)
      toggle(order[1], true)
      const remaining = toggle(order[0], false)
      assert.equal(remaining.installedAgents.includes(order[1]), true)
      assert.ok(JSON.parse(fs.readFileSync(file, 'utf8')).mcp['deliverables-radar'])
      assert.ok(fs.readFileSync(path.join(home, '.config/opencode/AGENTS.md'), 'utf8').includes('deliverables-radar:start'))
      toggle(order[1], false)
      assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).mcp['deliverables-radar'], undefined)
      assert.ok(JSON.parse(fs.readFileSync(file, 'utf8')).mcp.other)
    })
  }
})

test('invalid second Qoder config aborts without changing the first config or backups', () => {
  withConfigHome(({ home, write, toggle }) => {
    const file = write('.qoder/settings.json', '{"model":"keep"}')
    write('.qoder/mcp.json', '{invalid')
    assert.throws(() => toggle('qoder', true), /invalid JSON/)
    assert.equal(fs.readFileSync(file, 'utf8'), '{"model":"keep"}')
    assert.equal(fs.existsSync(`${file}.bak-deliverables`), false)
    assert.equal(fs.existsSync(path.join(home, '.orca/deliverables-radar/prefs.json')), false)
  })
})

test('invalid JSON object shapes are refused without erasing unrelated config', () => {
  for (const text of ['[]', 'null', '{"mcpServers":[]}']) {
    withConfigHome(({ write, toggle }) => {
      const file = write('.codebuddy/settings.json', text)
      assert.throws(() => toggle('codebuddy', true), /object/)
      assert.equal(fs.readFileSync(file, 'utf8'), text)
    })
  }
})

test('mid-commit rename failure restores configs and existing backups', () => {
  withConfigHome(({ home, write, toggle }) => {
    const settings = write('.qoder/settings.json', '{"model":"keep"}')
    const mcp = write('.qoder/mcp.json', '{"mcpServers":{"other":{}}}')
    write('.qoder/settings.json.bak-deliverables', 'older backup')
    const rename = fs.renameSync
    let failed = false
    fs.renameSync = (from, to) => {
      if (to === mcp && !failed) { failed = true; throw new Error('simulated rename failure') }
      return rename(from, to)
    }
    try { assert.throws(() => toggle('qoder', true), /simulated rename failure/) }
    finally { fs.renameSync = rename }
    assert.equal(fs.readFileSync(settings, 'utf8'), '{"model":"keep"}')
    assert.equal(fs.readFileSync(mcp, 'utf8'), '{"mcpServers":{"other":{}}}')
    assert.equal(fs.readFileSync(`${settings}.bak-deliverables`, 'utf8'), 'older backup')
    assert.equal(fs.existsSync(`${mcp}.bak-deliverables`), false)
    assert.equal(fs.existsSync(path.join(home, '.orca/deliverables-radar/prefs.json')), false)
  })
})

test('config transactions refuse external edits before commit and rollback', () => {
  withConfigHome(({ write }) => {
    const file = write('.qoder/settings.json', 'original')
    const staged = new FileTransaction()
    staged.write(file, 'staged')
    fs.writeFileSync(file, 'external')
    assert.throws(() => staged.commit(), /changed during update/)
    assert.equal(fs.readFileSync(file, 'utf8'), 'external')
    assert.equal(fs.existsSync(`${file}.bak-deliverables`), false)
    const committed = new FileTransaction()
    committed.write(file, 'committed')
    committed.commit()
    fs.writeFileSync(file, 'new external')
    assert.throws(() => committed.rollback(), /externally changed/)
    assert.equal(fs.readFileSync(file, 'utf8'), 'new external')
  })
})

test('Antigravity rule replacement and deletion both back up the previous content', () => {
  withConfigHome(({ write, toggle }) => {
    const rule = write('.gemini/config/rules/deliverables-radar.md', 'previous rule')
    toggle('antigravity', true)
    assert.equal(fs.readFileSync(`${rule}.bak-deliverables`, 'utf8'), 'previous rule')
    const installed = fs.readFileSync(rule, 'utf8')
    toggle('antigravity', false)
    assert.equal(fs.existsSync(rule), false)
    assert.equal(fs.readFileSync(`${rule}.bak-deliverables`, 'utf8'), installed)
  })
})

test('partial integration is not reported as fully installed', () => {
  withConfigHome(({ home, write }) => {
    write('.claude.json', '{"mcpServers":{"deliverables-radar":{}}}')
    write('.qoder/mcp.json', '{"mcpServers":{"deliverables-radar":{}}}')
    write('.gemini/config/rules/deliverables-radar.md', 'rule only')
    const status = getIntegrationStatus(home)
    assert.equal(status.installedAgents.includes('claude'), false)
    assert.equal(status.installedAgents.includes('qoder'), false)
    assert.equal(status.installedAgents.includes('antigravity'), false)
  })
})

test('explicit Orca availability rejects backend enable without writing config', () => {
  withConfigHome(({ home, write }) => {
    const file = write('.qoder/settings.json', '{"model":"keep"}')
    assert.throws(() => setAgentIntegrationEnabled({ pluginRoot: home, homeDir: home, agentId: 'qoder', enable: true, availableAgentIds: [] }), /unavailable/)
    assert.equal(fs.readFileSync(file, 'utf8'), '{"model":"keep"}')
  })
})

test('additional agent config writers merge and remove safely', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-agent-configs-'))
  const write = (rel, content) => {
    const file = path.join(home, rel)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content, 'utf8')
    return file
  }
  try {
    const claudeSettings = write('.claude/settings.json', JSON.stringify({ permissions: { allow: [] } }, null, 2))
    const claudeJson = write('.claude.json', JSON.stringify({ mcpServers: { other: { command: 'x' } } }, null, 2))
    const claudeRule = write('.claude/CLAUDE.md', '# My rules\n')
    const codexToml = write(
      '.codex/config.toml',
      'model = "auto"\n\n[mcp_servers.node_repl]\ncommand = "node_repl"\nargs = []\n'
    )
    const codexAgents = write('.codex/AGENTS.md', '# Codex notes\n')
    const copilotMcp = write('.copilot/mcp-config.json', JSON.stringify({ mcpServers: { cp: {} } }, null, 2))
    const opencodeJson = write('.config/opencode/opencode.json', JSON.stringify({ mcp: { old: { type: 'local' } } }, null, 2))
    const qoderCnSettings = write('.qoder-cn/settings.json', JSON.stringify({ model: { name: 'auto' } }, null, 2))
    write('.qoder-cn/bin/qoderclicn', 'cli')
    const codebuddySettings = write('.codebuddy/settings.json', JSON.stringify({ mcpServers: {} }, null, 2))
    const piMcp = write('.pi/agent/mcp.json', JSON.stringify({ mcpServers: {} }, null, 2))
    const ompMcp = write('.omp/agent/mcp.json', JSON.stringify({ mcpServers: {} }, null, 2))
    const grokToml = write('.grok/config.toml', 'model = "grok"\n')

    const enabled = setChatIntegrationEnabled({ pluginRoot: home, enable: true, homeDir: home })
    assert.equal(enabled.hookInstalled, true)
    for (const id of [
      'claude', 'codex', 'codebuddy', 'copilot', 'opencode',
      'opencode2', 'pi', 'omp', 'grok', 'qoder-cn'
    ]) {
      assert.equal(enabled.installedAgents?.includes(id), true, `expected ${id} installed`)
    }

    const claudeSettingsObj = JSON.parse(fs.readFileSync(claudeSettings, 'utf8'))
    assert.ok(claudeSettingsObj.permissions)
    assert.ok(claudeSettingsObj.hooks.Stop.some((g) => g.hooks.some((h) => h.command.includes('qoder-hook-bridge.mjs'))))
    const claudeJsonObj = JSON.parse(fs.readFileSync(claudeJson, 'utf8'))
    assert.ok(claudeJsonObj.mcpServers.other)
    assert.ok(claudeJsonObj.mcpServers['deliverables-radar'])
    const claudeRuleText = fs.readFileSync(claudeRule, 'utf8')
    assert.ok(claudeRuleText.includes('# My rules'))
    assert.ok(claudeRuleText.includes('deliverables-radar:start'))

    const toml = fs.readFileSync(codexToml, 'utf8')
    assert.ok(toml.includes('[mcp_servers.node_repl]'))
    assert.ok(toml.includes('[mcp_servers.deliverables-radar]'))
    assert.ok(toml.includes('mcp-server.mjs'))
    assert.ok(fs.readFileSync(codexAgents, 'utf8').includes('deliverables-radar:start'))
    assert.ok(JSON.parse(fs.readFileSync(copilotMcp, 'utf8')).mcpServers.cp)

    const opencodeObj = JSON.parse(fs.readFileSync(opencodeJson, 'utf8'))
    assert.ok(opencodeObj.mcp.old)
    assert.equal(opencodeObj.mcp['deliverables-radar'].type, 'local')
    assert.ok(opencodeObj.mcp['deliverables-radar'].command.some((c) => c.includes('mcp-server.mjs')))

    const qoderCnObj = JSON.parse(fs.readFileSync(qoderCnSettings, 'utf8'))
    assert.equal(qoderCnObj.model.name, 'auto')
    assert.ok(qoderCnObj.hooks.Stop.length === 1)
    assert.ok(qoderCnObj.mcpServers['deliverables-radar'])
    assert.ok(JSON.parse(fs.readFileSync(codebuddySettings, 'utf8')).mcpServers['deliverables-radar'])
    assert.ok(JSON.parse(fs.readFileSync(piMcp, 'utf8')).mcpServers['deliverables-radar'])
    assert.ok(JSON.parse(fs.readFileSync(ompMcp, 'utf8')).mcpServers['deliverables-radar'])
    assert.ok(fs.readFileSync(grokToml, 'utf8').includes('[mcp_servers.deliverables-radar]'))

    const disabled = setChatIntegrationEnabled({ pluginRoot: home, enable: false, homeDir: home })
    assert.equal(disabled.hookInstalled, false)
    assert.equal(disabled.installedAgents?.length || 0, 0)
    assert.ok(JSON.parse(fs.readFileSync(claudeJson, 'utf8')).mcpServers.other)
    assert.equal(JSON.parse(fs.readFileSync(claudeJson, 'utf8')).mcpServers['deliverables-radar'], undefined)
    assert.equal(JSON.parse(fs.readFileSync(claudeSettings, 'utf8')).hooks.Stop, undefined)
    const ruleAfter = fs.readFileSync(claudeRule, 'utf8')
    assert.ok(ruleAfter.includes('# My rules'))
    assert.equal(ruleAfter.includes('deliverables-radar:start'), false)
    const tomlAfter = fs.readFileSync(codexToml, 'utf8')
    assert.ok(tomlAfter.includes('[mcp_servers.node_repl]'))
    assert.equal(tomlAfter.includes('[mcp_servers.deliverables-radar]'), false)
    assert.ok(fs.readFileSync(codexAgents, 'utf8').includes('# Codex notes'))
    const opencodeAfter = JSON.parse(fs.readFileSync(opencodeJson, 'utf8'))
    assert.ok(opencodeAfter.mcp.old)
    assert.equal(opencodeAfter.mcp['deliverables-radar'], undefined)
    assert.equal(JSON.parse(fs.readFileSync(qoderCnSettings, 'utf8')).hooks.Stop, undefined)
    assert.equal(JSON.parse(fs.readFileSync(piMcp, 'utf8')).mcpServers['deliverables-radar'], undefined)
    assert.equal(fs.readFileSync(grokToml, 'utf8').includes('mcp_servers.deliverables-radar'), false)
    assert.equal(getIntegrationStatus(home).hookInstalled, false)
  } finally {
    fs.rmSync(home, { recursive: true, force: true })
  }
})

test('gates absent Antigravity/Qoder configs and removes empty plugin-created rule files on disable', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-gated-home-'))
  try {
    const copilotMcp = path.join(home, '.copilot', 'mcp-config.json')
    fs.mkdirSync(path.dirname(copilotMcp), { recursive: true })
    fs.writeFileSync(copilotMcp, JSON.stringify({ mcpServers: {} }), 'utf8')

    const enabled = setChatIntegrationEnabled({ pluginRoot: home, enable: true, homeDir: home })
    assert.equal(enabled.installedAgents?.includes('copilot'), true)
    assert.equal(fs.existsSync(path.join(home, '.gemini')), false)
    assert.equal(fs.existsSync(path.join(home, '.qoder')), false)
    const copilotRule = path.join(home, '.copilot', 'AGENTS.md')
    assert.equal(fs.existsSync(copilotRule), true)
    assert.ok(fs.readFileSync(copilotRule, 'utf8').includes('deliverables-radar:start'))

    const disabled = setChatIntegrationEnabled({ pluginRoot: home, enable: false, homeDir: home })
    assert.equal(disabled.installedAgents?.includes('copilot') || false, false)
    assert.equal(fs.existsSync(copilotRule), false)
    assert.ok(JSON.parse(fs.readFileSync(copilotMcp, 'utf8')).mcpServers)
  } finally {
    fs.rmSync(home, { recursive: true, force: true })
  }
})

test('per-agent integration toggles only affect the selected agent', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-per-agent-'))
  try {
    const write = (rel, obj) => {
      const file = path.join(home, rel)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, JSON.stringify(obj), 'utf8')
      return file
    }
    const claudeJson = write('.claude.json', { mcpServers: {} })
    const codexToml = path.join(home, '.codex', 'config.toml')
    fs.mkdirSync(path.dirname(codexToml), { recursive: true })
    fs.writeFileSync(codexToml, 'model = "auto"\n', 'utf8')

    const claudeOn = setAgentIntegrationEnabled({ pluginRoot: home, agentId: 'claude', enable: true, homeDir: home })
    assert.equal(claudeOn.installedAgents?.includes('claude'), true)
    assert.equal(claudeOn.installedAgents?.includes('codex') || false, false)
    assert.equal(fs.readFileSync(codexToml, 'utf8').includes('mcp_servers.deliverables-radar'), false)
    assert.ok(JSON.parse(fs.readFileSync(claudeJson, 'utf8')).mcpServers['deliverables-radar'])

    const codexOn = setAgentIntegrationEnabled({ pluginRoot: home, agentId: 'codex', enable: true, homeDir: home })
    assert.equal(codexOn.installedAgents?.includes('claude'), true)
    assert.equal(codexOn.installedAgents?.includes('codex'), true)

    const claudeOff = setAgentIntegrationEnabled({ pluginRoot: home, agentId: 'claude', enable: false, homeDir: home })
    assert.equal(claudeOff.installedAgents?.includes('claude') || false, false)
    assert.equal(claudeOff.installedAgents?.includes('codex'), true)
    assert.equal(JSON.parse(fs.readFileSync(claudeJson, 'utf8')).mcpServers['deliverables-radar'], undefined)
    assert.ok(fs.readFileSync(codexToml, 'utf8').includes('mcp_servers.deliverables-radar'))
  } finally {
    fs.rmSync(home, { recursive: true, force: true })
  }
})

test('qoder-cn requires the qoderclicn CLI rather than only ~/.qoder-cn data', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-qoder-cn-'))
  const prevPath = process.env.PATH
  process.env.PATH = ''
  try {
    const settings = path.join(home, '.qoder-cn', 'settings.json')
    fs.mkdirSync(path.dirname(settings), { recursive: true })
    fs.writeFileSync(settings, JSON.stringify({ model: { name: 'auto' } }, null, 2), 'utf8')

    const withoutCli = getIntegrationStatus(home)
    assert.equal(withoutCli.presentAgents?.includes('qoder-cn') || false, false)
    setAgentIntegrationEnabled({ pluginRoot: home, agentId: 'qoder-cn', enable: true, homeDir: home })
    const untouched = JSON.parse(fs.readFileSync(settings, 'utf8'))
    assert.equal(untouched.hooks, undefined)
    assert.equal(untouched.mcpServers, undefined)

    const bin = path.join(home, '.qoder-cn', 'bin', 'qoderclicn')
    fs.mkdirSync(path.dirname(bin), { recursive: true })
    fs.writeFileSync(bin, 'cli', 'utf8')
    const withCli = getIntegrationStatus(home)
    assert.equal(withCli.presentAgents?.includes('qoder-cn'), true)
    const enabled = setAgentIntegrationEnabled({ pluginRoot: home, agentId: 'qoder-cn', enable: true, homeDir: home })
    assert.equal(enabled.installedAgents?.includes('qoder-cn'), true)
    assert.ok(JSON.parse(fs.readFileSync(settings, 'utf8')).mcpServers['deliverables-radar'])

    fs.rmSync(bin, { force: true })
    const stale = getIntegrationStatus(home)
    assert.equal(stale.installedAgents?.includes('qoder-cn') || false, false)
    setAgentIntegrationEnabled({ pluginRoot: home, agentId: 'qoder-cn', enable: false, homeDir: home })
    const cleaned = JSON.parse(fs.readFileSync(settings, 'utf8'))
    assert.equal(cleaned.model.name, 'auto')
    assert.equal(cleaned.hooks?.Stop?.length || 0, 0)
    assert.equal(cleaned.mcpServers?.['deliverables-radar'], undefined)
  } finally {
    process.env.PATH = prevPath
    fs.rmSync(home, { recursive: true, force: true })
  }
})

test('filters integration status to agents available in Orca', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-orca-filter-'))
  try {
    const write = (rel, obj) => {
      const file = path.join(home, rel)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, JSON.stringify(obj), 'utf8')
      return file
    }
    write('.claude.json', { mcpServers: {} })
    write('.claude/settings.json', {})
    write('.qoder/settings.json', { hooks: { Stop: [] } })
    write('.qoder/mcp.json', { mcpServers: {} })

    const all = getIntegrationStatus(home)
    assert.equal(all.presentAgents?.includes('claude'), true)
    assert.equal(all.presentAgents?.includes('qoder'), true)

    const filtered = getIntegrationStatus(home, ['qoder'])
    assert.equal(filtered.presentAgents?.includes('claude') || false, false)
    assert.equal(filtered.installedAgents?.includes('claude') || false, false)
    assert.equal(filtered.presentAgents?.includes('qoder'), true)
    assert.equal(filtered.hookInstalled, false)
  } finally {
    fs.rmSync(home, { recursive: true, force: true })
  }
})

test('integration catalog, panel UI, and Orca 28-agent lists stay aligned', () => {
  assert.equal(AGENT_CATALOG.length, 28)
  assert.deepEqual(CORE_INTEGRATION_IDS, ['antigravity', 'qoder'])
  assert.equal(ADDITIONAL_AGENT_IDS.length, 10)
  assert.deepEqual(KNOWN_INTEGRATION_AGENTS, [...CORE_INTEGRATION_IDS, ...ADDITIONAL_AGENT_IDS])
  assert.equal(KNOWN_INTEGRATION_AGENTS.includes('amp'), false)
  assert.equal(KNOWN_INTEGRATION_AGENTS.includes('gemini'), false)
  assert.equal(KNOWN_INTEGRATION_AGENTS.includes('zcode'), false)
  assert.equal(KNOWN_INTEGRATION_AGENTS.includes('prime-agent'), false)

  const panelPath = path.resolve(process.cwd(), 'src', 'panel', 'panel-ui.ts')
  const panelSource = fs.readFileSync(panelPath, 'utf8')
  for (const id of KNOWN_INTEGRATION_AGENTS) {
    assert.equal(panelSource.includes(`id: '${id}'`), true, `panel-ui.ts missing integration ${id}`)
  }
})

test('Antigravity integration merges mcp_config.json with backup and syncs legacy installs', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-agy-mcp-'))
  try {
    const cfgDir = path.join(home, '.gemini', 'config')
    fs.mkdirSync(cfgDir, { recursive: true })
    const mcpPath = path.join(cfgDir, 'mcp_config.json')
    fs.writeFileSync(
      mcpPath,
      JSON.stringify({ mcpServers: { 'context-mode': { command: 'node', args: ['ctx.js'], disabled: false } } }, null, 2),
      'utf8'
    )

    const on = setAgentIntegrationEnabled({ pluginRoot: home, agentId: 'antigravity', enable: true, homeDir: home })
    assert.equal(on.installedAgents?.includes('antigravity'), true)
    assert.equal(on.agyMcpInstalled, true)
    assert.equal(fs.existsSync(`${mcpPath}.bak-deliverables`), true)
    const enabledCfg = JSON.parse(fs.readFileSync(mcpPath, 'utf8'))
    assert.ok(enabledCfg.mcpServers['context-mode'])
    assert.equal(enabledCfg.mcpServers['deliverables-radar'].disabled, false)
    assert.equal(enabledCfg.mcpServers['deliverables-radar'].args[0].endsWith('mcp-server.mjs'), true)

    const off = setAgentIntegrationEnabled({ pluginRoot: home, agentId: 'antigravity', enable: false, homeDir: home })
    assert.equal(off.installedAgents?.includes('antigravity') || false, false)
    assert.equal(off.agyMcpInstalled, false)
    const disabledCfg = JSON.parse(fs.readFileSync(mcpPath, 'utf8'))
    assert.ok(disabledCfg.mcpServers['context-mode'])
    assert.equal(disabledCfg.mcpServers['deliverables-radar'], undefined)

    // Legacy install (hooks + rules without mcp_config entry) is incomplete until synced
    fs.writeFileSync(
      path.join(cfgDir, 'hooks.json'),
      JSON.stringify({ 'deliverables-radar': { PreInvocation: [], PostInvocation: [] } }),
      'utf8'
    )
    fs.mkdirSync(path.join(cfgDir, 'rules'), { recursive: true })
    fs.writeFileSync(path.join(cfgDir, 'rules', 'deliverables-radar.md'), '# rule', 'utf8')
    const legacy = getIntegrationStatus(home)
    assert.equal(legacy.agyHookInstalled, true)
    assert.equal(legacy.ruleInstalled, true)
    assert.equal(legacy.agyMcpInstalled, false)
    assert.equal(legacy.installedAgents?.includes('antigravity') || false, false)

    const synced = ensureAntigravityMcpSynced(home, home)
    assert.equal(synced.synced, true)
    assert.equal(ensureAntigravityMcpSynced(home, home).synced, false)
    assert.equal(getIntegrationStatus(home).installedAgents?.includes('antigravity'), true)
  } finally {
    fs.rmSync(home, { recursive: true, force: true })
  }
})

test('FileTransaction remove after staged write on non-existent file does not throw ENOENT and writeGlobalPrefs recovers from corrupt JSON', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-tx-prefs-'))
  try {
    const tx = new FileTransaction()
    const tempFile = path.join(home, 'never-existed.txt')
    tx.write(tempFile, 'temp')
    tx.remove(tempFile)
    tx.commit()
    assert.equal(fs.existsSync(tempFile), false)

    const prefsDir = path.join(home, '.orca', 'deliverables-radar')
    fs.mkdirSync(prefsDir, { recursive: true })
    fs.writeFileSync(path.join(prefsDir, 'prefs.json'), '{broken-json', 'utf8')
    const written = writeGlobalPrefs({ language: 'en', chatCardMaxItems: 8, extraExcludedGlobs: ['file:C:/a.md'] }, home)
    assert.equal(written.language, 'en')
    assert.equal(written.chatCardMaxItems, 8)
    assert.deepEqual(written.extraExcludedGlobs, ['file:C:/a.md'])
  } finally {
    fs.rmSync(home, { recursive: true, force: true })
  }
})

test('qoder-cn respects QODERCN_CONFIG_DIR and disable skips untouched configs without creating backups', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-qodercn-env-'))
  const prevEnv = process.env.QODERCN_CONFIG_DIR
  try {
    const customDir = path.join(home, 'custom-qoder-cn')
    const binDir = path.join(customDir, 'bin')
    fs.mkdirSync(binDir, { recursive: true })
    fs.writeFileSync(path.join(binDir, process.platform === 'win32' ? 'qoderclicn.exe' : 'qoderclicn'), 'bin', 'utf8')
    const untouchedSettings = path.join(customDir, 'settings.json')
    fs.writeFileSync(untouchedSettings, '{"keep":true}\n', 'utf8')
    process.env.QODERCN_CONFIG_DIR = customDir

    // Disabling when plugin key is absent must not rewrite or create backup
    setAgentIntegrationEnabled({ pluginRoot: home, agentId: 'qoder-cn', enable: false, homeDir: home })
    assert.equal(fs.existsSync(`${untouchedSettings}.bak-deliverables`), false)
    assert.equal(fs.readFileSync(untouchedSettings, 'utf8'), '{"keep":true}\n')

    // Enabling writes into QODERCN_CONFIG_DIR instead of ~/.qoder-cn
    const enabled = setAgentIntegrationEnabled({ pluginRoot: home, agentId: 'qoder-cn', enable: true, homeDir: home })
    assert.equal(enabled.installedAgents?.includes('qoder-cn'), true)
    assert.equal(fs.existsSync(path.join(home, '.qoder-cn')), false)
    assert.ok(JSON.parse(fs.readFileSync(untouchedSettings, 'utf8')).mcpServers['deliverables-radar'])
  } finally {
    if (prevEnv === undefined) delete process.env.QODERCN_CONFIG_DIR
    else process.env.QODERCN_CONFIG_DIR = prevEnv
    fs.rmSync(home, { recursive: true, force: true })
  }
})
