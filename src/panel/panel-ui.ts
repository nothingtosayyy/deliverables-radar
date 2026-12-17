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
import type {
  DeliverablesSnapshot,
  DeliverableViewItem,
  FilenameClickMode,
  OpenMode,
  PluginLanguage
} from '../shared/protocol'

const GUIDE_STORAGE_KEY = 'firstUseGuideDismissed'
const NARROW_BREAKPOINT_PX = 330
const PLUGIN_VERSION = '0.1.32'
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
  { id: 'gemini', label: 'Gemini CLI', vendor: 'Google', tier: 'ready', chatSurface: true },
  { id: 'qoder-cn', label: 'Qoder CN', vendor: 'Alibaba', tier: 'ready', chatSurface: true },
  { id: 'codebuddy', label: 'CodeBuddy', vendor: 'Tencent', tier: 'ready', chatSurface: true },
  { id: 'opencode', label: 'OpenCode', vendor: 'OpenCode', tier: 'ready', chatSurface: true },
  { id: 'opencode2', label: 'OpenCode 2', vendor: 'OpenCode', tier: 'ready', chatSurface: true },
  { id: 'zcode', label: 'ZCode', vendor: 'Z.ai', tier: 'ready', chatSurface: false },
  { id: 'pi', label: 'Pi', vendor: 'Pi', tier: 'ready', chatSurface: true },
  { id: 'omp', label: 'OMP', vendor: 'Pi', tier: 'ready', chatSurface: true },
  { id: 'prime-agent', label: 'Prime Agent', vendor: 'Pi', tier: 'ready', chatSurface: false },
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
  { tag: 'rect', attrs: { x: '3', y: '3', width: '18', height: '18', rx: '2' } },
  { tag: 'line', attrs: { x1: '9', y1: '3', x2: '9', y2: '21' } }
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

