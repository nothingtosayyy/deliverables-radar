import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import { getIntegrationStatus, setAgentIntegrationEnabled, setChatIntegrationEnabled } from '../src/core/hook-installer.mjs'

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
    const geminiSettings = write('.gemini/settings.json', JSON.stringify({ theme: 'dark', mcpServers: {} }, null, 2))
    const kiroMcp = write('.kiro/settings/mcp.json', JSON.stringify({ mcpServers: { pencil: { command: 'p' } } }, null, 2))
    const cursorMcp = write('.cursor/mcp.json', JSON.stringify({ mcpServers: { c: {} } }, null, 2))
    const copilotMcp = write('.copilot/mcp-config.json', JSON.stringify({ mcpServers: { cp: {} } }, null, 2))
    const opencodeJson = write('.config/opencode/opencode.json', JSON.stringify({ mcp: { old: { type: 'local' } } }, null, 2))
    const qoderCnSettings = write('.qoder-cn/settings.json', JSON.stringify({ model: { name: 'auto' } }, null, 2))
    write('.qoder-cn/bin/qoderclicn', 'cli')
    const qwenSettings = write('.qwen/settings.json', JSON.stringify({ mcpServers: {} }, null, 2))
    const codebuddySettings = write('.codebuddy/settings.json', JSON.stringify({ mcpServers: {} }, null, 2))
    const piMcp = write('.pi/agent/mcp.json', JSON.stringify({ mcpServers: {} }, null, 2))
    const ompMcp = write('.omp/agent/mcp.json', JSON.stringify({ mcpServers: {} }, null, 2))
    const primeMcp = write('.prime/agent/mcp.json', JSON.stringify({ mcpServers: {} }, null, 2))
    const zcodeConfig = write('.zcode/cli/config.json', JSON.stringify({ mcp: { servers: {} } }, null, 2))
    const droidMcp = write('.factory/mcp.json', JSON.stringify({ mcpServers: {} }, null, 2))
    const grokToml = write('.grok/config.toml', 'model = "grok"\n')
    const ampSettings = write('.config/amp/settings.json', JSON.stringify({ 'amp.mode': 'smart' }, null, 2))

    const enabled = setChatIntegrationEnabled({ pluginRoot: home, enable: true, homeDir: home })
    assert.equal(enabled.hookInstalled, true)
    for (const id of [
      'claude', 'codex', 'gemini', 'qwen-code', 'codebuddy', 'kiro', 'cursor', 'copilot', 'opencode',
      'opencode2', 'pi', 'omp', 'prime-agent', 'zcode', 'droid', 'grok', 'amp', 'qoder-cn'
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

    const kiroObj = JSON.parse(fs.readFileSync(kiroMcp, 'utf8'))
    assert.ok(kiroObj.mcpServers.pencil)
    assert.ok(kiroObj.mcpServers['deliverables-radar'])
    const geminiObj = JSON.parse(fs.readFileSync(geminiSettings, 'utf8'))
    assert.equal(geminiObj.theme, 'dark')
    assert.ok(geminiObj.mcpServers['deliverables-radar'])
    assert.ok(JSON.parse(fs.readFileSync(cursorMcp, 'utf8')).mcpServers.c)
    assert.ok(JSON.parse(fs.readFileSync(cursorMcp, 'utf8')).mcpServers['deliverables-radar'])
    assert.ok(JSON.parse(fs.readFileSync(copilotMcp, 'utf8')).mcpServers.cp)

    const opencodeObj = JSON.parse(fs.readFileSync(opencodeJson, 'utf8'))
    assert.ok(opencodeObj.mcp.old)
    assert.equal(opencodeObj.mcp['deliverables-radar'].type, 'local')
    assert.ok(opencodeObj.mcp['deliverables-radar'].command.some((c) => c.includes('mcp-server.mjs')))

    const qoderCnObj = JSON.parse(fs.readFileSync(qoderCnSettings, 'utf8'))
    assert.equal(qoderCnObj.model.name, 'auto')
    assert.ok(qoderCnObj.hooks.Stop.length === 1)
    assert.ok(qoderCnObj.mcpServers['deliverables-radar'])
    assert.ok(JSON.parse(fs.readFileSync(qwenSettings, 'utf8')).mcpServers['deliverables-radar'])
    assert.ok(JSON.parse(fs.readFileSync(codebuddySettings, 'utf8')).mcpServers['deliverables-radar'])
    assert.ok(JSON.parse(fs.readFileSync(piMcp, 'utf8')).mcpServers['deliverables-radar'])
    assert.ok(JSON.parse(fs.readFileSync(ompMcp, 'utf8')).mcpServers['deliverables-radar'])
    assert.ok(JSON.parse(fs.readFileSync(primeMcp, 'utf8')).mcpServers['deliverables-radar'])
    const zcodeObj = JSON.parse(fs.readFileSync(zcodeConfig, 'utf8'))
    assert.equal(zcodeObj.mcp.servers['deliverables-radar'].type, 'local')
    assert.ok(zcodeObj.mcp.servers['deliverables-radar'].command.some((c) => c.includes('mcp-server.mjs')))
    assert.ok(JSON.parse(fs.readFileSync(droidMcp, 'utf8')).mcpServers['deliverables-radar'])
    assert.ok(fs.readFileSync(grokToml, 'utf8').includes('[mcp_servers.deliverables-radar]'))
    const ampObj = JSON.parse(fs.readFileSync(ampSettings, 'utf8'))
    assert.equal(ampObj['amp.mode'], 'smart')
    assert.ok(ampObj['amp.mcpServers']['deliverables-radar'])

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
    assert.equal(JSON.parse(fs.readFileSync(kiroMcp, 'utf8')).mcpServers['deliverables-radar'], undefined)
    assert.ok(JSON.parse(fs.readFileSync(kiroMcp, 'utf8')).mcpServers.pencil)
    const opencodeAfter = JSON.parse(fs.readFileSync(opencodeJson, 'utf8'))
    assert.ok(opencodeAfter.mcp.old)
    assert.equal(opencodeAfter.mcp['deliverables-radar'], undefined)
    assert.equal(JSON.parse(fs.readFileSync(qoderCnSettings, 'utf8')).hooks.Stop, undefined)
    assert.equal(JSON.parse(fs.readFileSync(piMcp, 'utf8')).mcpServers['deliverables-radar'], undefined)
    assert.equal(JSON.parse(fs.readFileSync(zcodeConfig, 'utf8')).mcp.servers['deliverables-radar'], undefined)
    assert.equal(JSON.parse(fs.readFileSync(droidMcp, 'utf8')).mcpServers['deliverables-radar'], undefined)
    assert.equal(fs.readFileSync(grokToml, 'utf8').includes('mcp_servers.deliverables-radar'), false)
    assert.equal(JSON.parse(fs.readFileSync(ampSettings, 'utf8'))['amp.mcpServers']['deliverables-radar'], undefined)
    assert.equal(getIntegrationStatus(home).hookInstalled, false)
  } finally {
    fs.rmSync(home, { recursive: true, force: true })
  }
})

