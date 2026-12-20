import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const issues = []

function fail(msg) {
  issues.push(msg)
}

const manifestPath = path.join(root, 'orca-plugin.json')
let manifest
try {
  manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
} catch (err) {
  fail(`orca-plugin.json is not valid JSON: ${err.message}`)
}

if (manifest) {
  const requiredFiles = [
    manifest.main,
    ...(manifest.contributes?.panels || []).map((p) => p.entry),
    ...(manifest.contributes?.mcpServers || []).flatMap((s) => s.args || [])
  ].filter(Boolean)
  for (const rel of requiredFiles) {
    if (!rel.endsWith('.js') && !rel.endsWith('.mjs') && !rel.endsWith('.ts') && !rel.endsWith('.html')) continue
    if (!fs.existsSync(path.join(root, rel))) fail(`manifest references missing file: ${rel}`)
  }
  if (!manifest.version) fail('manifest is missing version')
}

// Check version consistency across manifest, worker panel, MCP server, READMEs, and changelog
if (manifest?.version) {
  const expected = String(manifest.version).trim()
  const versionChecks = [
    {
      file: 'src/panel/panel-ui.ts',
      re: /const\s+PLUGIN_VERSION\s*=\s*['"]([^'"]+)['"]/,
      label: 'PLUGIN_VERSION'
    },
    {
      file: 'src/entries/mcp-server.mjs',
      re: /version:\s*['"]([^'"]+)['"]/,
      label: 'MCP SERVER_INFO.version'
    },
    {
      file: 'README.md',
      re: /badge\/version-([0-9]+\.[0-9]+\.[0-9]+)-/,
      label: 'README.md version badge'
    },
    {
      file: 'README.en.md',
      re: /badge\/version-([0-9]+\.[0-9]+\.[0-9]+)-/,
      label: 'README.en.md version badge'
    },
    {
      file: 'docs/更新记录.md',
      re: /^##\s+v([0-9]+\.[0-9]+\.[0-9]+)\b/m,
      label: 'changelog latest heading'
    }
  ]
  for (const check of versionChecks) {
    const full = path.join(root, check.file)
    if (!fs.existsSync(full)) {
      fail(`version check missing file: ${check.file}`)
      continue
    }
    const content = fs.readFileSync(full, 'utf8')
    const match = content.match(check.re)
    if (!match) {
      fail(`version check could not find ${check.label} in ${check.file}`)
    } else if (match[1] !== expected) {
      fail(`version mismatch in ${check.file} (${check.label}): found ${match[1]}, expected ${expected}`)
    }
  }
}

const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8')
const refs = new Set()
for (const m of readme.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) refs.add(m[1])
for (const m of readme.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/g)) refs.add(m[1])
for (const m of readme.matchAll(/\[[^\]]+\]\((\.?\/?[^)#:]+)\)/g)) {
  if (!m[1].startsWith('http')) refs.add(m[1])
}
for (const ref of refs) {
  if (!ref || /^https?:/i.test(ref) || ref.startsWith('#')) continue
  const target = path.join(root, ref.split('#')[0])
  if (!fs.existsSync(target)) fail(`README references missing local file: ${ref}`)
}

const forbidden = []
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['.git', '.orca', 'node_modules'].includes(entry.name)) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      walk(full)
      continue
    }
    if (/\.tmp(\.|$)/i.test(entry.name) || /-(check|preview)\.png$/i.test(entry.name)) {
      forbidden.push(path.relative(root, full))
    }
  }
}
walk(root)
if (forbidden.length > 0) fail(`temporary files tracked in repo: ${forbidden.join(', ')}`)

if (issues.length > 0) {
  console.error('Repo checks failed:')
  for (const issue of issues) console.error(`- ${issue}`)
  process.exit(1)
}
console.log('Repo checks passed')
