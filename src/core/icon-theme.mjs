import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/**
 * Resolve Orca's user plugins directory across platforms.
 * @param {string} [homeDir]
 * @returns {string}
 */
export function getOrcaPluginsDir(homeDir = os.homedir()) {
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(homeDir, 'AppData', 'Roaming')
    return path.join(appData, 'orca', 'plugins')
  }
  if (process.platform === 'darwin') {
    return path.join(homeDir, 'Library', 'Application Support', 'orca', 'plugins')
  }
  const xdg = process.env.XDG_CONFIG_HOME || path.join(homeDir, '.config')
  return path.join(xdg, 'orca', 'plugins')
}

function sanitizeSvg(svgText) {
  if (!svgText || typeof svgText !== 'string') return ''
  const trimmed = svgText
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:href|xlink:href)\s*=\s*(["'])\s*javascript:[\s\S]*?\1/gi, '')
    .trim()
  const idx = trimmed.indexOf('<svg')
  return idx >= 0 ? trimmed.slice(idx) : ''
}

function getFallbackSvg(ext) {
  const e = (ext || '').toLowerCase()
  let color = '#64748b'
  if (e === '.docx' || e === '.doc') color = '#2B579A'
  else if (e === '.pdf') color = '#DC2626'
  else if (e === '.xlsx' || e === '.xlsm' || e === '.xls' || e === '.csv') color = '#16A34A'
  else if (e === '.pptx' || e === '.ppt') color = '#D97706'
  else if (e === '.html' || e === '.htm') color = '#E34F26'
  else if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'].includes(e)) color = '#10B981'
  else if (e === '.md') color = '#0284C7'
  else if (e === '.ts' || e === '.tsx') color = '#3178C6'
  else if (e === '.py') color = '#3776AB'
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" fill="${color}" fill-opacity="0.16" stroke="${color}" stroke-width="1.8"/><path d="M14 2v6h6" stroke="${color}" stroke-width="1.8"/><path d="M8 13h8M8 17h5" stroke="${color}" stroke-width="1.8" stroke-linecap="round"/></svg>`
}

/**
 * Load the active or installed Orca icon theme definition from Orca's plugins directory.
 * Prefers `stablyai.orca-material-icons` or any installed icon-theme plugin.
 */
export class OrcaIconThemeResolver {
  /** @param {{ pluginsDir?: string }} [options] */
  constructor(options = {}) {
    this.pluginsDir = options.pluginsDir || getOrcaPluginsDir()
    /** @type {Map<string, any>} */
    this.themeCache = new Map()
    /** @type {Map<string, string>} */
    this.svgCache = new Map()
  }

  /**
   * Find installed icon-theme root folder and manifest.
   * @returns {{ rootDir: string, iconThemes: Array<{ id: string, title?: string, path: string }> } | null}
   */
  findIconThemePlugin() {
    if (!fs.existsSync(this.pluginsDir)) return null
    let dirs = []
    try {
      dirs = fs.readdirSync(this.pluginsDir, { withFileTypes: true }).filter((d) => d.isDirectory())
    } catch {
      return null
    }

    // Prefer stablyai.orca-material-icons if installed, otherwise any plugin with contributes.iconThemes
    dirs.sort((a, b) => {
      if (a.name === 'stablyai.orca-material-icons') return -1
      if (b.name === 'stablyai.orca-material-icons') return 1
      return a.name.localeCompare(b.name)
    })

    for (const d of dirs) {
      const pluginBase = path.join(this.pluginsDir, d.name)
      const currentFile = path.join(pluginBase, 'current')
      let activeRoot = pluginBase
      if (fs.existsSync(currentFile)) {
        try {
          const hash = fs.readFileSync(currentFile, 'utf8').trim()
          if (hash && fs.existsSync(path.join(pluginBase, hash))) {
            activeRoot = path.join(pluginBase, hash)
          }
        } catch {
          // ignore
        }
      }
      const manifestPath = path.join(activeRoot, 'orca-plugin.json')
      if (!fs.existsSync(manifestPath)) continue
      try {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
        const iconThemes = manifest?.contributes?.iconThemes
        if (Array.isArray(iconThemes) && iconThemes.length > 0) {
          return { rootDir: activeRoot, iconThemes }
        }
      } catch {
        // ignore invalid manifests
      }
    }
    return null
  }

  /**
   * Load parsed theme JSON for 'light' or 'dark'.
   * @param {'light' | 'dark'} themeMode
   */
  loadTheme(themeMode = 'dark') {
    if (this.themeCache.has(themeMode)) {
      return this.themeCache.get(themeMode)
    }
    const plugin = this.findIconThemePlugin()
    if (!plugin) {
      this.themeCache.set(themeMode, null)
      return null
    }
    const picked =
      themeMode === 'light'
        ? plugin.iconThemes.find((t) => /light/i.test(t.id) || /light/i.test(t.path)) || plugin.iconThemes[0]
        : plugin.iconThemes.find((t) => !/light/i.test(t.id) && !/light/i.test(t.path)) || plugin.iconThemes[0]

    const themeJsonPath = path.join(plugin.rootDir, picked.path)
    try {
      const data = JSON.parse(fs.readFileSync(themeJsonPath, 'utf8'))
      const entry = { rootDir: plugin.rootDir, data }
      this.themeCache.set(themeMode, entry)
      return entry
    } catch {
      this.themeCache.set(themeMode, null)
      return null
    }
  }

  /**
   * Resolve inline SVG string for a file name & extension using Orca's installed icon theme.
   * @param {string} fileName
   * @param {string} ext
   * @param {'light' | 'dark'} [themeMode]
   * @returns {{ key: string, svg: string }}
   */
  resolveFileIcon(fileName, ext, themeMode = 'dark') {
    const cleanName = (fileName || '').toLowerCase()
    const cleanExt = (ext || path.extname(cleanName)).toLowerCase()
    const loaded = this.loadTheme(themeMode)

    if (loaded && loaded.data) {
      const theme = loaded.data
      let iconRel = null
      if (theme.fileNames && theme.fileNames[cleanName]) {
        iconRel = theme.fileNames[cleanName]
      }
      if (!iconRel && theme.fileExtensions) {
        // Check compound extensions like d.ts or tpl.html
        const parts = cleanName.split('.')
        for (let i = 1; i < parts.length; i += 1) {
          const compound = parts.slice(i).join('.')
          if (theme.fileExtensions[compound]) {
            iconRel = theme.fileExtensions[compound]
            break
          }
        }
        if (!iconRel && cleanExt.startsWith('.')) {
          iconRel = theme.fileExtensions[cleanExt.slice(1)] || null
        }
      }
      if (!iconRel && theme.icons?.file) {
        iconRel = theme.icons.file
      }

      if (iconRel) {
        const cacheKey = `${themeMode}:${iconRel}`
        if (this.svgCache.has(cacheKey)) {
          return { key: cacheKey, svg: this.svgCache.get(cacheKey) || getFallbackSvg(cleanExt) }
        }
        const svgPath = path.join(loaded.rootDir, iconRel)
        try {
          if (fs.existsSync(svgPath)) {
            const svg = sanitizeSvg(fs.readFileSync(svgPath, 'utf8'))
            if (svg) {
              this.svgCache.set(cacheKey, svg)
              return { key: cacheKey, svg }
            }
          }
        } catch {
          // fall back
        }
      }
    }

    const fbKey = `fallback:${cleanExt || 'file'}`
    const fbSvg = getFallbackSvg(cleanExt)
    return { key: fbKey, svg: fbSvg }
  }
}
