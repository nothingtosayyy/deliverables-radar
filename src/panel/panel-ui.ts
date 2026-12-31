import {
  Badge,
  Banner,
  Button,
  Card,
  createElement as h,
  createRoot,
  Divider,
  EmptyState,
  HStack,
  neutralTheme,
  Selector,
  Switch,
  Tab,
  TabList,
  Text,
  TextInput,
  Theme,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  VStack
} from '../vendor/astryx.mjs'
import { Citation } from '../vendor/citation.mjs'
import type { ReactNode } from 'react'
import type {
  CardSize,
  DeliverablesSnapshot,
  DeliverableViewItem,
  FilenameClickMode,
  HistoryTurnGroup,
  OpenErrorCode,
  OpenMode,
  PluginLanguage,
  PluginThemeMode
} from '../shared/protocol'
import {
  I18N,
  buildCardSizeOptions,
  buildLanguageOptions,
  buildThemeOptions,
  resolveLang,
  type LangStrings
} from './i18n'

const GUIDE_STORAGE_KEY = 'firstUseGuideDismissed'
const NARROW_BREAKPOINT_PX = 330
const PLUGIN_VERSION = '0.1.56'
const PLUGIN_AUTHOR = 'Mulberry'
const GITHUB_REPO_URL = 'https://github.com/nothingtosayyy/deliverables-radar'
type IntegrationTier = 'core' | 'ready' | 'partial'
const AGENT_INTEGRATIONS: Array<{
  id: string
  label: string
  vendor: string
  tier: IntegrationTier
  chatSurface: boolean
}> = [
  { id: 'antigravity', label: 'Antigravity', vendor: 'Google', tier: 'core', chatSurface: true },
  { id: 'qoder', label: 'Qoder CLI', vendor: 'Alibaba', tier: 'core', chatSurface: false },
  { id: 'claude', label: 'Claude Code', vendor: 'Anthropic', tier: 'ready', chatSurface: true },
  { id: 'codex', label: 'Codex', vendor: 'OpenAI', tier: 'ready', chatSurface: true },
  { id: 'qoder-cn', label: 'Qoder CN', vendor: 'Alibaba', tier: 'ready', chatSurface: true },
  { id: 'codebuddy', label: 'CodeBuddy', vendor: 'Tencent', tier: 'ready', chatSurface: true },
  { id: 'opencode', label: 'OpenCode', vendor: 'OpenCode', tier: 'ready', chatSurface: true },
  { id: 'opencode2', label: 'OpenCode 2', vendor: 'OpenCode', tier: 'ready', chatSurface: true },
  { id: 'pi', label: 'Pi', vendor: 'Pi', tier: 'ready', chatSurface: true },
  { id: 'omp', label: 'OMP', vendor: 'Pi', tier: 'ready', chatSurface: true },
  { id: 'copilot', label: 'Copilot', vendor: 'GitHub', tier: 'ready', chatSurface: true },
  { id: 'grok', label: 'Grok', vendor: 'xAI', tier: 'partial', chatSurface: true }
]
const CORE_INTEGRATIONS = AGENT_INTEGRATIONS.filter((agent) => agent.tier === 'core')
const EXPERIMENTAL_INTEGRATIONS = AGENT_INTEGRATIONS.filter((agent) => agent.tier !== 'core')

function makeIcon(paths: Array<{ tag: string; attrs: Record<string, string> }>) {
  return h(
    'svg',
    {
      width: 14,
      height: 14,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true'
    },
    ...paths.map((p, idx) => h(p.tag, { key: idx, ...p.attrs }))
  )
}