test('gates absent Antigravity/Qoder configs and removes empty plugin-created rule files on disable', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-gated-home-'))
  try {
    const cursorMcp = path.join(home, '.cursor', 'mcp.json')
    fs.mkdirSync(path.dirname(cursorMcp), { recursive: true })
    fs.writeFileSync(cursorMcp, JSON.stringify({ mcpServers: {} }), 'utf8')

    const enabled = setChatIntegrationEnabled({ pluginRoot: home, enable: true, homeDir: home })
    assert.equal(enabled.installedAgents?.includes('cursor'), true)
    assert.equal(fs.existsSync(path.join(home, '.gemini')), false)
    assert.equal(fs.existsSync(path.join(home, '.qoder')), false)
    const cursorRule = path.join(home, '.cursor', 'rules', 'deliverables-radar.mdc')
    assert.equal(fs.existsSync(cursorRule), true)
    assert.ok(fs.readFileSync(cursorRule, 'utf8').includes('deliverables-radar:start'))

    const disabled = setChatIntegrationEnabled({ pluginRoot: home, enable: false, homeDir: home })
    assert.equal(disabled.installedAgents?.includes('cursor') || false, false)
    assert.equal(fs.existsSync(cursorRule), false)
    assert.ok(JSON.parse(fs.readFileSync(cursorMcp, 'utf8')).mcpServers)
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