const I18N = {
  'zh-CN': {
    title: '交付物',
    tabFiles: '文件',
    tabSettings: '设置',
    refresh: '刷新',
    locateBtn: '定位',
    locateTip: '从剪贴板或当前轮次自动定位并高亮交付物',
    collapseTip: '折叠分类',
    expandTip: '展开分类',
    scanning: '正在扫描...',
    switching: '正在切换会话...',
    searchLabel: '搜索文件',
    searchPlaceholder: '搜索或粘贴路径快速定位...',
    currentSectionTitle: '当前轮次交付物',
    recentSectionTitle: '最近轮次交付物',
    historySectionTitle: '历史交付物',
    otherSectionTitle: '其他文件',
    openInOrca: 'Orca内打开',
    openInDefault: '默认应用打开',
    revealFolder: '打开文件夹',
    openingAction: '正在打开...',
    copyPath: '复制路径',
    guideTitle: '首次使用提示',
    guideDescSystem: '点击文件名称会用系统默认应用打开；点击「Orca内打开」可在右侧编辑器查看（可在「设置」互换）。点击聊天卡片后按工具栏「定位」即可高亮对应文件。',
    guideDescOrca: '点击文件名称会在 Orca 内打开；点击「默认应用打开」可用外部程序打开（可在「设置」互换）。点击聊天卡片后按工具栏「定位」即可高亮对应文件。',
    guideDismiss: '知道了',
    openedOrca: (name: string) => `已在 Orca 内打开：${name}`,
    openedSystem: (name: string) => `已用默认应用打开：${name}`,
    revealed: (name: string) => `已在文件夹中定位：${name}`,
    copied: (name: string) => `已复制路径：${name}`,
    copyFailed: '复制路径失败',
    locatedToast: (name: string) => `已高亮定位：${name}`,
    locateNotFound: '未在当前交付物列表中匹配到剪贴板文件',
    scanTimeout: '扫描超时，右栏可能不是最新结果，请点击重试。',
    scanFailed: (msg: string) => `扫描失败：${msg}`,
    pollTimeout: '会话状态检测超时，切换会话可能延迟刷新。',
    retry: '重试',
    refreshedToast: (n: number) => (n > 0 ? `交付物已更新（当前轮次 ${n} 项）` : '交付物已刷新'),
    currentEmptyHint: '当前轮次尚未产出新的交付物。',
    emptyTitle: '暂无交付物',
    emptyPure: '确认交付的文档、表格、网页或主成果会在对话完成后自动显示在这里。',
    justNow: '刚刚',
    minsAgo: (m: number) => `${m} 分钟前`,
    hoursAgo: (h: number) => `${h} 小时前`,
    daysAgo: (d: number) => `${d} 天前`,
    secOpening: '打开方式',
    secFiltering: '显示过滤',
    secIntegration: 'Agent 支持',
    secLanguage: '语言',
    secOther: '其他',
    secAbout: '关于',
    aboutSubtitle: '按真实对话轮次自动归集、排序并呈现交付成果，过滤过程脚本与临时文件，让每次对话的产出清晰可查。',
    lblAboutAuthor: '作者',
    lblAboutVersion: '版本',
    lblAboutLicense: '开源协议',
    lblAboutSupported: '支持范围',
    aboutCoreBadge: '完整支持',
    aboutCoreAgents: 'Antigravity（Chat + 右侧栏）、Qoder CLI（终端 + 右侧栏）',
    aboutCoreDesc: '完整支持会话轮次解析与右侧栏交付物归集；在支持 Orca Chat 模式的工具中同时提供回复末尾卡片。',
    aboutExpBadge: '实验性支持（Beta）',
    aboutExpAgents: 'Claude Code、Codex、Gemini CLI、Qoder CN、CodeBuddy、OpenCode、OpenCode 2、Pi、OMP、Copilot、Grok（Chat + 右侧栏）；ZCode、Prime Agent（终端 + 右侧栏）',
    aboutExpDesc: '在「设置 → Agent 支持」中通过唯一总开关控制每个工具的全部功能；关闭后，该工具会话窗口内的右侧栏将同步停用。',
    aboutPrivacyNote: '纯本地运行，不上传对话内容或工作区文件，不发起额外网络请求。',
    aboutGithub: 'GitHub 仓库',
    aboutGithubPending: 'GitHub 仓库（待发布）',
    aboutClose: '关闭',
    lblFilenameClick: '点击文件名称时',
    descFilenameClick: '切换点击文件名时的打开方式；卡片动作按钮会自动切换为另一种打开方式。',
    optOpenSystem: '用默认应用打开',
    optOpenOrca: 'Orca内打开',
    lblFilterProcess: '过滤过程交付物',
    descFilterProcess: '默认开启，隐藏过程脚本、内部源码模块、辅助图片等非正式交付物；关闭后一并显示。',
    lblLanguage: '插件语言',
    descLanguage: '切换本面板与状态栏的显示语言。',
    optLangAuto: '跟随 Orca',
    optLangZh: '简体中文',
    optLangEn: 'English',
    descAgentIntegrations: '每个 Agent 的总开关控制该工具在本插件中的全部功能：开启后提供右侧栏交付物归集、轮次解析，并在支持 Orca Chat 模式的工具中自动配置回复末尾卡片；关闭后在该 Agent 会话窗口中右侧栏将停用，同时清理插件本地配置（写前自动备份 *.bak-deliverables，路径详见 README）。',
    integrationNoAvailable: '未检测到可用的核心 Agent。',
    experimentalIntegrations: '实验性支持',
    experimentalHint: '以下工具处于实验性支持（Beta）阶段，仅对当前 Orca 环境中已安装并启用的工具开放开关；其中 ZCode、Prime Agent 在 Orca 中仅支持终端模式（提供右侧栏归集，不含 Chat 卡片）。',
    integrationUnavailableBadge: '未安装或未启用',
    integrationInfoTitle: '功能开关说明',
    integrationEnabledChat: '已启用（右侧栏 + Chat 卡片）',
    integrationEnabledSidebar: '已启用（右侧栏 + 轮次解析）',
    integrationDisabled: '已关闭（该会话下右侧栏不可用）',
    integrationAbsent: '未检测到本机配置',
    integrationOn: (name: string) => `已开启 ${name} 功能`,
    integrationOff: (name: string) => `已关闭 ${name} 功能`,
    disabledAgentTitle: (name: string) => `${name} 功能已关闭`,
    disabledAgentDesc: (name: string) => `当前会话所属的 ${name} 已在插件设置中关闭；开启后将恢复右侧栏交付物归集与会话联动功能。`,
    enableAgentBtn: (name: string) => `开启 ${name} 功能`,
    hookOn: '已开启对话末尾自动生成卡片',
    hookOff: '已关闭对话末尾自动生成卡片',
    showGuideAgain: '重新显示首次使用提示',
    roleMap: {
      doc: '文档',
      note: '文档',
      sheet: '表格',
      visual: '网页',
      image: '图片',
      code: '代码',
      data: '数据',
      process: '脚本',
      archived: '旧版',
      file: '文件'
    } as Record<string, string>
  },
  en: {
    title: 'Deliverables',
    tabFiles: 'Files',
    tabSettings: 'Settings',
    refresh: 'Refresh',
    locateBtn: 'Locate',
    locateTip: 'Locate and highlight matching deliverable from clipboard or current turn',
    collapseTip: 'Collapse section',
    expandTip: 'Expand section',
    scanning: 'Scanning...',
    switching: 'Switching session...',
    searchLabel: 'Search files',
    searchPlaceholder: 'Filter or paste path to locate...',
    currentSectionTitle: 'Current Turn',
    recentSectionTitle: 'Recent Deliverables',
    historySectionTitle: 'History',
    otherSectionTitle: 'Other Files',
    openInOrca: 'Open in Orca',
    openInDefault: 'Default App',
    revealFolder: 'Show in Folder',
    openingAction: 'Opening...',
    copyPath: 'Copy Path',
    guideTitle: 'Quick Tip',
    guideDescSystem: 'Clicking a filename opens it with your default app. Use "Open in Orca" for the editor tab (customizable in Settings). Click "Locate" after clicking a chat card to highlight it.',
    guideDescOrca: 'Clicking a filename opens it inside Orca. Use "Default App" to launch externally (customizable in Settings). Click "Locate" after clicking a chat card to highlight it.',
    guideDismiss: 'Got it',
    openedOrca: (name: string) => `Opened in Orca: ${name}`,
    openedSystem: (name: string) => `Opened with default app: ${name}`,
    revealed: (name: string) => `Revealed in folder: ${name}`,
    copied: (name: string) => `Copied path: ${name}`,
    copyFailed: 'Failed to copy path',
    locatedToast: (name: string) => `Highlighted: ${name}`,
    locateNotFound: 'No deliverable matched the clipboard path',
    scanTimeout: 'Scan timed out. The sidebar may be stale — click Retry.',
    scanFailed: (msg: string) => `Scan failed: ${msg}`,
    pollTimeout: 'Session state check timed out. Switching sessions may refresh late.',
    retry: 'Retry',
    refreshedToast: (n: number) => (n > 0 ? `Deliverables updated (${n} in current turn)` : 'Deliverables refreshed'),
    currentEmptyHint: 'No new deliverables confirmed in this turn yet.',
    emptyTitle: 'No deliverables yet',
    emptyPure: 'Confirmed docs, sheets, web previews, and deliverables appear here after each turn.',
    justNow: 'just now',
    minsAgo: (m: number) => `${m}m ago`,
    hoursAgo: (h: number) => `${h}h ago`,
    daysAgo: (d: number) => `${d}d ago`,
    secOpening: 'Opening Behavior',
    secFiltering: 'Display & Filtering',
    secIntegration: 'Agent Support',
    secLanguage: 'Language',
    secOther: 'Other',
    secAbout: 'About',
    aboutSubtitle: 'Automatically collects, ranks, and presents real deliverables by conversation turn while filtering out temporary scripts and build noise.',
    lblAboutAuthor: 'Author',
    lblAboutVersion: 'Version',
    lblAboutLicense: 'License',
    lblAboutSupported: 'Compatibility',
    aboutCoreBadge: 'Core Support',
    aboutCoreAgents: 'Antigravity (Chat + Sidebar), Qoder CLI (Terminal + Sidebar)',
    aboutCoreDesc: 'Full turn-level transcript parsing and sidebar deliverable tracking, plus end-of-reply cards on Orca Chat-capable agents.',
    aboutExpBadge: 'Experimental (Beta)',
    aboutExpAgents: 'Claude Code, Codex, Gemini CLI, Qoder CN, CodeBuddy, OpenCode, OpenCode 2, Pi, OMP, Copilot, Grok (Chat + Sidebar); ZCode, Prime Agent (Terminal + Sidebar)',
    aboutExpDesc: 'Each agent is controlled by a single master switch under Settings → Agent Support; disabling turns off the sidebar in that agent\'s sessions.',
    aboutPrivacyNote: 'Runs 100% locally with no external network requests or workspace uploads.',
    aboutGithub: 'GitHub Repository',
    aboutGithubPending: 'GitHub repository (coming soon)',
    aboutClose: 'Close',
    lblFilenameClick: 'Clicking a filename',
    descFilenameClick: 'Choose what happens when clicking a filename; the card action button switches to the complementary option.',
    optOpenSystem: 'Open with default app',
    optOpenOrca: 'Open in Orca',
    lblFilterProcess: 'Filter process files',
    descFilterProcess: 'On by default: hides process scripts, internal source modules and supporting images. Turn off to show them.',
    lblLanguage: 'Language',
    descLanguage: 'Choose the display language for this panel and status bar.',
    optLangAuto: 'Follow Orca',
    optLangZh: '简体中文',
    optLangEn: 'English',
    descAgentIntegrations: 'Each master switch controls all plugin features for that agent: enabling provides sidebar tracking, turn parsing, and chat-end cards for Orca Chat-capable agents; disabling makes the sidebar unavailable in that agent\'s sessions and cleans up plugin config entries (*.bak-deliverables backup; paths in README).',
    integrationNoAvailable: 'No available core agents detected.',
    experimentalIntegrations: 'Experimental support',
    experimentalHint: 'Experimental agents are in Beta and switches appear only when active in Orca. ZCode and Prime Agent run in terminal mode only in Orca (sidebar tracking without Chat cards).',
    integrationUnavailableBadge: 'Not installed',
    integrationInfoTitle: 'Agent control details',
    integrationEnabledChat: 'Enabled (sidebar + Chat cards)',
    integrationEnabledSidebar: 'Enabled (sidebar + turn parsing)',
    integrationDisabled: 'Disabled (sidebar unavailable in sessions)',
    integrationAbsent: 'Local config not detected',
    integrationOn: (name: string) => `Enabled ${name}`,
    integrationOff: (name: string) => `Disabled ${name}`,
    disabledAgentTitle: (name: string) => `${name} is disabled`,
    disabledAgentDesc: (name: string) => `Deliverables Radar is turned off for ${name}. Enable it to restore sidebar tracking and session features.`,
    enableAgentBtn: (name: string) => `Enable ${name}`,
    hookOn: 'Chat-end auto cards enabled',
    hookOff: 'Chat-end auto cards disabled',
    showGuideAgain: 'Show quick tip again',
    roleMap: {
      doc: 'Doc',
      note: 'Doc',
      sheet: 'Sheet',
      visual: 'Web',
      image: 'Image',
      code: 'Code',
      data: 'Data',
      process: 'Script',
      archived: 'Old',
      file: 'File'
    } as Record<string, string>
  }
}