const ICON_OPEN_EXTERNAL = makeIcon([
  { tag: 'path', attrs: { d: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' } },
  { tag: 'polyline', attrs: { points: '15 3 21 3 21 9' } },
  { tag: 'line', attrs: { x1: '10', y1: '14', x2: '21', y2: '3' } }
])

const ICON_OPEN_ORCA = makeIcon([
  { tag: 'rect', attrs: { x: '2', y: '4', width: '20', height: '16', rx: '2' } },
  { tag: 'line', attrs: { x1: '2', y1: '9', x2: '22', y2: '9' } },
  { tag: 'line', attrs: { x1: '6', y1: '6.5', x2: '6.01', y2: '6.5' } },
  { tag: 'line', attrs: { x1: '10', y1: '6.5', x2: '10.01', y2: '6.5' } }
])

const ICON_FOLDER = makeIcon([
  { tag: 'path', attrs: { d: 'M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z' } }
])

const ICON_COPY = makeIcon([
  { tag: 'rect', attrs: { x: '9', y: '9', width: '13', height: '13', rx: '2' } },
  { tag: 'path', attrs: { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' } }
])

const ICON_REFRESH = makeIcon([
  { tag: 'polyline', attrs: { points: '23 4 23 10 17 10' } },
  { tag: 'path', attrs: { d: 'M20.49 15a9 9 0 1 1-2.12-9.36L23 10' } }
])

const ICON_LOCATE = makeIcon([
  { tag: 'circle', attrs: { cx: '12', cy: '12', r: '3' } },
  { tag: 'path', attrs: { d: 'M12 2v3M12 19v3M2 12h3M19 12h3' } }
])

const ICON_CHEVRON_DOWN = makeIcon([
  { tag: 'polyline', attrs: { points: '6 9 12 15 18 9' } }
])

const ICON_CHEVRON_RIGHT = makeIcon([
  { tag: 'polyline', attrs: { points: '9 18 15 12 9 6' } }
])

const ICON_INFO = makeIcon([
  { tag: 'circle', attrs: { cx: '12', cy: '12', r: '10' } },
  { tag: 'line', attrs: { x1: '12', y1: '16', x2: '12', y2: '12' } },
  { tag: 'line', attrs: { x1: '12', y1: '8', x2: '12.01', y2: '8' } }
])

const ICON_CLOSE = makeIcon([
  { tag: 'line', attrs: { x1: '18', y1: '6', x2: '6', y2: '18' } },
  { tag: 'line', attrs: { x1: '6', y1: '6', x2: '18', y2: '18' } }
])

const ICON_EYE_OFF = makeIcon([
  { tag: 'path', attrs: { d: 'M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94' } },
  { tag: 'path', attrs: { d: 'M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19' } },
  { tag: 'line', attrs: { x1: '1', y1: '1', x2: '23', y2: '23' } }
])

const ICON_CHEVRONS_DOWN = makeIcon([
  { tag: 'polyline', attrs: { points: '7 6 12 11 17 6' } },
  { tag: 'polyline', attrs: { points: '7 13 12 18 17 13' } }
])

const ICON_CHEVRONS_UP = makeIcon([
  { tag: 'polyline', attrs: { points: '17 11 12 6 7 11' } },
  { tag: 'polyline', attrs: { points: '17 18 12 13 7 18' } }
])

const ICON_ARROW_LEFT = makeIcon([
  { tag: 'line', attrs: { x1: '19', y1: '12', x2: '5', y2: '12' } },
  { tag: 'polyline', attrs: { points: '12 19 5 12 12 5' } }
])

const ICON_APPEARANCE = makeIcon([
  { tag: 'circle', attrs: { cx: '12', cy: '12', r: '4' } },
  { tag: 'line', attrs: { x1: '12', y1: '2', x2: '12', y2: '4' } },
  { tag: 'line', attrs: { x1: '12', y1: '20', x2: '12', y2: '22' } },
  { tag: 'line', attrs: { x1: '4.93', y1: '4.93', x2: '6.34', y2: '6.34' } },
  { tag: 'line', attrs: { x1: '17.66', y1: '17.66', x2: '19.07', y2: '19.07' } },
  { tag: 'line', attrs: { x1: '2', y1: '12', x2: '4', y2: '12' } },
  { tag: 'line', attrs: { x1: '20', y1: '12', x2: '22', y2: '12' } }
])

const ICON_INTERACTION = makeIcon([
  { tag: 'path', attrs: { d: 'M4 4l7 17 2.5-7.5L21 11z' } },
  { tag: 'line', attrs: { x1: '13.5', y1: '13.5', x2: '19', y2: '19' } }
])

const ICON_CONTENT = makeIcon([
  { tag: 'line', attrs: { x1: '8', y1: '6', x2: '21', y2: '6' } },
  { tag: 'line', attrs: { x1: '8', y1: '12', x2: '21', y2: '12' } },
  { tag: 'line', attrs: { x1: '8', y1: '18', x2: '21', y2: '18' } },
  { tag: 'line', attrs: { x1: '3', y1: '6', x2: '3.01', y2: '6' } },
  { tag: 'line', attrs: { x1: '3', y1: '12', x2: '3.01', y2: '12' } },
  { tag: 'line', attrs: { x1: '3', y1: '18', x2: '3.01', y2: '18' } }
])

const ICON_AGENTS = makeIcon([
  { tag: 'rect', attrs: { x: '4', y: '6', width: '16', height: '12', rx: '2' } },
  { tag: 'line', attrs: { x1: '9', y1: '11', x2: '9.01', y2: '11' } },
  { tag: 'line', attrs: { x1: '15', y1: '11', x2: '15.01', y2: '11' } },
  { tag: 'line', attrs: { x1: '9', y1: '15', x2: '15', y2: '15' } },
  { tag: 'line', attrs: { x1: '12', y1: '3', x2: '12', y2: '6' } }
])

const ICON_OTHER = makeIcon([
  { tag: 'circle', attrs: { cx: '12', cy: '12', r: '10' } },
  { tag: 'line', attrs: { x1: '12', y1: '8', x2: '12.01', y2: '8' } },
  { tag: 'line', attrs: { x1: '12', y1: '12', x2: '12', y2: '16' } }
])

type SettingsPage = 'appearance' | 'interaction' | 'content' | 'agents' | 'other'

const ICON_GITHUB = h(
  'svg',
  {
    width: 14,
    height: 14,
    viewBox: '0 0 24 24',
    fill: 'currentColor',
    'aria-hidden': 'true'
  },
  h('path', {
    d: 'M12 .5C5.73.5.5 5.73.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.71.08-.71 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.56-.29-5.25-1.28-5.25-5.7 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.8 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.43-2.69 5.41-5.26 5.69.41.35.78 1.05.78 2.12 0 1.53-.01 2.76-.01 3.14 0 .31.21.67.8.56A10.52 10.52 0 0 0 23.5 12C23.5 5.73 18.27.5 12 .5z'
  })
)

function getOrcaThemeMode(): 'light' | 'dark' {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light'
}

function formatRelative(ms: number, t: LangStrings): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000))
  if (diffSec < 60) return t.justNow
  const mins = Math.floor(diffSec / 60)
  if (mins < 60) return t.minsAgo(mins)
  const hours = Math.floor(mins / 60)
  if (hours < 24) return t.hoursAgo(hours)
  return t.daysAgo(Math.floor(hours / 24))
}

function filterItems(items: DeliverableViewItem[], query: string): DeliverableViewItem[] {
  const q = query.trim().toLowerCase()
  if (!q) return items
  return items.filter(
    (item) =>
      item.name.toLowerCase().includes(q) ||
      item.relPath.toLowerCase().includes(q) ||
      item.summary.toLowerCase().includes(q)
  )
}

function matchClipboardItem(items: DeliverableViewItem[], clip: string): DeliverableViewItem | undefined {  const normClip = clip.replace(/\\/g, '/').toLowerCase()
  return items.find((item) => {
    const abs = item.absPath.replace(/\\/g, '/').toLowerCase()
    const rel = item.relPath.replace(/\\/g, '/').toLowerCase()
    const name = item.name.toLowerCase()
    return abs === normClip || rel === normClip || name === normClip || normClip.endsWith(`/${name}`)
  })
}

async function readClipboardText(): Promise<string> {
  try {
    if (navigator.clipboard?.readText) return (await navigator.clipboard.readText()).trim()
  } catch {
    // clipboard permission may require focus or a user gesture
  }
  return ''
}

function sigOf(snap: DeliverablesSnapshot | null): string {
  if (!snap) return ''
  const c = (snap.deliverables || []).map((d) => `${d.absPath}:${d.mtimeMs}`).join('|')
  const hStr = (snap.historyDeliverables || []).map((d) => `${d.absPath}:${d.mtimeMs}`).join('|')
  return `${snap.workspaceId || ''}::${c}||${hStr}`
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function App() {
  const [snapshot, setSnapshot] = useState<DeliverablesSnapshot | null>(null)
  const [orcaThemeMode, setOrcaThemeMode] = useState<'light' | 'dark'>(getOrcaThemeMode)
  const [activeTab, setActiveTab] = useState<string>('files')
  const [settingsPage, setSettingsPage] = useState<SettingsPage | null>(null)
  const [query, setQuery] = useState<string>('')
  const [guideDismissed, setGuideDismissed] = useState<boolean>(true)
  const [toast, setToast] = useState<{ text: string; status: 'success' | 'info' | 'error' } | null>(null)
  const [isNarrow, setIsNarrow] = useState<boolean>(() => window.innerWidth <= NARROW_BREAKPOINT_PX)
  const [busyAction, setBusyAction] = useState<{ absPath: string; mode: OpenMode } | null>(null)
  const [locatedPaths, setLocatedPaths] = useState<string[]>([])
  const [currentCollapsed, setCurrentCollapsed] = useState<boolean>(false)
  const [historyCollapsed, setHistoryCollapsed] = useState<boolean>(true)
  const [expandedHistoryTurns, setExpandedHistoryTurns] = useState<Record<string, boolean>>({})
  const [activeTooltip, setActiveTooltip] = useState<{
    id: string
    text: string
    top: number
    left: number
    maxWidth: number
    above: boolean
  } | null>(null)
  const [aboutOpen, setAboutOpen] = useState<boolean>(false)
  const [aboutClosing, setAboutClosing] = useState<boolean>(false)
  const [integrationInfoOpen, setIntegrationInfoOpen] = useState<boolean>(false)
  const [experimentalOpen, setExperimentalOpen] = useState<boolean>(false)
  const [isScanning, setIsScanning] = useState<boolean>(false)
  const [isSwitching, setIsSwitching] = useState<boolean>(false)
  const [scanIssue, setScanIssue] = useState<{ kind: 'timeout' | 'error'; detail?: string } | null>(null)
  const [pollIssue, setPollIssue] = useState<boolean>(false)

  const shellRef = useRef<HTMLDivElement | null>(null)
  const overlayRef = useRef<HTMLDivElement | null>(null)
  const loadingTextRef = useRef<HTMLSpanElement | null>(null)
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const lastSigRef = useRef<string>('')
  const lastAutoClipRef = useRef<string>('')
  const scanSeqRef = useRef<number>(0)
  const acceptedScanRef = useRef<{ workerId?: string; generation: number }>({ generation: 0 })
  const sessionSigRef = useRef<string | null>(null)
  const activeWorkspaceIdRef = useRef<string | null>(null)
  const workspaceInitRef = useRef<boolean>(false)
  const pollEpochRef = useRef<number>(0)
  const aboutCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const tooltipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const cancelHideTooltip = useCallback(() => {
    if (tooltipTimerRef.current) {
      clearTimeout(tooltipTimerRef.current)
      tooltipTimerRef.current = null
    }
  }, [])

  const hideTooltipNow = useCallback(() => {
    cancelHideTooltip()
    setActiveTooltip(null)
  }, [cancelHideTooltip])

  const scheduleHideTooltip = useCallback(() => {
    cancelHideTooltip()
    tooltipTimerRef.current = setTimeout(() => {
      tooltipTimerRef.current = null
      setActiveTooltip(null)
    }, 120)
  }, [cancelHideTooltip])

  const showTurnTooltip = useCallback(
    (el: HTMLElement | null, id: string, text: string) => {
      if (!el || !text) return
      cancelHideTooltip()
      const rect = el.getBoundingClientRect()
      const viewportLimit = Math.max(120, window.innerWidth - 24)
      const maxWidth = Math.min(320, viewportLimit)
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - maxWidth - 12))
      const above = rect.bottom + 96 > window.innerHeight && rect.top > 100
      setActiveTooltip({
        id,
        text,
        top: above ? rect.top - 6 : rect.bottom + 6,
        left,
        maxWidth,
        above
      })
    },
    [cancelHideTooltip]
  )

  const openAbout = useCallback(() => {
    hideTooltipNow()
    if (aboutCloseTimerRef.current) {
      clearTimeout(aboutCloseTimerRef.current)
      aboutCloseTimerRef.current = null
    }
    setAboutClosing(false)
    setAboutOpen(true)
  }, [hideTooltipNow])

  const closeAbout = useCallback(() => {
    if (!aboutOpen || aboutClosing) return
    setAboutClosing(true)
    if (aboutCloseTimerRef.current) clearTimeout(aboutCloseTimerRef.current)
    aboutCloseTimerRef.current = setTimeout(() => {
      aboutCloseTimerRef.current = null
      setAboutOpen(false)
      setAboutClosing(false)
    }, 210)
  }, [aboutClosing, aboutOpen])

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        hideTooltipNow()
        if (aboutOpen) closeAbout()
        else setSettingsPage(null)
      }
    }
    const onScroll = () => hideTooltipNow()
    const onResize = () => hideTooltipNow()
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', onResize)
    document.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', onResize)
      document.removeEventListener('scroll', onScroll, true)
      cancelHideTooltip()
    }
  }, [aboutOpen, cancelHideTooltip, closeAbout, hideTooltipNow])

  useEffect(() => {
    return () => {
      if (aboutCloseTimerRef.current) clearTimeout(aboutCloseTimerRef.current)
    }
  }, [])

  const resolvedLang = resolveLang(snapshot?.settings?.language)
  const t = useMemo(() => I18N[resolvedLang], [resolvedLang])
  const tRef = useRef<LangStrings>(t)
  tRef.current = t
  useEffect(() => {
    document.documentElement.lang = resolvedLang
    document.title = t.title
  }, [resolvedLang, t.title])
  const configuredThemeMode: PluginThemeMode = snapshot?.settings?.themeMode || 'auto'
  const effectiveThemeMode: 'light' | 'dark' =
    configuredThemeMode === 'light' || configuredThemeMode === 'dark' ? configuredThemeMode : orcaThemeMode
  const configuredThemeRef = useRef<PluginThemeMode>(configuredThemeMode)
  configuredThemeRef.current = configuredThemeMode
  const effectiveThemeRef = useRef<'light' | 'dark'>(effectiveThemeMode)
  effectiveThemeRef.current = effectiveThemeMode
  const presentIntegrationIds = useMemo(
    () => new Set(snapshot?.integration?.presentAgents || []),
    [snapshot?.integration?.presentAgents]
  )
  const experimentalAvailableCount = useMemo(
    () => EXPERIMENTAL_INTEGRATIONS.filter((agent) => presentIntegrationIds.has(agent.id)).length,
    [presentIntegrationIds]
  )

  const notify = useCallback((text: string, status: 'success' | 'info' | 'error' = 'success') => {
    setToast({ text, status })
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 3500)
    return () => clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    const el = shellRef.current
    if (!el || typeof ResizeObserver === 'undefined') {
      const onResize = () => setIsNarrow(window.innerWidth <= NARROW_BREAKPOINT_PX)
      window.addEventListener('resize', onResize)
      return () => window.removeEventListener('resize', onResize)
    }
    const ro = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect?.width ?? el.clientWidth
      setIsNarrow(width > 0 && width <= NARROW_BREAKPOINT_PX)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const triggerLocatePulse = useCallback((absPaths: string[], smoothScroll: boolean) => {
    if (absPaths.length === 0) return
    setActiveTab('files')
    setCurrentCollapsed(false)
    setHistoryCollapsed(false)
    setLocatedPaths([])
    requestAnimationFrame(() => {
      setLocatedPaths(absPaths)
      if (smoothScroll) {
        setTimeout(() => {
          const node = cardRefs.current.get(absPaths[0])
          if (node) {
            node.scrollIntoView({ behavior: 'smooth', block: 'center' })
          }
        }, 40)
      }
    })
    setTimeout(() => {
      setLocatedPaths([])
    }, 2800)
  }, [])

  const applyIncomingSnapshot = useCallback(
    (snap: DeliverablesSnapshot, allowRefreshToast: boolean) => {
      if (snap.stale) return
      const accepted = acceptedScanRef.current
      if (snap.workerId === accepted.workerId && (snap.generation || 0) < accepted.generation) return
      acceptedScanRef.current = { workerId: snap.workerId, generation: snap.generation || 0 }
      const nextSig = sigOf(snap)
      const prevSig = lastSigRef.current
      const sameWorkspace = Boolean(prevSig) && prevSig.split('::')[0] === nextSig.split('::')[0]
      const updated = Boolean(snap.refreshedNotice) || (sameWorkspace && prevSig !== nextSig)
      if (allowRefreshToast && updated) {
        const langStrings = I18N[resolveLang(snap.settings?.language)]
        setToast({ text: langStrings.refreshedToast(snap.deliverables.length), status: 'info' })
      }
      if (snap.sessionSignature !== undefined) {
        sessionSigRef.current = snap.sessionSignature
      }
      if (snap.workspaceId) {
        activeWorkspaceIdRef.current = snap.workspaceId
      }
      pollEpochRef.current += 1
      lastSigRef.current = nextSig
      setSnapshot(snap)
    },
    []
  )

  const refresh = useCallback(
    async (opts: { modeOverride?: 'light' | 'dark'; forceRefresh?: boolean; notifyToast?: boolean; switching?: boolean } = {}) => {
      const seq = scanSeqRef.current + 1
      scanSeqRef.current = seq
      pollEpochRef.current += 1
      const shell = shellRef.current
      if (shell) {
        shell.classList.add('dr-loading-active')
        shell.classList.toggle('dr-switching-active', Boolean(opts.switching))
      }
      if (overlayRef.current) {
        overlayRef.current.setAttribute('aria-hidden', 'false')
      }
      if (loadingTextRef.current) {
        loadingTextRef.current.textContent = opts.switching ? tRef.current.switching : tRef.current.scanning
      }
      setIsScanning(true)
      if (opts.switching) setIsSwitching(true)
      setScanIssue(null)
      const finish = () => {
        if (seq !== scanSeqRef.current) return
        const currentShell = shellRef.current
        if (currentShell) {
          currentShell.classList.remove('dr-loading-active')
          currentShell.classList.remove('dr-switching-active')
        }
        if (overlayRef.current) {
          overlayRef.current.setAttribute('aria-hidden', 'true')
        }
        setIsScanning(false)
        setIsSwitching(false)
      }
      try {
        const snap = (await window.orca.plugin.request(
          'deliverables.scan',
          {
            theme: opts.modeOverride || effectiveThemeRef.current,
            forceRefresh: opts.forceRefresh === true
          },
          { timeoutMs: 12000 }
        )) as DeliverablesSnapshot
        if (seq !== scanSeqRef.current) return
        applyIncomingSnapshot(snap, Boolean(opts.notifyToast))
        setScanIssue(null)
      } catch (err) {
        if (seq !== scanSeqRef.current) return
        const msg = err instanceof Error ? err.message : String(err)
        const isTimeout = /timeout|timed out|超时/i.test(msg)
        setScanIssue({ kind: isTimeout ? 'timeout' : 'error', detail: msg.slice(0, 160) })
      } finally {
        finish()
      }
    },
    [applyIncomingSnapshot]
  )

  useEffect(() => {
    void window.orca.storage.get(GUIDE_STORAGE_KEY).then((val) => {
      setGuideDismissed(val === true)
    }).catch(() => {
      setGuideDismissed(false)
    })
    void refresh()

    const d1 = window.orca.plugin.on('deliverables.updated', (raw) => {
      const snap = raw as DeliverablesSnapshot
      if (activeWorkspaceIdRef.current && snap.workspaceId !== activeWorkspaceIdRef.current) return
      if (sessionSigRef.current && snap.sessionSignature !== sessionSigRef.current) return
      applyIncomingSnapshot(snap, false)
    })
    const d2 = window.orca.on('theme', (payload) => {
      const nextMode = payload?.colorScheme === 'dark' ? 'dark' : 'light'
      setOrcaThemeMode(nextMode)
      if (configuredThemeRef.current === 'auto') {
        void refresh({ modeOverride: nextMode })
      }
    })
    const d3 = window.orca.plugin.on('deliverables.sessionSwitch', (payload) => {
      const sig = (payload as { signature?: string })?.signature || ''
      if (sig) sessionSigRef.current = sig
      pollEpochRef.current += 1
      void refresh({ forceRefresh: true, notifyToast: false, switching: true })
    })
    const d4 = window.orca.on('workspace.changed', (payload) => {
      const nextWsId = payload?.context?.workspaceId ?? null
      if (!workspaceInitRef.current) {
        workspaceInitRef.current = true
        if (nextWsId) activeWorkspaceIdRef.current = nextWsId
        return
      }
      if (nextWsId === activeWorkspaceIdRef.current) return
      activeWorkspaceIdRef.current = nextWsId
      void refresh({ forceRefresh: false, notifyToast: false, switching: true })
    })
    return () => {
      d1.dispose()
      d2.dispose()
      d3.dispose()
      d4.dispose()
    }
  }, [applyIncomingSnapshot, refresh])

  useEffect(() => {
    let stopped = false
    let inFlight = false
    const poll = async () => {
      if (stopped || inFlight || document.hidden) return
      inFlight = true
      const epoch = pollEpochRef.current
      try {
        const res = (await window.orca.plugin.request(
          'deliverables.sessionSignature',
          {},
          { timeoutMs: 2000 }
        )) as { signature?: string }
        if (stopped || epoch !== pollEpochRef.current) return
        setPollIssue(false)
        const sig = res?.signature || ''
        if (!sig) return
        if (sessionSigRef.current === null) {
          sessionSigRef.current = sig
          return
        }
        if (sessionSigRef.current !== sig) {
          sessionSigRef.current = sig
          void refresh({ forceRefresh: true, notifyToast: false, switching: true })
        }
      } catch {
        if (!stopped) setPollIssue(true)
      } finally {
        inFlight = false
      }
    }
    const onVisibility = () => {
      if (!document.hidden) void poll()
    }
    void poll()
    document.addEventListener('visibilitychange', onVisibility)
    const timer = setInterval(() => {
      if (!stopped) void poll()
    }, 500)
    return () => {
      stopped = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [refresh])

  const dismissGuide = useCallback(() => {
    setGuideDismissed(true)
    void window.orca.storage.set(GUIDE_STORAGE_KEY, true).catch(() => {})
  }, [])

  const reopenGuide = useCallback(() => {
    setGuideDismissed(false)
    setActiveTab('files')
    void window.orca.storage.set(GUIDE_STORAGE_KEY, false).catch(() => {})
  }, [])

  const openItem = useCallback(async (item: DeliverableViewItem, mode: OpenMode) => {
    setBusyAction({ absPath: item.absPath, mode })
    try {
      const [res] = await Promise.all([
        window.orca.plugin.request('deliverables.open', {
          absPath: item.absPath,
          relPath: item.relPath,
          mode
        }) as Promise<{ ok: boolean; openedWith: string; message?: string; errorCode?: OpenErrorCode }>,
        waitMs(mode === 'reveal' ? 450 : 240)
      ])

      if (!res.ok) {
        const localized = res.errorCode ? t.openErrors[res.errorCode] : ''
        notify(localized || res.message || item.name, 'error')
        return
      }
      if (res.openedWith === 'orca') notify(t.openedOrca(item.name))
      else if (res.openedWith === 'reveal') notify(t.revealed(item.name))
      else notify(t.openedSystem(item.name))
    } finally {
      setBusyAction(null)
    }
  }, [notify, t])

  const copyItemPath = useCallback(async (item: DeliverableViewItem) => {
    try {
      const res = (await window.orca.plugin.request('deliverables.copyPath', {
        absPath: item.absPath
      })) as { ok: boolean }
      if (res.ok) {
        notify(t.copied(item.name))
        return
      }
    } catch {
      // fall through
    }
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(item.absPath)
      notify(t.copied(item.name))
    } else {
      notify(t.copyFailed, 'error')
    }
  }, [notify, t])

  const ignoreItem = useCallback(async (item: DeliverableViewItem) => {
    try {
      const res = (await window.orca.plugin.request('deliverables.ignoreFile', {
        relPath: item.relPath,
        absPath: item.absPath
      })) as { ok: boolean; ignoredPattern: string }
      if (res.ok) {
        notify(t.ignoredToast(item.name), 'info')
        await refresh()
      } else {
        notify(t.ignoreFailed, 'error')
      }
    } catch {
      notify(t.ignoreFailed, 'error')
    }
  }, [notify, refresh, t])

  const formatIgnoredLabel = useCallback(
    (pattern: string): { label: string; title: string } => {
      if (pattern.toLowerCase().startsWith('file:')) {
        const rawAbs = pattern.slice(5).replace(/\\/g, '/')
        const wsNorm = (snapshot?.workspacePath || '').replace(/\\/g, '/').replace(/\/+$/, '')
        if (wsNorm && rawAbs.toLowerCase().startsWith(`${wsNorm.toLowerCase()}/`)) {
          return { label: rawAbs.slice(wsNorm.length + 1), title: rawAbs }
        }
        return { label: rawAbs.split('/').pop() || rawAbs, title: rawAbs }
      }
      return { label: pattern, title: pattern }
    },
    [snapshot?.workspacePath]
  )

  const unignorePattern = useCallback(
    async (pattern: string) => {
      const display = formatIgnoredLabel(pattern).label
      try {
        const res = (await window.orca.plugin.request('deliverables.unignoreFile', {
          pattern
        })) as { ok: boolean }
        if (res.ok) {
          notify(t.restoredToast(display))
          await refresh()
        } else {
          notify(t.restoreFailed, 'error')
        }
      } catch {
        notify(t.restoreFailed, 'error')
      }
    },
    [formatIgnoredLabel, notify, refresh, t]
  )

  const locateFromClipboardOrCurrent = useCallback(async () => {
    if (!snapshot) return
    const allItems = [
      ...(snapshot.deliverables || []),
      ...(snapshot.historyDeliverables || []),
      ...(snapshot.others || [])
    ]
    const clip = await readClipboardText()

    if (clip) {
      const matched = matchClipboardItem(allItems, clip)
      if (matched) {
        setQuery('')
        triggerLocatePulse([matched.absPath], true)
        notify(t.locatedToast(matched.name), 'info')
        return
      }
    }

    if (snapshot.deliverables.length > 0) {
      setQuery('')
      triggerLocatePulse(
        snapshot.deliverables.map((d) => d.absPath),
        true
      )
      notify(t.locatedToast(snapshot.deliverables[0].name), 'info')
      return
    }

    notify(clip ? t.locateNotFound : t.emptyTitle, 'info')
  }, [notify, snapshot, t, triggerLocatePulse])

  useEffect(() => {
    const tryAutoLocate = async () => {
      if (!snapshot || activeTab !== 'files' || aboutOpen) return
      const clip = await readClipboardText()
      if (!clip || clip === lastAutoClipRef.current) return
      const matched = matchClipboardItem(
        [...(snapshot.deliverables || []), ...(snapshot.historyDeliverables || []), ...(snapshot.others || [])],
        clip
      )
      if (!matched) return
      lastAutoClipRef.current = clip
      setQuery('')
      triggerLocatePulse([matched.absPath], true)
      notify(t.locatedToast(matched.name), 'info')
    }
    const resetDedupe = () => {
      lastAutoClipRef.current = ''
    }
    const onPointerDown = (ev: PointerEvent) => {
      const target = ev.target as Element | null
      if (target?.closest?.('button, input, textarea, select, a')) return
      void tryAutoLocate()
    }
    const onFocus = () => {
      void tryAutoLocate()
    }
    window.addEventListener('focus', onFocus)
    window.addEventListener('blur', resetDedupe)
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => {
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('blur', resetDedupe)
      document.removeEventListener('pointerdown', onPointerDown, true)
    }
  }, [aboutOpen, activeTab, notify, snapshot, t, triggerLocatePulse])

  const handleSearchChange = useCallback(
    (next: string) => {
      setQuery(next)
      const q = next.trim().toLowerCase()
      if (!q || !snapshot) return
      const allItems = [
        ...(snapshot.deliverables || []),
        ...(snapshot.historyDeliverables || []),
        ...(snapshot.others || [])
      ]
      const exact = allItems.find(
        (d) =>
          d.absPath.toLowerCase() === q ||
          d.relPath.toLowerCase() === q ||
          d.name.toLowerCase() === q
      )
      if (exact) {
        triggerLocatePulse([exact.absPath], true)
      }
    },
    [snapshot, triggerLocatePulse]
  )

  const filenameClickMode: FilenameClickMode =
    snapshot?.settings?.filenameClickMode === 'orca' ? 'orca' : 'system'
  const cardButtonMode: FilenameClickMode = filenameClickMode === 'orca' ? 'system' : 'orca'
  const cardButtonLabel = cardButtonMode === 'orca' ? t.openInOrca : t.openInDefault
  const cardButtonIcon = cardButtonMode === 'orca' ? ICON_OPEN_ORCA : ICON_OPEN_EXTERNAL

  const currentItems = useMemo(
    () => (snapshot ? filterItems(snapshot.deliverables || [], query) : []),
    [snapshot, query]
  )
  const historyItems = useMemo(
    () => (snapshot ? filterItems(snapshot.historyDeliverables || [], query) : []),
    [snapshot, query]
  )
  const hasSearchQuery = Boolean(query.trim())
  const historyGroups = useMemo<HistoryTurnGroup[]>(() => {
    if (!snapshot) return []
    const rawGroups = snapshot.historyGroups
    if (rawGroups && rawGroups.length > 0) {
      return rawGroups
        .map((group) => ({ ...group, items: filterItems(group.items || [], query) }))
        .filter((group) => group.items.length > 0)
    }
    if (historyItems.length === 0) return []
    return [
      {
        key: 'workspace:other',
        label: '',
        timestampMs: Math.max(...historyItems.map((i) => i.mtimeMs || 0)),
        source: 'workspace',
        items: historyItems
      }
    ]
  }, [historyItems, query, snapshot])
  const effectiveHistoryCollapsed = hasSearchQuery ? false : historyCollapsed
  const cardSize: CardSize =
    snapshot?.settings?.cardSize === 'compact' || snapshot?.settings?.cardSize === 'large'
      ? snapshot.settings.cardSize
      : 'medium'
  const showHistoryTurnHeaders =
    historyGroups.length > 1 || (historyGroups.length === 1 && historyGroups[0].source === 'turn')
  const allSectionsOpen =
    !currentCollapsed &&
    (historyGroups.length === 0 ||
      (!effectiveHistoryCollapsed &&
        historyGroups.every((group, idx) => {
          const explicit = expandedHistoryTurns[group.key]
          return explicit !== undefined ? explicit : idx === 0
        })))
  const toggleAllSections = useCallback(() => {
    hideTooltipNow()
    if (allSectionsOpen) {
      setCurrentCollapsed(true)
      setHistoryCollapsed(true)
      const next: Record<string, boolean> = {}
      for (const group of historyGroups) next[group.key] = false
      setExpandedHistoryTurns(next)
      return
    }
    setCurrentCollapsed(false)
    setHistoryCollapsed(false)
    const next: Record<string, boolean> = {}
    for (const group of historyGroups) next[group.key] = true
    setExpandedHistoryTurns(next)
  }, [allSectionsOpen, hideTooltipNow, historyGroups])
  const showRecentFallback =
    currentItems.length > 0 && snapshot?.turnScope === 'recent_session'
  const topItems = currentItems
  const olderHistoryItems = historyItems
  const others = useMemo(
    () => (snapshot ? filterItems(snapshot.others || [], query) : []),
    [snapshot, query]
  )

  const renderFileCard = (item: DeliverableViewItem, sectionKind: 'current' | 'history' | 'other') => {
    const svgMarkup = snapshot?.icons?.[item.iconKey] || ''
    const isLocated = locatedPaths.includes(item.absPath)
    const isOpeningBtn =
      busyAction?.absPath === item.absPath && busyAction?.mode === cardButtonMode
    const isRevealing =
      busyAction?.absPath === item.absPath && busyAction?.mode === 'reveal'
    const roleText = t.roleMap[item.roleKey] || item.roleLabel

    const cardClass = [
      sectionKind === 'current' ? 'dr-card-float' : 'dr-card-flat',
      item.missing ? 'dr-card-missing' : '',
      isLocated ? 'dr-card-located' : ''
    ]
      .filter(Boolean)
      .join(' ')

    const isCompact = cardSize === 'compact'
    const isMedium = cardSize === 'medium'

    return h(
      'div',
      {
        key: `${sectionKind}:${item.absPath}`,
        className: cardClass,
        ref: (el: HTMLDivElement | null) => {
          if (el) cardRefs.current.set(item.absPath, el)
          else cardRefs.current.delete(item.absPath)
        }
      },
      isCompact
        ? h(
            Card,
            { variant: 'transparent', padding: 1 },
            h(
              'div',
              { className: 'dr-compact-row' },
              h('div', {
                className: 'dr-file-logo',
                'aria-hidden': 'true',
                dangerouslySetInnerHTML: { __html: svgMarkup }
              }),
              h(
                'button',
                {
                  type: 'button',
                  className: 'dr-filename-btn dr-compact-title',
                  title: item.absPath,
                  onClick: () => void openItem(item, filenameClickMode)
                },
                item.name
              ),
              h('span', { className: 'dr-compact-time' }, formatRelative(item.mtimeMs, t)),
              h(
                'div',
                { className: 'dr-compact-actions' },
                h(Button, {
                  label: isOpeningBtn ? t.openingAction : cardButtonLabel,
                  tooltip: cardButtonLabel,
                  icon: cardButtonIcon,
                  isIconOnly: true,
                  isLoading: isOpeningBtn,
                  variant: 'ghost',
                  size: 'sm',
                  onClick: () => void openItem(item, cardButtonMode)
                }),
                h(Button, {
                  label: isRevealing ? t.openingAction : t.revealFolder,
                  tooltip: t.revealFolder,
                  icon: ICON_FOLDER,
                  isIconOnly: true,
                  isLoading: isRevealing,
                  variant: 'ghost',
                  size: 'sm',
                  onClick: () => void openItem(item, 'reveal')
                }),
                h(Button, {
                  label: t.copyPath,
                  tooltip: t.copyPath,
                  icon: ICON_COPY,
                  isIconOnly: true,
                  variant: 'ghost',
                  size: 'sm',
                  onClick: () => void copyItemPath(item)
                }),
                sectionKind !== 'other'
                  ? h(Button, {
                      label: t.ignoreDeliverable,
                      tooltip: t.ignoreDeliverable,
                      icon: ICON_EYE_OFF,
                      isIconOnly: true,
                      variant: 'ghost',
                      size: 'sm',
                      onClick: () => void ignoreItem(item)
                    })
                  : null
              )
            )
          )
        : h(
            Card,
            { variant: 'transparent', padding: isMedium ? 2 : 3 },
            h(
              VStack,
              { gap: isMedium ? 1.5 : 2 },
              h(
                'div',
                { className: 'dr-file-row' },
                h('div', {
                  className: 'dr-file-logo',
                  'aria-hidden': 'true',
                  dangerouslySetInnerHTML: { __html: svgMarkup }
                }),
                h(
                  'div',
                  { className: 'dr-file-main' },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dr-filename-btn',
                      title: item.absPath,
                      onClick: () => void openItem(item, filenameClickMode)
                    },
                    item.name
                  ),
                  h(
                    'div',
                    { className: 'dr-summary' },
                    h(Text, { type: 'supporting', size: isMedium ? 'xsm' : 'sm', color: 'secondary' }, item.summary)
                  ),
                  h(
                    'div',
                    { className: 'dr-meta-line' },
                    sectionKind === 'other' ? h(Badge, { variant: 'neutral', label: roleText }) : null,
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dr-relpath-btn',
                        title: `${t.revealFolder} · ${item.relPath}`,
                        onClick: () => void openItem(item, 'reveal')
                      },
                      item.relPath
                    ),
                    h(Text, { type: 'supporting', size: 'xsm', color: 'secondary' }, formatRelative(item.mtimeMs, t))
                  )
                )
              ),
              h(
                'div',
                { className: 'dr-actions' },
                h(Button, {
                  label: isOpeningBtn ? t.openingAction : cardButtonLabel,
                  tooltip: cardButtonLabel,
                  icon: cardButtonIcon,
                  isIconOnly: isNarrow,
                  isLoading: isOpeningBtn,
                  variant: 'secondary',
                  size: 'sm',
                  onClick: () => void openItem(item, cardButtonMode)
                }),
                !isMedium
                  ? h(Button, {
                      label: isRevealing ? t.openingAction : t.revealFolder,
                      tooltip: t.revealFolder,
                      icon: ICON_FOLDER,
                      isIconOnly: isNarrow,
                      isLoading: isRevealing,
                      variant: 'secondary',
                      size: 'sm',
                      onClick: () => void openItem(item, 'reveal')
                    })
                  : null,
                h(Button, {
                  label: t.copyPath,
                  tooltip: t.copyPath,
                  icon: ICON_COPY,
                  isIconOnly: isNarrow || isMedium,
                  variant: 'ghost',
                  size: 'sm',
                  onClick: () => void copyItemPath(item)
                }),
                sectionKind !== 'other'
                  ? h(
                      'div',
                      { className: 'dr-ignore-btn' },
                      h(Button, {
                        label: t.ignoreDeliverable,
                        tooltip: t.ignoreDeliverable,
                        icon: ICON_EYE_OFF,
                        isIconOnly: true,
                        variant: 'ghost',
                        size: 'sm',
                        onClick: () => void ignoreItem(item)
                      })
                    )
                  : null
              )
            )
          )
    )
  }

  const renderIntegrationControl = (
    agent: { id: string; label: string; chatSurface: boolean },
    supportingLabel = false
  ) => {
    const isPresent = presentIntegrationIds.has(agent.id)
    const enabledList = snapshot?.integration?.enabledAgents ?? snapshot?.integration?.installedAgents ?? []
    const isEnabled = enabledList.includes(agent.id)
    if (!isPresent) {
      return h(
        'div',
        { key: agent.id, className: 'dr-agent-readonly-row' },
        h(Text, { type: supportingLabel ? 'supporting' : 'label', size: 'sm' }, agent.label),
        h(
          'div',
          { className: 'dr-agent-readonly-meta' },
          h(Badge, { variant: 'neutral', label: t.integrationUnavailableBadge })
        )
      )
    }
    return h(Switch, {
      key: agent.id,
      label: agent.label,
      description: isEnabled
        ? agent.chatSurface
          ? t.integrationEnabledChat
          : t.integrationEnabledSidebar
        : t.integrationDisabled,
      labelPosition: 'start',
      labelSpacing: 'spread',
      width: '100%',
      value: isEnabled,
      onChange: async (checked: boolean) => {
        try {
          const res = (await window.orca.plugin.request(
            'deliverables.toggleAgentIntegration',
            { agentId: agent.id, enable: checked }
          )) as { ok: boolean; error?: string }
          if (res.ok) {
            notify(checked ? t.integrationOn(agent.label) : t.integrationOff(agent.label))
            await refresh()
          } else {
            notify(res.error || t.actionFailed, 'error')
          }
        } catch (err) {
          notify(err instanceof Error ? err.message : t.actionFailed, 'error')
        }
      }
    })
  }

  const hasAnyDeliverables =
    currentItems.length > 0 || historyItems.length > 0 || others.length > 0

  return h(
    Theme,
    { theme: neutralTheme, mode: effectiveThemeMode },
    h(
      'div',
      {
        className: `dr-shell${isScanning ? ' dr-loading-active' : ''}${isSwitching ? ' dr-switching-active' : ''}`,
        'data-dr-theme': configuredThemeMode === 'auto' ? undefined : effectiveThemeMode,
        'data-dr-card-size': cardSize,
        ref: shellRef
      },
      h(
        'header',
        { className: 'dr-header' },
        h(
          HStack,
          { justify: 'between', align: 'center', gap: 2 },
          h(
            VStack,
            { gap: 0.5 },
            h(Text, { type: 'large', weight: 'bold' }, 'Deliverables Radar'),
            h(
              Text,
              { type: 'supporting', size: 'xsm', color: 'secondary', maxLines: 1 },
              snapshot ? snapshot.workspaceName : t.scanning
            )
          ),
          h(
            HStack,
            { gap: 1, align: 'center' },
            activeTab === 'files' && hasAnyDeliverables
              ? h(Button, {
                  label: allSectionsOpen ? t.collapseAll : t.expandAll,
                  tooltip: allSectionsOpen ? t.collapseAll : t.expandAll,
                  icon: allSectionsOpen ? ICON_CHEVRONS_UP : ICON_CHEVRONS_DOWN,
                  isIconOnly: true,
                  variant: 'ghost',
                  size: 'sm',
                  onClick: toggleAllSections
                })
              : null,
            h(Button, {
              label: t.locateBtn,
              tooltip: t.locateTip,
              icon: ICON_LOCATE,
              isIconOnly: isNarrow,
              variant: 'ghost',
              size: 'sm',
              onClick: () => void locateFromClipboardOrCurrent()
            }),
            h(Button, {
              label: t.refresh,
              tooltip: t.refresh,
              icon: ICON_REFRESH,
              isIconOnly: isNarrow,
              variant: 'ghost',
              size: 'sm',
              onClick: () => void refresh({ forceRefresh: true, notifyToast: true })
            })
          )
        )
      ),
      h(
        'div',
        { className: 'dr-tabs-bar' },
        h(
          TabList,
          {
            value: activeTab,
            onChange: (value: string) => {
              hideTooltipNow()
              setActiveTab(value)
              setSettingsPage(null)
              if (aboutCloseTimerRef.current) {
                clearTimeout(aboutCloseTimerRef.current)
                aboutCloseTimerRef.current = null
              }
              setAboutOpen(false)
              setAboutClosing(false)
            },
            hasDivider: true,
            size: 'md',
            layout: 'hug',
            role: 'tablist'
          },
          h(Tab, { value: 'files', label: t.tabFiles, panelId: 'dr-panel-files' }),
          h(Tab, { value: 'settings', label: t.tabSettings, panelId: 'dr-panel-settings' })
        )
      ),
      scanIssue || pollIssue
        ? h(
            'div',
            { className: 'dr-scan-status', role: 'status', 'aria-live': 'polite' },
            h(
              Text,
              { type: 'supporting', size: 'xsm', color: 'secondary' },
              scanIssue
                ? scanIssue.kind === 'timeout'
                  ? t.scanTimeout
                  : t.scanFailed(scanIssue.detail || '')
                : t.pollTimeout
            ),
            scanIssue
              ? h(Button, {
                  label: t.retry,
                  variant: 'secondary',
                  size: 'sm',
                  onClick: () => void refresh({ forceRefresh: true, notifyToast: true })
                })
              : null
          )
        : null,
      toast
        ? h(
            'div',
            { className: 'dr-toast-slot' },
            h(Banner, {
              status: toast.status,
              title: toast.text,
              isDismissable: true,
              onDismiss: () => setToast(null)
            })
          )
        : null,
      h(
        'main',
        { className: 'dr-scroll' },
        activeTab === 'files'
          ? h(
              'div',
              { id: 'dr-panel-files', role: 'tabpanel' },
              snapshot?.disabledAgent
                ? h(
                    VStack,
                    { gap: 3, align: 'center' },
                    h(EmptyState, {
                      title: t.disabledAgentTitle(snapshot.disabledAgent.label),
                      description: t.disabledAgentDesc(snapshot.disabledAgent.label),
                      isCompact: true
                    }),
                    presentIntegrationIds.has(snapshot.disabledAgent.id)
                      ? h(Button, {
                          label: t.enableAgentBtn(snapshot.disabledAgent.label),
                          variant: 'primary',
                          size: 'sm',
                          onClick: async () => {
                            try {
                              const disabled = snapshot.disabledAgent!
                              const res = (await window.orca.plugin.request(
                                'deliverables.toggleAgentIntegration',
                                { agentId: disabled.id, enable: true }
                              )) as { ok: boolean; error?: string }
                              if (res.ok) {
                                notify(t.integrationOn(disabled.label))
                                await refresh()
                              } else {
                                notify(res.error || t.actionFailed, 'error')
                              }
                            } catch (err) {
                              notify(err instanceof Error ? err.message : t.actionFailed, 'error')
                            }
                          }
                        })
                      : null
                  )
                : h(
                    VStack,
                    { gap: 3 },
                    !guideDismissed
                      ? h(Banner, {
                          status: 'info',
                          title: t.guideTitle,
                          description: filenameClickMode === 'orca' ? t.guideDescOrca : t.guideDescSystem,
                          isDismissable: true,
                          dismissLabel: t.guideDismiss,
                          onDismiss: dismissGuide
                        })
                      : null,
                    h(TextInput, {
                      label: t.searchLabel,
                      isLabelHidden: true,
                      type: 'search',
                      size: 'sm',
                      width: '100%',
                      value: query,
                      placeholder: t.searchPlaceholder,
                      onChange: handleSearchChange
                    }),
                    !hasAnyDeliverables
                  ? h(EmptyState, {
                      title: t.emptyTitle,
                      description: t.emptyPure,
                      isCompact: true
                    })
                  : h(
                      VStack,
                      { gap: 3 },
                      h(
                        VStack,
                        { gap: 2 },
                        h(
                          'div',
                          { className: 'dr-group-head' },
                          h(
                            'div',
                            { className: 'dr-group-left' },
                            h(Text, { type: 'label', size: 'sm', weight: 'bold' }, showRecentFallback ? t.recentSectionTitle : t.currentSectionTitle),
                            h(Badge, { variant: 'blue', label: String(topItems.length) })
                          ),
                          h(Button, {
                            label: currentCollapsed ? t.expandTip : t.collapseTip,
                            tooltip: currentCollapsed ? t.expandTip : t.collapseTip,
                            icon: currentCollapsed ? ICON_CHEVRON_RIGHT : ICON_CHEVRON_DOWN,
                            isIconOnly: true,
                            variant: 'ghost',
                            size: 'sm',
                            'aria-expanded': !currentCollapsed,
                            onClick: () => setCurrentCollapsed((prev) => !prev)
                          } as Parameters<typeof Button>[0])
                        ),
                        currentCollapsed
                          ? null
                          : topItems.length > 0
                            ? topItems.map((item) => renderFileCard(item, 'current'))
                            : h(
                                Card,
                                { variant: 'muted', padding: 2 },
                                h(Text, { type: 'supporting', size: 'xsm', color: 'secondary' }, t.currentEmptyHint)
                              )
                      ),
                      olderHistoryItems.length > 0
                        ? h(
                            VStack,
                            { gap: 2 },
                            h(Divider, {}),
                            h(
                              'div',
                              { className: 'dr-group-head' },
                              h(
                                'div',
                                { className: 'dr-group-left' },
                                h(Text, { type: 'label', size: 'sm', color: 'secondary', weight: 'bold' }, t.historySectionTitle),
                                h(Badge, { variant: 'neutral', label: String(olderHistoryItems.length) })
                              ),
                              h(Button, {
                                label: effectiveHistoryCollapsed ? t.expandTip : t.collapseTip,
                                tooltip: effectiveHistoryCollapsed ? t.expandTip : t.collapseTip,
                                icon: effectiveHistoryCollapsed ? ICON_CHEVRON_RIGHT : ICON_CHEVRON_DOWN,
                                isIconOnly: true,
                                variant: 'ghost',
                                size: 'sm',
                                'aria-expanded': !effectiveHistoryCollapsed,
                                onClick: () => {
                                  hideTooltipNow()
                                  setHistoryCollapsed((prev) => !prev)
                                }
                              } as Parameters<typeof Button>[0])
                            ),
                            ...(effectiveHistoryCollapsed
                              ? []
                              : showHistoryTurnHeaders
                                ? historyGroups.map((group, idx) => {
                                    const explicit = expandedHistoryTurns[group.key]
                                    const isOpen = hasSearchQuery ? true : explicit !== undefined ? explicit : idx === 0
                                    const groupLabel =
                                      group.source === 'workspace'
                                        ? t.historyWorkspaceGroup
                                        : group.label || t.historyUntitledTurn
                                    const tooltipId = `dr-turn-tip-${idx}`
                                    return h(
                                      'div',
                                      { key: group.key, className: 'dr-history-turn' },
                                      h(
                                        'button',
                                        {
                                          type: 'button',
                                          className: 'dr-history-turn-head',
                                          'aria-expanded': isOpen,
                                          'aria-describedby':
                                            activeTooltip?.id === tooltipId ? tooltipId : undefined,
                                          onMouseEnter: (ev: { currentTarget: HTMLElement }) =>
                                            showTurnTooltip(ev.currentTarget, tooltipId, groupLabel),
                                          onMouseLeave: scheduleHideTooltip,
                                          onFocus: (ev: { currentTarget: HTMLElement }) =>
                                            showTurnTooltip(ev.currentTarget, tooltipId, groupLabel),
                                          onBlur: hideTooltipNow,
                                          onClick: () => {
                                            hideTooltipNow()
                                            setExpandedHistoryTurns((prev) => ({
                                              ...prev,
                                              [group.key]: !isOpen
                                            }))
                                          }
                                        },
                                        h(
                                          'span',
                                          { className: 'dr-history-turn-chevron', 'aria-hidden': 'true' },
                                          isOpen ? ICON_CHEVRON_DOWN : ICON_CHEVRON_RIGHT
                                        ),
                                        h('span', { className: 'dr-history-turn-label' }, groupLabel),
                                        h(
                                          'span',
                                          { className: 'dr-history-turn-meta' },
                                          h(Badge, { variant: 'neutral', label: String(group.items.length) }),
                                          group.timestampMs > 0
                                            ? h('span', null, formatRelative(group.timestampMs, t))
                                            : null
                                        )
                                      ),
                                      ...(isOpen ? group.items.map((item) => renderFileCard(item, 'history')) : [])
                                    )
                                  })
                                : olderHistoryItems.map((item) => renderFileCard(item, 'history')))
                          )
                        : null,
                      others.length > 0
                        ? h(
                            VStack,
                            { gap: 2 },
                            h(Divider, {}),
                            h(
                              'div',
                              { className: 'dr-group-head' },
                              h(
                                'div',
                                { className: 'dr-group-left' },
                                h(Text, { type: 'label', size: 'sm', color: 'secondary' }, `${t.otherSectionTitle} (${others.length})`)
                              )
                            ),
                            ...others.map((item) => renderFileCard(item, 'other'))
                          )
                        : null
                    )
                  )
              )
          : h(
              'div',
              { id: 'dr-panel-settings', role: 'tabpanel' },
              (() => {
                const themeLabel =
                  configuredThemeMode === 'light'
                    ? t.optThemeLight
                    : configuredThemeMode === 'dark'
                      ? t.optThemeDark
                      : t.optThemeAuto
                const cardSizeLabel =
                  cardSize === 'compact'
                    ? t.optCardCompact
                    : cardSize === 'large'
                      ? t.optCardLarge
                      : t.optCardMedium
                const langVal = snapshot?.settings?.language || 'auto'
                const langLabel =
                  buildLanguageOptions(t).find((opt) => opt.value === langVal)?.label || t.optLangAuto
                const chatMaxVal = snapshot?.settings?.chatCardMaxItems ?? 5
                const chatMaxLabel = chatMaxVal <= 0 ? t.optUnlimited : String(chatMaxVal)
                const ignoredCount = snapshot?.settings?.extraExcludedGlobs?.length || 0
                const enabledList =
                  snapshot?.integration?.enabledAgents ?? snapshot?.integration?.installedAgents ?? []
                const enabledCount = AGENT_INTEGRATIONS.filter(
                  (a) => presentIntegrationIds.has(a.id) && enabledList.includes(a.id)
                ).length

                const renderSubHead = (title: string, extra?: ReactNode) =>
                  h(
                    'div',
                    { className: 'dr-subpage-head' },
                    h(
                      'div',
                      { className: 'dr-subpage-left' },
                      h(Button, {
                        label: t.back,
                        tooltip: t.back,
                        icon: ICON_ARROW_LEFT,
                        variant: 'ghost',
                        size: 'sm',
                        onClick: () => setSettingsPage(null)
                      }),
                      h(Text, { type: 'label', size: 'sm', weight: 'bold' }, title)
                    ),
                    extra || null
                  )

                if (settingsPage === null) {
                  const menuItems: Array<{
                    id: SettingsPage
                    icon: ReactNode
                    title: string
                    sub: string
                  }> = [
                    {
                      id: 'appearance',
                      icon: ICON_APPEARANCE,
                      title: t.secTheme,
                      sub: `${themeLabel} · ${cardSizeLabel} · ${langLabel}`
                    },
                    {
                      id: 'interaction',
                      icon: ICON_INTERACTION,
                      title: t.secOpening,
                      sub: filenameClickMode === 'orca' ? t.optOpenOrca : t.optOpenSystem
                    },
                    {
                      id: 'content',
                      icon: ICON_CONTENT,
                      title: t.secFiltering,
                      sub: `${t.lblChatCardMax} ${chatMaxLabel} · ${t.lblIgnoredFiles} ${ignoredCount}`
                    },
                    {
                      id: 'agents',
                      icon: ICON_AGENTS,
                      title: t.secIntegration,
                      sub: `${t.integrationEnabledChat} ${enabledCount}`
                    },
                    {
                      id: 'other',
                      icon: ICON_OTHER,
                      title: t.secOther,
                      sub: `${t.showGuideAgain}`
                    }
                  ]
                  return h(
                    'div',
                    { className: 'dr-settings-menu' },
                    ...menuItems.map((entry) =>
                      h(
                        'button',
                        {
                          key: entry.id,
                          type: 'button',
                          className: 'dr-settings-item',
                          onClick: () => setSettingsPage(entry.id)
                        },
                        h('span', { className: 'dr-settings-icon', 'aria-hidden': 'true' }, entry.icon),
                        h(
                          'span',
                          { className: 'dr-settings-text' },
                          h('span', { className: 'dr-settings-title' }, entry.title),
                          h('span', { className: 'dr-settings-sub' }, entry.sub)
                        ),
                        h('span', { className: 'dr-settings-chevron', 'aria-hidden': 'true' }, ICON_CHEVRON_RIGHT)
                      )
                    )
                  )
                }

                if (settingsPage === 'appearance') {
                  return h(
                    'div',
                    { className: 'dr-subpage' },
                    renderSubHead(t.secTheme),
                    h(
                      Card,
                      { variant: 'default', padding: 3 },
                      h(
                        VStack,
                        { gap: 3 },
                        h(Selector, {
                          label: t.lblThemeMode,
                          description: t.descThemeMode,
                          value: configuredThemeMode,
                          width: '100%',
                          size: 'sm',
                          options: buildThemeOptions(t),
                          onChange: async (val: string) => {
                            try {
                              const nextMode = (val === 'light' || val === 'dark' ? val : 'auto') as PluginThemeMode
                              await window.orca.plugin.request('deliverables.updateSettings', {
                                themeMode: nextMode
                              })
                              await refresh({ modeOverride: nextMode === 'auto' ? orcaThemeMode : nextMode })
                            } catch (err) {
                              notify(err instanceof Error ? err.message : t.actionFailed, 'error')
                            }
                          }
                        }),
                        h(Divider, {}),
                        h(Selector, {
                          label: t.lblCardSize,
                          description: t.descCardSize,
                          value: cardSize,
                          width: '100%',
                          size: 'sm',
                          options: buildCardSizeOptions(t),
                          onChange: async (val: string) => {
                            try {
                              const nextSize = (val === 'compact' || val === 'large' ? val : 'medium') as CardSize
                              await window.orca.plugin.request('deliverables.updateSettings', {
                                cardSize: nextSize
                              })
                              await refresh()
                            } catch (err) {
                              notify(err instanceof Error ? err.message : t.actionFailed, 'error')
                            }
                          }
                        }),
                        h(Divider, {}),
                        h(Selector, {
                          label: t.lblLanguage,
                          description: t.descLanguage,
                          value: langVal,
                          width: '100%',
                          size: 'sm',
                          options: buildLanguageOptions(t),
                          onChange: async (val: string) => {
                            try {
                              await window.orca.plugin.request('deliverables.updateSettings', {
                                language: val as PluginLanguage
                              })
                              await refresh()
                            } catch (err) {
                              notify(err instanceof Error ? err.message : t.actionFailed, 'error')
                            }
                          }
                        })
                      )
                    )
                  )
                }

                if (settingsPage === 'interaction') {
                  return h(
                    'div',
                    { className: 'dr-subpage' },
                    renderSubHead(t.secOpening),
                    h(
                      Card,
                      { variant: 'default', padding: 3 },
                      h(Selector, {
                        label: t.lblFilenameClick,
                        description: t.descFilenameClick,
                        value: filenameClickMode,
                        width: '100%',
                        size: 'sm',
                        options: [
                          { value: 'system', label: t.optOpenSystem },
                          { value: 'orca', label: t.optOpenOrca }
                        ],
                        onChange: async (val: string) => {
                          try {
                            await window.orca.plugin.request('deliverables.updateSettings', {
                              filenameClickMode: val as FilenameClickMode
                            })
                            await refresh()
                          } catch (err) {
                            notify(err instanceof Error ? err.message : t.actionFailed, 'error')
                          }
                        }
                      })
                    )
                  )
                }

                if (settingsPage === 'content') {
                  const chatMaxPresets = [3, 4, 5, 6, 8, 10]
                  const chatMaxOptions = [
                    ...(chatMaxVal > 0 && !chatMaxPresets.includes(chatMaxVal)
                      ? [...chatMaxPresets, chatMaxVal].sort((a, b) => a - b)
                      : chatMaxPresets
                    ).map((n) => ({ value: String(n), label: String(n) })),
                    { value: '0', label: t.optUnlimited }
                  ]
                  return h(
                    'div',
                    { className: 'dr-subpage' },
                    renderSubHead(t.secFiltering),
                    h(
                      Card,
                      { variant: 'default', padding: 3 },
                      h(
                        VStack,
                        { gap: 3 },
                        h(Switch, {
                          label: t.lblFilterProcess,
                          description: t.descFilterProcess,
                          labelPosition: 'start',
                          labelSpacing: 'spread',
                          width: '100%',
                          value: snapshot?.settings?.filterProcessDeliverables !== false,
                          onChange: async (checked: boolean) => {
                            try {
                              await window.orca.plugin.request('deliverables.updateSettings', {
                                filterProcessDeliverables: checked
                              })
                              await refresh()
                            } catch (err) {
                              notify(err instanceof Error ? err.message : t.actionFailed, 'error')
                            }
                          }
                        }),
                        h(Divider, {}),
                        h(Selector, {
                          label: t.lblChatCardMax,
                          description: t.descChatCardMax,
                          value: String(chatMaxVal),
                          width: '100%',
                          size: 'sm',
                          options: chatMaxOptions,
                          onChange: async (val: string) => {
                            const parsed = Number(val)
                            if (!Number.isFinite(parsed)) return
                            try {
                              await window.orca.plugin.request('deliverables.updateSettings', {
                                chatCardMaxItems: parsed
                              })
                              await refresh()
                            } catch (err) {
                              notify(err instanceof Error ? err.message : t.actionFailed, 'error')
                            }
                          }
                        }),
                        h(Divider, {}),
                        h(
                          VStack,
                          { gap: 2 },
                          h(
                            HStack,
                            { justify: 'between', align: 'center' },
                            h(Text, { type: 'label', size: 'sm' }, t.lblIgnoredFiles),
                            h(Badge, { variant: 'neutral', label: String(ignoredCount) })
                          ),
                          ignoredCount === 0
                            ? h(Text, { type: 'supporting', size: 'xsm', color: 'secondary' }, t.emptyIgnoredFiles)
                            : h(
                                'div',
                                { className: 'dr-ignored-list' },
                                ...(snapshot?.settings?.extraExcludedGlobs || []).map((pat) => {
                                  const info = formatIgnoredLabel(pat)
                                  return h(
                                    'div',
                                    { key: pat, className: 'dr-ignored-row' },
                                    h('span', { className: 'dr-ignored-path', title: info.title }, info.label),
                                    h(Button, {
                                      label: t.restoreIgnored,
                                      tooltip: t.restoreIgnored,
                                      variant: 'ghost',
                                      size: 'sm',
                                      onClick: () => void unignorePattern(pat)
                                    })
                                  )
                                })
                              )
                        )
                      )
                    )
                  )
                }

                if (settingsPage === 'agents') {
                  return h(
                    'div',
                    { className: 'dr-subpage' },
                    renderSubHead(
                      t.secIntegration,
                      h(Button, {
                        label: t.integrationInfoTitle,
                        tooltip: t.integrationInfoTitle,
                        icon: ICON_INFO,
                        isIconOnly: true,
                        variant: 'ghost',
                        size: 'sm',
                        'aria-expanded': integrationInfoOpen,
                        onClick: () => setIntegrationInfoOpen((prev) => !prev)
                      } as Parameters<typeof Button>[0])
                    ),
                    integrationInfoOpen
                      ? h(
                          Text,
                          { type: 'supporting', size: 'sm', color: 'secondary' },
                          t.descAgentIntegrations
                        )
                      : null,
                    h(
                      Card,
                      { variant: 'default', padding: 3 },
                      h(
                        VStack,
                        { gap: 3 },
                        ...CORE_INTEGRATIONS.map((agent) => renderIntegrationControl(agent, false)),
                        h(Divider, {}),
                        h(
                          HStack,
                          { justify: 'start', align: 'center', gap: 1 },
                          h(Button, {
                            label: experimentalAvailableCount > 0
                              ? `${t.experimentalIntegrations} (${experimentalAvailableCount}/${EXPERIMENTAL_INTEGRATIONS.length})`
                              : `${t.experimentalIntegrations} (${EXPERIMENTAL_INTEGRATIONS.length})`,
                            tooltip: t.experimentalHint,
                            icon: experimentalOpen ? ICON_CHEVRON_DOWN : ICON_CHEVRON_RIGHT,
                            variant: 'ghost',
                            size: 'sm',
                            'aria-expanded': experimentalOpen,
                            onClick: () => setExperimentalOpen((prev) => !prev)
                          } as Parameters<typeof Button>[0])
                        ),
                        experimentalOpen
                          ? h(
                              VStack,
                              { gap: 2 },
                              h(Text, { type: 'supporting', size: 'sm', color: 'secondary' }, t.experimentalHint),
                              ...EXPERIMENTAL_INTEGRATIONS.map((agent) => renderIntegrationControl(agent, true))
                            )
                          : null
                      )
                    )
                  )
                }

                return h(
                  'div',
                  { className: 'dr-subpage' },
                  renderSubHead(t.secOther),
                  h(
                    Card,
                    { variant: 'default', padding: 2 },
                    h(
                      HStack,
                      { justify: 'start' },
                      h(Button, {
                        label: t.showGuideAgain,
                        variant: 'ghost',
                        size: 'sm',
                        onClick: reopenGuide
                      })
                    )
                  )
                )
              })()
            )
      ),
      activeTab === 'settings'
        ? h(
            'footer',
            { className: 'dr-footer' },
            h(Button, {
              label: t.secAbout,
              tooltip: t.secAbout,
              icon: ICON_INFO,
              variant: 'ghost',
              size: 'sm',
              'aria-expanded': aboutOpen && !aboutClosing,
              onClick: openAbout
            } as Parameters<typeof Button>[0]),
            h(Text, { type: 'supporting', size: 'xsm', color: 'secondary' }, `v${PLUGIN_VERSION}`)
          )
        : null,
      h(
        'div',
        {
          ref: overlayRef,
          className: 'dr-loading-overlay',
          role: 'status',
          'aria-live': 'polite',
          'aria-hidden': isScanning ? 'false' : 'true'
        },
        h(
          'div',
          { className: 'dr-loading-box' },
          h('span', { className: 'dr-spinner dr-spinner-lg', 'aria-hidden': 'true' }),
          h(
            Text,
            { type: 'supporting', size: 'sm', color: 'secondary' },
            h('span', { ref: loadingTextRef, className: 'dr-loading-text' }, isSwitching ? t.switching : t.scanning)
          )
        )
      ),
      activeTab === 'settings' && aboutOpen
        ? h(
            'div',
            {
              className: `dr-about-page${aboutClosing ? ' dr-about-closing' : ''}`,
              role: 'dialog',
              'aria-modal': 'true',
              'aria-label': t.secAbout,
              onAnimationEnd: () => {
                if (aboutClosing) {
                  if (aboutCloseTimerRef.current) {
                    clearTimeout(aboutCloseTimerRef.current)
                    aboutCloseTimerRef.current = null
                  }
                  setAboutOpen(false)
                  setAboutClosing(false)
                }
              }
            },
            h(
              'header',
              { className: 'dr-about-head' },
              h(
                HStack,
                { justify: 'between', align: 'center', gap: 2 },
                h(Text, { type: 'large', weight: 'bold' }, t.secAbout),
                h(Button, {
                  label: t.aboutClose,
                  tooltip: t.aboutClose,
                  icon: ICON_CLOSE,
                  isIconOnly: true,
                  variant: 'ghost',
                  size: 'sm',
                  onClick: closeAbout
                })
              )
            ),
            h(
              'div',
              { className: 'dr-about-body' },
              h(
                'div',
                { className: 'dr-about-hero' },
                h(Text, { type: 'large', size: 'lg', weight: 'bold' }, 'Deliverables Radar'),
                h(Text, { type: 'body', size: 'sm', color: 'secondary' }, t.aboutSubtitle)
              ),
              h(
                'div',
                { className: 'dr-about-meta-list' },
                h(
                  'div',
                  { className: 'dr-about-meta-item' },
                  h(Text, { type: 'label', size: 'sm', color: 'secondary' }, t.lblAboutVersion),
                  h(Text, { type: 'body', size: 'sm', weight: 'medium' }, `v${PLUGIN_VERSION}`)
                ),
                h(
                  'div',
                  { className: 'dr-about-meta-item' },
                  h(Text, { type: 'label', size: 'sm', color: 'secondary' }, t.lblAboutAuthor),
                  h(Text, { type: 'body', size: 'sm' }, PLUGIN_AUTHOR)
                ),
                h(
                  'div',
                  { className: 'dr-about-meta-item' },
                  h(Text, { type: 'label', size: 'sm', color: 'secondary' }, t.lblAboutLicense),
                  h(Text, { type: 'body', size: 'sm' }, 'MIT')
                )
              ),
              h(
                'div',
                { className: 'dr-about-section' },
                h(Text, { type: 'label', size: 'sm', weight: 'bold' }, t.lblAboutSupported),
                h(
                  'div',
                  { className: 'dr-about-tier' },
                  h(
                    'div',
                    { className: 'dr-about-tier-head' },
                    h(Badge, { variant: 'blue', label: t.aboutCoreBadge })
                  ),
                  h(Text, { type: 'body', size: 'sm', weight: 'medium' }, t.aboutCoreAgents),
                  h(Text, { type: 'supporting', size: 'sm', color: 'secondary' }, t.aboutCoreDesc)
                ),
                h(
                  'div',
                  { className: 'dr-about-tier' },
                  h(
                    'div',
                    { className: 'dr-about-tier-head' },
                    h(Badge, { variant: 'neutral', label: t.aboutExpBadge })
                  ),
                  h(Text, { type: 'body', size: 'sm', weight: 'medium' }, t.aboutExpAgents),
                  h(Text, { type: 'supporting', size: 'sm', color: 'secondary' }, t.aboutExpDesc)
                ),
                h(
                  'div',
                  { className: 'dr-about-contrib' },
                  h(Text, { type: 'supporting', size: 'sm', color: 'secondary' }, t.aboutContribNote),
                  h(
                    HStack,
                    { justify: 'start' },
                    h(Citation, {
                      source: {
                        title: GITHUB_REPO_URL ? t.aboutGithub : t.aboutGithubPending,
                        url: GITHUB_REPO_URL || undefined,
                        icon: ICON_GITHUB
                      },
                      number: 1,
                      onClick: GITHUB_REPO_URL
                        ? (ev: { preventDefault?: () => void }) => {
                            ev.preventDefault?.()
                            void window.orca.shell?.openExternal(GITHUB_REPO_URL)
                          }
                        : undefined
                    })
                  )
                )
              ),
              h(
                'div',
                { className: 'dr-about-foot' },
                h(Text, { type: 'supporting', size: 'sm', color: 'secondary' }, t.aboutPrivacyNote)
              )
            )
          )
        : null,
      activeTooltip
        ? h(
            'div',
            {
              id: activeTooltip.id,
              role: 'tooltip',
              className: 'dr-tooltip',
              style: {
                top: `${activeTooltip.top}px`,
                left: `${activeTooltip.left}px`,
                maxWidth: `${activeTooltip.maxWidth}px`,
                transform: activeTooltip.above ? 'translateY(-100%)' : undefined
              },
              onMouseEnter: cancelHideTooltip,
              onMouseLeave: scheduleHideTooltip
            },
            activeTooltip.text
          )
        : null
    )
  )
}

const rootEl = document.getElementById('root')
if (rootEl) {
  createRoot(rootEl).render(h(App))
}
