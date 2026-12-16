export function getOrcaPluginsDir(homeDir?: string): string

export class OrcaIconThemeResolver {
  constructor(options?: { pluginsDir?: string })
  findIconThemePlugin(): {
    rootDir: string
    iconThemes: Array<{ id: string; title?: string; path: string }>
  } | null
  loadTheme(themeMode?: 'light' | 'dark'): { rootDir: string; data: unknown } | null
  resolveFileIcon(
    fileName: string,
    ext: string,
    themeMode?: 'light' | 'dark'
  ): { key: string; svg: string }
}