type LangStrings = (typeof I18N)['zh-CN']

function resolveLang(setting: PluginLanguage | undefined): 'zh-CN' | 'en' {
  if (setting === 'zh-CN' || setting === 'en') return setting
  const loc = (window.orca?.locale || navigator.language || 'zh-CN').toLowerCase()
  return loc.startsWith('zh') ? 'zh-CN' : 'en'
}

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
  const [themeMode, setThemeMode] = useState<'light' | 'dark'>(getOrcaThemeMode)
  const [activeTab, setActiveTab] = useState<string>('files')
  const [query, setQuery] = useState<string>('')
  const [guideDismissed, setGuideDismissed] = useState<boolean>(true)
  const [toast, setToast] = useState<{ text: string; status: 'success' | 'info' | 'error' } | null>(null)
  const [isNarrow, setIsNarrow] = useState<boolean>(() => window.innerWidth <= NARROW_BREAKPOINT_PX)
  const [busyAction, setBusyAction] = useState<{ absPath: string; mode: OpenMode } | null>(null)
  const [locatedPaths, setLocatedPaths] = useState<string[]>([])
  const [currentCollapsed, setCurrentCollapsed] = useState<boolean>(false)
  const [historyCollapsed, setHistoryCollapsed] = useState<boolean>(true)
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
  const sessionSigRef = useRef<string | null>(null)
  const activeWorkspaceIdRef = useRef<string | null>(null)
  const workspaceInitRef = useRef<boolean>(false)
  const pollEpochRef = useRef<number>(0)
  const aboutCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const openAbout = useCallback(() => {
    if (aboutCloseTimerRef.current) {
      clearTimeout(aboutCloseTimerRef.current)
      aboutCloseTimerRef.current = null
    }
    setAboutClosing(false)
    setAboutOpen(true)
  }, [])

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
    return () => {
      if (aboutCloseTimerRef.current) clearTimeout(aboutCloseTimerRef.current)
    }
  }, [])

  const t = useMemo(() => I18N[resolveLang(snapshot?.settings?.language)], [snapshot?.settings?.language])
  const tRef = useRef<LangStrings>(t)
  tRef.current = t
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
            theme: opts.modeOverride || getOrcaThemeMode(),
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
      applyIncomingSnapshot(raw as DeliverablesSnapshot, false)
    })
    const d2 = window.orca.on('theme', (payload) => {
      const nextMode = payload?.colorScheme === 'dark' ? 'dark' : 'light'
      setThemeMode(nextMode)
      void refresh({ modeOverride: nextMode })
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
        }) as Promise<{ ok: boolean; openedWith: string; message?: string }>,
        waitMs(mode === 'reveal' ? 450 : 240)
      ])

      if (!res.ok) {
        notify(res.message || item.name, 'error')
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
      if (!snapshot) return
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
  }, [notify, snapshot, t, triggerLocatePulse])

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
      h(
        Card,
        { variant: 'transparent', padding: 3 },
        h(
          VStack,
          { gap: 2 },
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
                h(Text, { type: 'supporting', size: 'sm', color: 'secondary' }, item.summary)
              ),
              h(
                'div',
                { className: 'dr-meta-line' },
                sectionKind === 'other' ? h(Badge, { variant: 'neutral', label: roleText }) : null,
                h('span', { className: 'dr-relpath', title: item.relPath }, item.relPath),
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
            h(Button, {
              label: isRevealing ? t.openingAction : t.revealFolder,
              tooltip: t.revealFolder,
              icon: ICON_FOLDER,
              isIconOnly: isNarrow,
              isLoading: isRevealing,
              variant: 'secondary',
              size: 'sm',
              onClick: () => void openItem(item, 'reveal')
            }),
            h(Button, {
              label: t.copyPath,
              tooltip: t.copyPath,
              icon: ICON_COPY,
              isIconOnly: isNarrow,
              variant: 'ghost',
              size: 'sm',
              onClick: () => void copyItemPath(item)
            })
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
        const res = (await window.orca.plugin.request(
          'deliverables.toggleAgentIntegration',
          { agentId: agent.id, enable: checked }
        )) as { ok: boolean; error?: string }
        if (res.ok) {
          notify(checked ? t.integrationOn(agent.label) : t.integrationOff(agent.label))
          await refresh()
        } else {
          notify(res.error || 'Failed', 'error')
        }
      }
    })
  }

  const hasAnyDeliverables =
    currentItems.length > 0 || historyItems.length > 0 || others.length > 0

  return h(
    Theme,
    { theme: neutralTheme, mode: themeMode },
    h(
      'div',
      {
        className: `dr-shell${isScanning ? ' dr-loading-active' : ''}${isSwitching ? ' dr-switching-active' : ''}`,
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
            h(
              HStack,
              { gap: 2, align: 'center' },
              h(Text, { type: 'large', weight: 'bold' }, t.title),
              snapshot && snapshot.deliverables.length + snapshot.historyDeliverables.length > 0
                ? h(Badge, {
                    variant: 'blue',
                    label: String(snapshot.deliverables.length + snapshot.historyDeliverables.length)
                  })
                : null
            ),
            h(
              Text,
              { type: 'supporting', size: 'xsm', color: 'secondary', maxLines: 1 },
              snapshot ? snapshot.workspaceName : t.scanning
            )
          ),
          h(
            HStack,
            { gap: 1, align: 'center' },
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
              setActiveTab(value)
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
                            const disabled = snapshot.disabledAgent!
                            const res = (await window.orca.plugin.request(
                              'deliverables.toggleAgentIntegration',
                              { agentId: disabled.id, enable: true }
                            )) as { ok: boolean; error?: string }
                            if (res.ok) {
                              notify(t.integrationOn(disabled.label))
                              await refresh()
                            } else {
                              notify(res.error || 'Failed', 'error')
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
                                label: historyCollapsed ? t.expandTip : t.collapseTip,
                                tooltip: historyCollapsed ? t.expandTip : t.collapseTip,
                                icon: historyCollapsed ? ICON_CHEVRON_RIGHT : ICON_CHEVRON_DOWN,
                                isIconOnly: true,
                                variant: 'ghost',
                                size: 'sm',
                                'aria-expanded': !historyCollapsed,
                                onClick: () => setHistoryCollapsed((prev) => !prev)
                              } as Parameters<typeof Button>[0])
                            ),
                            ...(historyCollapsed ? [] : olderHistoryItems.map((item) => renderFileCard(item, 'history')))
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
              h(
                VStack,
                { gap: 3 },
                h(
                  'div',
                  { className: 'dr-sec-title' },
                  h(Text, { type: 'label', size: 'sm', color: 'secondary', weight: 'bold' }, t.secOpening)
                ),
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
                      await window.orca.plugin.request('deliverables.updateSettings', {
                        filenameClickMode: val as FilenameClickMode
                      })
                      await refresh()
                    }
                  })
                ),
                h(
                  'div',
                  { className: 'dr-sec-title' },
                  h(Text, { type: 'label', size: 'sm', color: 'secondary', weight: 'bold' }, t.secFiltering)
                ),
                h(
                  Card,
                  { variant: 'default', padding: 3 },
                  h(Switch, {
                    label: t.lblFilterProcess,
                    description: t.descFilterProcess,
                    labelPosition: 'start',
                    labelSpacing: 'spread',
                    width: '100%',
                    value: snapshot?.settings?.filterProcessDeliverables !== false,
                    onChange: async (checked: boolean) => {
                      await window.orca.plugin.request('deliverables.updateSettings', {
                        filterProcessDeliverables: checked
                      })
                      await refresh()
                    }
                  })
                ),
                h(
                  'div',
                  { className: 'dr-sec-title dr-sec-title-row' },
                  h(Text, { type: 'label', size: 'sm', color: 'secondary', weight: 'bold' }, t.secIntegration),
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
                ),
                h(
                  'div',
                  { className: 'dr-sec-title' },
                  h(Text, { type: 'label', size: 'sm', color: 'secondary', weight: 'bold' }, t.secLanguage)
                ),
                h(
                  Card,
                  { variant: 'default', padding: 3 },
                  h(Selector, {
                    label: t.lblLanguage,
                    description: t.descLanguage,
                    value: snapshot?.settings?.language || 'auto',
                    width: '100%',
                    size: 'sm',
                    options: [
                      { value: 'auto', label: t.optLangAuto },
                      { value: 'zh-CN', label: t.optLangZh },
                      { value: 'en', label: t.optLangEn }
                    ],
                    onChange: async (val: string) => {
                      await window.orca.plugin.request('deliverables.updateSettings', {
                        language: val as PluginLanguage
                      })
                      await refresh()
                    }
                  })
                ),
                h(
                  'div',
                  { className: 'dr-sec-title' },
                  h(Text, { type: 'label', size: 'sm', color: 'secondary', weight: 'bold' }, t.secOther)
                ),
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
                    h(Badge, { variant: 'blue', label: t.aboutCoreBadge }),
                    h(Text, { type: 'body', size: 'sm', weight: 'medium' }, t.aboutCoreAgents)
                  ),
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
                  h(Text, { type: 'body', size: 'sm' }, t.aboutExpAgents),
                  h(Text, { type: 'supporting', size: 'sm', color: 'secondary' }, t.aboutExpDesc)
                )
              ),
              h(
                'div',
                { className: 'dr-about-foot' },
                h(Text, { type: 'supporting', size: 'sm', color: 'secondary' }, t.aboutPrivacyNote),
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
            )
          )
        : null
    )
  )
}

const rootEl = document.getElementById('root')
if (rootEl) {
  createRoot(rootEl).render(h(App))
}
