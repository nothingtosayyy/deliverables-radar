import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function getTypeColor(ext) {
  const e = (ext || '').toLowerCase()
  if (e === '.docx' || e === '.doc') return '#2B579A'
  if (e === '.pdf') return '#DC2626'
  if (e === '.xlsx' || e === '.xlsm' || e === '.xls' || e === '.csv') return '#15803D'
  if (e === '.pptx' || e === '.ppt') return '#D97706'
  if (e === '.html' || e === '.htm') return '#E34F26'
  if (['.png', '.jpg', '.jpeg', '.webp', '.svg'].includes(e)) return '#16A34A'
  if (e === '.md') return '#0284C7'
  return '#4B5563'
}

function renderIconSvg(ext) {
  const color = getTypeColor(ext)
  const e = (ext || '').toLowerCase()
  if (['.png', '.jpg', '.jpeg', '.webp'].includes(e)) {
    return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><rect x="3" y="4" width="18" height="16" rx="2.5" fill="${color}" fill-opacity="0.14" stroke="${color}" stroke-width="1.8"/><circle cx="8.5" cy="9.5" r="1.5" fill="${color}"/><path d="M21 15l-5-4.5L5 20" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`
  }
  if (e === '.html' || e === '.htm') {
    return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M4 3l1.6 17.5L12 22l6.4-1.5L20 3H4z" fill="${color}" fill-opacity="0.14" stroke="${color}" stroke-width="1.8"/><path d="M8 8h8l-.5 5.5L12 15l-3.5-1.5" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`
  }
  return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" fill="${color}" fill-opacity="0.14" stroke="${color}" stroke-width="1.8"/><path d="M14 2v6h6" stroke="${color}" stroke-width="1.8"/><path d="M8 13h8M8 17h5" stroke="${color}" stroke-width="1.8" stroke-linecap="round"/></svg>`
}

const COPY_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`

const CARD_I18N = {
  'zh-CN': {
    title: '本次交付物',
    count: (n) => `${n} 项`,
    copyPath: '复制路径',
    copied: '已复制',
    copiedToast: '已复制文件路径',
    locateToast: (name) => `已复制「${name}」路径；点击右侧「交付物」栏的「定位」按钮即可动画高亮并打开`,
    collapse: '折叠',
    expand: '展开',
    folded: (n) => `▸ 已折叠 ${n} 项过程文件`,
    overflowFold: (n) => `▸ 展开其余 ${n} 项交付物`,
    empty: '本次未检测到用户交付文件',
    markdownTitle: '**本次交付物清单**',
    markdownFiltered: (n) => `- _已自动过滤 ${n} 项过程脚本/临时文件_`
  },
  'zh-TW': {
    title: '本次交付物',
    count: (n) => `${n} 項`,
    copyPath: '複製路徑',
    copied: '已複製',
    copiedToast: '已複製檔案路徑',
    locateToast: (name) => `已複製「${name}」路徑；點擊右側「交付物」欄的「定位」按鈕即可高亮並開啟`,
    collapse: '摺疊',
    expand: '展開',
    folded: (n) => `▸ 已摺疊 ${n} 項過程檔案`,
    overflowFold: (n) => `▸ 展開其餘 ${n} 項交付物`,
    empty: '本次未偵測到使用者交付檔案',
    markdownTitle: '**本次交付物清單**',
    markdownFiltered: (n) => `- _已自動過濾 ${n} 項過程腳本/暫存檔案_`
  },
  en: {
    title: 'Deliverables',
    count: (n) => `${n} ${n === 1 ? 'item' : 'items'}`,
    copyPath: 'Copy Path',
    copied: 'Copied',
    copiedToast: 'File path copied',
    locateToast: (name) => `Copied path for "${name}". Click "Locate" in the Deliverables sidebar to highlight it.`,
    collapse: 'Collapse',
    expand: 'Expand',
    folded: (n) => `▸ Folded ${n} process ${n === 1 ? 'file' : 'files'}`,
    overflowFold: (n) => `▸ Show ${n} more ${n === 1 ? 'deliverable' : 'deliverables'}`,
    empty: 'No user deliverables detected in this turn',
    markdownTitle: '**Deliverables Summary**',
    markdownFiltered: (n) => `- _Filtered ${n} process scripts / temporary files_`
  },
  ja: {
    title: '今回の成果物',
    count: (n) => `${n} 件`,
    copyPath: 'パスをコピー',
    copied: 'コピー済み',
    copiedToast: 'ファイルパスをコピーしました',
    locateToast: (name) => `「${name}」のパスをコピーしました。右側の「成果物」パネルの「強調表示」で移動できます。`,
    collapse: '折りたたむ',
    expand: '展開',
    folded: (n) => `▸ 中間ファイル ${n} 件を折りたたみ`,
    overflowFold: (n) => `▸ 残り ${n} 件の成果物を表示`,
    empty: 'このターンでは成果物が検出されませんでした',
    markdownTitle: '**成果物一覧**',
    markdownFiltered: (n) => `- _中間スクリプト・一時ファイル ${n} 件を除外しました_`
  },
  ko: {
    title: '이번 턴 산출물',
    count: (n) => `${n}개`,
    copyPath: '경로 복사',
    copied: '복사됨',
    copiedToast: '파일 경로가 복사되었습니다',
    locateToast: (name) => `"${name}" 경로를 복사했습니다. 오른쪽 "산출물" 패널에서 "찾기"를 눌러 강조할 수 있습니다.`,
    collapse: '접기',
    expand: '펼치기',
    folded: (n) => `▸ 임시 과정 파일 ${n}개 접힘`,
    overflowFold: (n) => `▸ 나머지 산출물 ${n}개 보기`,
    empty: '이번 턴에 감지된 사용자 산출물이 없습니다',
    markdownTitle: '**산출물 요약**',
    markdownFiltered: (n) => `- _임시 스크립트/과정 파일 ${n}개 제외됨_`
  },
  fr: {
    title: 'Livrables du tour',
    count: (n) => `${n} ${n === 1 ? 'élément' : 'éléments'}`,
    copyPath: 'Copier',
    copied: 'Copié',
    copiedToast: 'Chemin copié',
    locateToast: (name) => `Chemin de « ${name} » copié. Cliquez sur « Localiser » dans le panneau Livrables.`,
    collapse: 'Réduire',
    expand: 'Développer',
    folded: (n) => `▸ ${n} ${n === 1 ? 'fichier technique masqué' : 'fichiers techniques masqués'}`,
    overflowFold: (n) => `▸ Afficher ${n} ${n === 1 ? 'autre livrable' : 'autres livrables'}`,
    empty: 'Aucun livrable utilisateur détecté pour ce tour',
    markdownTitle: '**Résumé des livrables**',
    markdownFiltered: (n) => `- _${n} scripts ou fichiers temporaires filtrés_`
  },
  de: {
    title: 'Ergebnisse',
    count: (n) => `${n} ${n === 1 ? 'Datei' : 'Dateien'}`,
    copyPath: 'Pfad kopieren',
    copied: 'Kopiert',
    copiedToast: 'Dateipfad kopiert',
    locateToast: (name) => `Pfad für „${name}“ kopiert. In der Seitenleiste auf „Finden“ klicken.`,
    collapse: 'Einklappen',
    expand: 'Ausklappen',
    folded: (n) => `▸ ${n} ${n === 1 ? 'Hilfsdatei eingeklappt' : 'Hilfsdateien eingeklappt'}`,
    overflowFold: (n) => `▸ ${n} ${n === 1 ? 'weiteres Ergebnis' : 'weitere Ergebnisse'} anzeigen`,
    empty: 'Keine Ergebnisse in dieser Runde erkannt',
    markdownTitle: '**Ergebnisübersicht**',
    markdownFiltered: (n) => `- _${n} Hilfsskripte / temporäre Dateien ausgeblendet_`
  },
  es: {
    title: 'Entregables',
    count: (n) => `${n} ${n === 1 ? 'archivo' : 'archivos'}`,
    copyPath: 'Copiar ruta',
    copied: 'Copiado',
    copiedToast: 'Ruta copiada',
    locateToast: (name) => `Ruta de «${name}» copiada. Pulsa «Ubicar» en el panel Entregables para resaltarlo.`,
    collapse: 'Contraer',
    expand: 'Expandir',
    folded: (n) => `▸ ${n} ${n === 1 ? 'archivo de proceso contraído' : 'archivos de proceso contraídos'}`,
    overflowFold: (n) => `▸ Mostrar ${n} ${n === 1 ? 'entregable más' : 'entregables más'}`,
    empty: 'No se detectaron entregables en este turno',
    markdownTitle: '**Resumen de entregables**',
    markdownFiltered: (n) => `- _Se filtraron ${n} scripts o archivos temporales_`
  }
}

const SUPPRESSED_REASON_I18N = {
  'Bot 内部配置或记忆日志': {
    'zh-TW': 'Bot 內部設定或記憶日誌',
    en: 'Bot config or journal',
    ja: 'Bot 内部設定・ログ',
    ko: 'Bot 내부 설정/로그',
    fr: 'Config ou journal Bot',
    de: 'Bot-Konfig oder Protokoll',
    es: 'Configuración o diario Bot'
  },
  '模板/草稿中间文件': {
    'zh-TW': '範本/草稿中間檔',
    en: 'Template / draft file',
    ja: 'テンプレート・下書き',
    ko: '템플릿/초안 파일',
    fr: 'Modèle / brouillon',
    de: 'Vorlage / Entwurf',
    es: 'Plantilla / borrador'
  },
  '位于过程脚本/临时目录': {
    'zh-TW': '位於過程腳本/暫存目錄',
    en: 'In helper / temp folder',
    ja: 'スクリプト・一時フォルダ内',
    ko: '보조/임시 폴더 내 파일',
    fr: 'Dossier script / temporaire',
    de: 'Im Hilfs-/Temp-Ordner',
    es: 'En carpeta temporal / scripts'
  },
  '构建/校验类过程脚本': {
    'zh-TW': '建置/校驗類過程腳本',
    en: 'Build / check script',
    ja: 'ビルド・検証スクリプト',
    ko: '빌드/검증 스크립트',
    fr: 'Script de build / vérif.',
    de: 'Build-/Prüfskript',
    es: 'Script de build / validación'
  },
  '运行日志文件': {
    'zh-TW': '執行日誌檔',
    en: 'Runtime log file',
    ja: '実行ログファイル',
    ko: '실행 로그 파일',
    fr: 'Fichier journal',
    de: 'Protokolldatei',
    es: 'Archivo de registro'
  },
  '辅助生成/处理脚本': {
    'zh-TW': '輔助產生/處理腳本',
    en: 'Helper script',
    ja: '補助スクリプト',
    ko: '보조 스크립트',
    fr: 'Script utilitaire',
    de: 'Hilfsskript',
    es: 'Script auxiliar'
  },
  '辅助脚本文件': {
    'zh-TW': '輔助腳本檔',
    en: 'Helper script',
    ja: '補助スクリプト',
    ko: '보조 스크립트',
    fr: 'Script utilitaire',
    de: 'Hilfsskript',
    es: 'Script auxiliar'
  },
  '中间结构化 XML 文件': {
    'zh-TW': '中間結構化 XML 檔',
    en: 'Intermediate XML',
    ja: '中間 XML ファイル',
    ko: '중간 XML 파일',
    fr: 'XML intermédiaire',
    de: 'Zwischen-XML',
    es: 'XML intermedio'
  }
}

function localizeSuppressedReason(reason, lang) {
  const raw = String(reason || '')
  if (!raw || lang === 'zh-CN') return raw
  const direct = SUPPRESSED_REASON_I18N[raw]?.[lang]
  if (direct) return direct
  const archivedMatch = raw.match(/^已有新版\s+(.+)$/)
  if (archivedMatch) {
    const newer = archivedMatch[1]
    const templates = {
      'zh-TW': `已有新版 ${newer}`,
      en: `Superseded by ${newer}`,
      ja: `新版あり: ${newer}`,
      ko: `새 버전 있음: ${newer}`,
      fr: `Remplacé par ${newer}`,
      de: `Ersetzt durch ${newer}`,
      es: `Reemplazado por ${newer}`
    }
    return templates[lang] || raw
  }
  return raw
}

function normalizeCardLang(raw) {
  const s = String(raw || '').trim()
  if (s && s !== 'auto' && s in CARD_I18N) return s
  if (!s) return 'zh-CN'
  if (s === 'auto') {
    const sys = String(process.env.LC_ALL || process.env.LANG || Intl.DateTimeFormat().resolvedOptions().locale || 'en')
    if (/^zh[-_](?:hant|tw|hk|mo)/i.test(sys)) return 'zh-TW'
    if (/^zh/i.test(sys)) return 'zh-CN'
    if (/^ja/i.test(sys)) return 'ja'
    if (/^ko/i.test(sys)) return 'ko'
    if (/^fr/i.test(sys)) return 'fr'
    if (/^de/i.test(sys)) return 'de'
    if (/^es/i.test(sys)) return 'es'
    return 'en'
  }
  return 'en'
}

/**
 * Render an Orca-chat-visuals compliant self-contained floating HTML deliverable card page.
 * No open buttons are rendered inside the sandboxed visual; clicking a card/filename copies the path
 * and guides the user to locate/open it in the right-hand Deliverables sidebar.
 *
 * @param {{
 *   deliverables: import('./classifier.mjs').ClassifiedDeliverable[],
 *   suppressed: import('./classifier.mjs').ClassifiedDeliverable[],
 *   intent: string,
 *   summaryNotes?: Record<string, string>,
 *   lang?: string,
 *   themeMode?: 'auto' | 'light' | 'dark',
 *   maxVisibleItems?: number
 * }} result
 * @returns {string}
 */
export function renderDeliverablesHtml(result) {
  const deliverables = result.deliverables || []
  const suppressed = result.suppressed || []
  const summaryNotes = result.summaryNotes || {}
  const cardLang = normalizeCardLang(result.lang)
  const tr = CARD_I18N[cardLang]
  const themeMode = result.themeMode === 'light' || result.themeMode === 'dark' ? result.themeMode : 'auto'
  const rawMax = result.maxVisibleItems === undefined || result.maxVisibleItems === null ? 5 : Number(result.maxVisibleItems)
  const isUnlimited = Number.isFinite(rawMax) && rawMax <= 0
  const maxVisible = isUnlimited
    ? deliverables.length
    : Number.isFinite(rawMax) && rawMax >= 1
      ? Math.min(200, Math.round(rawMax))
      : 5
  const visibleDeliverables = deliverables.slice(0, maxVisible)
  const overflowDeliverables = deliverables.slice(maxVisible)

  const renderCardItem = (item) => {
    const isPrimary = item.tier === 'primary'
    const customNote = summaryNotes[item.name] || summaryNotes[item.relPath]
    const summary = customNote ? `${item.formatLabel} · ${item.sizeLabel} · ${customNote}` : item.summary
    return `
    <div class="card ${isPrimary ? 'is-primary' : ''}${item.missing ? ' is-missing' : ''}" role="button" tabindex="0" data-name="${escapeHtml(item.name)}" data-path="${escapeHtml(item.absPath)}" onclick="locateCard(this)" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();locateCard(this)}">
      <div class="left">
        <div class="icon-box" aria-hidden="true">${renderIconSvg(item.ext)}</div>
        <div class="info">
          <div class="title-row">
            <span class="filename" title="${escapeHtml(item.absPath)}">${escapeHtml(item.name)}</span>
          </div>
          <div class="meta" title="${escapeHtml(summary)}">${escapeHtml(summary)}</div>
        </div>
      </div>
      <div class="actions">
        <button class="btn btn-copy" type="button" title="${escapeHtml(tr.copyPath)}" aria-label="${escapeHtml(tr.copyPath)}" data-copy="${escapeHtml(item.absPath)}" onclick="copyPath(this, event)" onkeydown="event.stopPropagation()">
          ${COPY_SVG}
          <span class="btn-label">${escapeHtml(tr.copyPath)}</span>
        </button>
      </div>
    </div>`
  }

  const cardsHtml = visibleDeliverables.map(renderCardItem).join('\n')
  const overflowSummaryText = String(tr.overflowFold(overflowDeliverables.length)).replace(/^▸\s*/, '')
  const overflowHtml =
    overflowDeliverables.length > 0
      ? `
    <details class="overflow-fold">
      <summary>
        <span class="fold-title"><span class="fold-arrow" aria-hidden="true">▸</span><span>${escapeHtml(overflowSummaryText)}</span></span>
        <span class="fold-toggle"><span class="fold-when-closed">${escapeHtml(tr.expand)}</span><span class="fold-when-open">${escapeHtml(tr.collapse)}</span></span>
      </summary>
      <div class="overflow-list">
        ${overflowDeliverables.map(renderCardItem).join('\n')}
      </div>
    </details>`
      : ''

  const noiseSummaryText = String(tr.folded(suppressed.length)).replace(/^▸\s*/, '')
  const foldHtml =
    suppressed.length > 0
      ? `
    <details class="noise-fold">
      <summary>
        <span class="fold-title"><span class="fold-arrow" aria-hidden="true">▸</span><span>${escapeHtml(noiseSummaryText)}</span></span>
        <span class="fold-toggle"><span class="fold-when-closed">${escapeHtml(tr.expand)}</span><span class="fold-when-open">${escapeHtml(tr.collapse)}</span></span>
      </summary>
      <div class="noise-list">
        ${suppressed
          .slice(0, 16)
          .map(
            (s) =>
              `<div class="noise-item"><span title="${escapeHtml(s.absPath)}">${escapeHtml(s.relPath)}</span><span>${escapeHtml(localizeSuppressedReason(s.reason, cardLang))}</span></div>`
          )
          .join('')}
      </div>
    </details>`
      : ''

  const htmlClass = themeMode === 'dark' ? ' class="dark"' : ''
  const htmlDataTheme = themeMode === 'auto' ? '' : ` data-dr-theme="${themeMode}"`

  return `<!doctype html>
<html lang="${escapeHtml(cardLang)}"${htmlClass}${htmlDataTheme}>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(tr.title)}</title>
  <style>
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: transparent !important;
      background-color: transparent !important;
      color: var(--foreground, #171717);
      font-family: var(--font-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif);
      font-size: 13px;
      line-height: 1.45;
    }
    .float-shell {
      container-type: inline-size;
      padding: 12px 14px 14px;
      border-radius: 12px;
      background: color-mix(in srgb, var(--card, #ffffff) 96%, var(--background, #ffffff));
      border: 1px solid color-mix(in srgb, var(--border, #e5e7eb) 85%, transparent);
      box-shadow: none;
    }
    html.dark:not([data-dr-theme="light"]) .float-shell {
      background: color-mix(in srgb, var(--card, #1c1c1e) 96%, #111827);
      box-shadow: none;
    }
    html[data-dr-theme="light"] {
      --card: #ffffff;
      --background: #ffffff;
      --foreground: #171717;
      --card-foreground: #171717;
      --muted: #f4f4f5;
      --muted-foreground: #6b7280;
      --border: #e5e7eb;
      --accent: #f4f4f5;
      --accent-foreground: #171717;
      --primary: #2563eb;
    }
    html[data-dr-theme="light"] .float-shell {
      color-scheme: light;
    }
    html[data-dr-theme="dark"] {
      --card: #161b22;
      --background: #161b22;
      --foreground: #e6edf3;
      --card-foreground: #e6edf3;
      --muted: #1c2430;
      --muted-foreground: #8b949e;
      --border: #262c36;
      --accent: #21262d;
      --accent-foreground: #e6edf3;
      --primary: #3b82f6;
    }
    html[data-dr-theme="dark"] .float-shell {
      color-scheme: dark;
    }
    .wrap { display: flex; flex-direction: column; gap: 9px; }
    .header {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 2px 2px 4px; color: var(--muted-foreground, #6b7280); font-size: 12px;
    }
    .header-left { display: flex; align-items: center; gap: 7px; font-weight: 600; font-size: 13px; color: var(--foreground, #171717); }
    .collapse-btn {
      display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0;
      padding: 3px 8px; border-radius: 6px; border: 1px solid var(--border, #e5e7eb);
      background: var(--card, #ffffff); color: var(--muted-foreground, #6b7280);
      font-size: 11.5px; font-family: inherit; cursor: pointer;
    }
    .collapse-btn:hover { color: var(--foreground, #171717); background: var(--accent, #f4f4f5); }
    .collapse-chevron { display: inline-block; transition: transform 0.15s ease; }
    .collapse-btn[aria-expanded="false"] .collapse-chevron { transform: rotate(-90deg); }
    .card-body { display: flex; flex-direction: column; gap: 9px; }
    .card-body[hidden] { display: none; }
    .pill {
      display: inline-flex; align-items: center; padding: 1px 8px; border-radius: 999px;
      font-size: 11px; font-weight: 500; background: var(--muted, #f4f4f5);
      color: var(--muted-foreground, #6b7280); border: 1px solid var(--border, #e5e7eb); flex-shrink: 0;
    }
    @keyframes drCardPulse {
      0% { box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.45); transform: scale(1); }
      45% { box-shadow: 0 0 0 6px rgba(37, 99, 235, 0.16); transform: scale(1.008); }
      100% { box-shadow: 0 2px 6px rgba(15, 23, 42, 0.04); transform: scale(1); }
    }
    .card {
      position: relative;
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 11px 12px;
      background: var(--background, #ffffff);
      color: var(--card-foreground, #171717);
      border: 1px solid var(--border, #e5e7eb);
      border-radius: 10px;
      box-shadow: 0 2px 6px rgba(15, 23, 42, 0.04);
      cursor: pointer;
      transition: transform 0.14s ease, box-shadow 0.14s ease, border-color 0.14s ease;
    }
    .card:hover {
      transform: translateY(-1px);
      box-shadow: 0 6px 16px rgba(15, 23, 42, 0.08);
    }
    .card.is-primary {
      border-color: color-mix(in srgb, var(--primary, #2563eb) 30%, var(--border, #e5e7eb));
    }
    .card.is-located {
      border-color: var(--primary, #2563eb);
      animation: drCardPulse 0.9s ease;
    }
    .card.is-missing {
      opacity: 0.55;
      filter: grayscale(1);
    }
    .card.is-missing .filename {
      text-decoration: line-through;
    }
    .left { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1; }
    .icon-box {
      width: 32px; height: 32px; flex-shrink: 0; border-radius: 8px;
      display: flex; align-items: center; justify-content: center;
      background: var(--muted, #f4f4f5); border: 1px solid var(--border, #e5e7eb);
    }
    .info { min-width: 0; flex: 1; }
    .title-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
    .filename {
      font-weight: 600; font-size: 13px; color: var(--foreground, #171717);
      line-height: 1.45;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .meta {
      margin-top: 3px; font-size: 11.5px; color: var(--muted-foreground, #6b7280);
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
    .btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 5px;
      padding: 5px 10px; font-size: 12px; font-weight: 500;
      border-radius: 7px; border: 1px solid var(--border, #e5e7eb);
      background: var(--card, #ffffff); color: var(--foreground, #171717);
      cursor: pointer; text-decoration: none; font-family: inherit;
    }
    .btn:hover { background: var(--accent, #f4f4f5); color: var(--accent-foreground, #171717); }
    .card-toast {
      display: none; margin-top: 2px; padding: 7px 10px; border-radius: 8px; font-size: 11.5px;
      background: color-mix(in srgb, var(--primary, #2563eb) 10%, var(--card, #ffffff));
      color: var(--foreground, #171717); border: 1px solid color-mix(in srgb, var(--primary, #2563eb) 24%, var(--border, #e5e7eb));
    }
    .card-toast.show { display: block; }
    details.overflow-fold {
      border: 1px solid var(--border, #e5e7eb); border-radius: 9px;
      padding: 7px 10px; background: var(--muted, #f9fafb); color: var(--muted-foreground, #6b7280); font-size: 12px;
    }
    details.overflow-fold summary { cursor: pointer; user-select: none; display: flex; justify-content: space-between; align-items: center; gap: 8px; list-style: none; font-weight: 500; }
    details.overflow-fold summary::-webkit-details-marker { display: none; }
    .overflow-list {
      margin-top: 8px; display: flex; flex-direction: column; gap: 8px;
    }
    details.noise-fold {
      border: 1px dashed var(--border, #e5e7eb); border-radius: 9px;
      padding: 7px 12px; background: var(--muted, #f9fafb); color: var(--muted-foreground, #6b7280); font-size: 12px;
    }
    details.noise-fold summary { cursor: pointer; user-select: none; display: flex; justify-content: space-between; align-items: center; gap: 8px; list-style: none; }
    details.noise-fold summary::-webkit-details-marker { display: none; }
    .fold-title { display: inline-flex; align-items: center; gap: 5px; min-width: 0; }
    .fold-arrow { display: inline-block; transition: transform 140ms ease; flex-shrink: 0; }
    details[open] > summary .fold-arrow { transform: rotate(90deg); }
    .fold-toggle { flex-shrink: 0; }
    details .fold-when-open { display: none; }
    details[open] > summary .fold-when-closed { display: none; }
    details[open] > summary .fold-when-open { display: inline; }
    .noise-list {
      margin: 8px 0 2px; padding-top: 8px; border-top: 1px solid var(--border, #e5e7eb);
      display: flex; flex-direction: column; gap: 4px; font-family: var(--font-mono, monospace); font-size: 11.5px;
    }
    .noise-item { display: flex; justify-content: space-between; gap: 10px; }
    .noise-item span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .noise-item span:last-child { flex-shrink: 0; }

    @container (max-width: 380px) {
      .float-shell { padding: 10px 10px 12px; }
      .btn-copy { padding: 6px; width: 30px; height: 30px; }
      .btn-copy .btn-label { display: none; }
      .filename { white-space: normal; word-break: break-word; }
    }
    @media (max-width: 380px) {
      .float-shell { padding: 10px 10px 12px; }
      .btn-copy { padding: 6px; width: 30px; height: 30px; }
      .btn-copy .btn-label { display: none; }
      .filename { white-space: normal; word-break: break-word; }
    }
  </style>
</head>
<body>
  <div class="float-shell">
    <div class="wrap">
      <div class="header">
        <div class="header-left">
          <span>${escapeHtml(tr.title)}</span>
          <span class="pill">${escapeHtml(tr.count(deliverables.length))}</span>
        </div>
        <button type="button" class="collapse-btn" id="dr-collapse-btn" aria-expanded="true" aria-controls="dr-card-body" onclick="toggleCardCollapse(this)">
          <span class="collapse-chevron" aria-hidden="true">▾</span>
          <span class="collapse-label">${escapeHtml(tr.collapse)}</span>
        </button>
      </div>
      <div class="card-body" id="dr-card-body">
        ${cardsHtml || `<div class="card"><div class="info"><div class="meta">${escapeHtml(tr.empty)}</div></div></div>`}
        ${overflowHtml}
        <div id="card-toast" class="card-toast" role="status"></div>
        ${foldHtml}
      </div>
    </div>
  </div>
  <script>
    function toggleCardCollapse(btn) {
      var body = document.getElementById('dr-card-body');
      if (!body) return;
      var nextCollapsed = !body.hidden;
      body.hidden = nextCollapsed;
      btn.setAttribute('aria-expanded', nextCollapsed ? 'false' : 'true');
      var label = btn.querySelector('.collapse-label');
      if (label) label.textContent = nextCollapsed ? ${JSON.stringify(tr.expand)} : ${JSON.stringify(tr.collapse)};
    }
    function showToast(msg) {
      var el = document.getElementById('card-toast');
      if (!el) return;
      el.textContent = msg;
      el.classList.add('show');
      clearTimeout(window.__drToastTimer);
      window.__drToastTimer = setTimeout(function () { el.classList.remove('show'); }, 3600);
    }
    function writeClipboard(text) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).catch(function () { fallbackCopy(text); });
      }
      fallbackCopy(text);
      return Promise.resolve();
    }
    function fallbackCopy(text) {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      } catch (_) {}
    }
    function locateCard(card) {
      var name = card.getAttribute('data-name') || '';
      var filePath = card.getAttribute('data-path') || '';
      card.classList.remove('is-located');
      void card.offsetWidth;
      card.classList.add('is-located');
      writeClipboard(filePath || name).then(function () {
        var tpl = ${JSON.stringify(tr.locateToast('__NAME__'))};
        showToast(tpl.split('__NAME__').join(name));
      });
    }
    function copyPath(btn, ev) {
      if (ev) ev.stopPropagation();
      var val = btn.getAttribute('data-copy') || '';
      var label = btn.querySelector('.btn-label');
      var labelVisible = Boolean(label && window.getComputedStyle && window.getComputedStyle(label).display !== 'none');
      writeClipboard(val).then(function () {
        if (labelVisible) {
          clearTimeout(btn.__drCopyTimer);
          label.textContent = ${JSON.stringify(tr.copied)};
          btn.__drCopyTimer = setTimeout(function () { label.textContent = ${JSON.stringify(tr.copyPath)}; }, 1200);
        } else {
          showToast(${JSON.stringify(tr.copiedToast)});
        }
      });
    }
  </script>
</body>
</html>`
}

/**
 * Resolve the scratch directory used by Orca's ::orca-visual renderer.
 * @param {string | null} [conversationId]
 * @returns {string | null}
 */
export function resolveScratchDir(conversationId) {
  if (process.env.ORCA_CHAT_SCRATCH_DIR) {
    return process.env.ORCA_CHAT_SCRATCH_DIR
  }
  if (!conversationId) return null
  const home = os.homedir()
  const base =
    process.platform === 'win32'
      ? path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'orca', 'chat-scratch')
      : process.platform === 'darwin'
        ? path.join(home, 'Library', 'Application Support', 'orca', 'chat-scratch')
        : path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'orca', 'chat-scratch')
  return path.join(base, conversationId)
}

/**
 * Write an inline visual card HTML file into ORCA_CHAT_SCRATCH_DIR and return its ::orca-visual tag.
 * @param {{
 *   deliverables: import('./classifier.mjs').ClassifiedDeliverable[],
 *   suppressed: import('./classifier.mjs').ClassifiedDeliverable[],
 *   intent: string,
 *   conversationId?: string | null,
 *   summaryNotes?: Record<string, string>,
 *   lang?: string,
 *   themeMode?: 'auto' | 'light' | 'dark',
 *   maxVisibleItems?: number
 * }} options
 * @returns {{ visualTag: string | null, filePath: string | null, markdownFallback: string }}
 */
export function emitChatVisualCard(options) {
  const scratchDir = resolveScratchDir(options.conversationId)
  const cardLang = normalizeCardLang(options.lang)
  const tr = CARD_I18N[cardLang]
  const markdownFallback = formatUserMarkdownSummary(options.deliverables, options.suppressed, cardLang)
  if (!scratchDir || options.deliverables.length === 0) {
    return { visualTag: null, filePath: null, markdownFallback }
  }
  try {
    fs.mkdirSync(scratchDir, { recursive: true })
    const hash = crypto.randomBytes(3).toString('hex')
    const fileName = `deliverables-${hash}.html`
    const filePath = path.join(scratchDir, fileName)
    const html = renderDeliverablesHtml({ ...options, lang: cardLang })
    if (Buffer.byteLength(html, 'utf8') > 500 * 1024) {
      return { visualTag: null, filePath: null, markdownFallback }
    }
    fs.writeFileSync(filePath, html, 'utf8')
    const visualTag = `::orca-visual{file="${fileName}" title="${tr.title} (${options.deliverables.length})"}`
    return { visualTag, filePath, markdownFallback }
  } catch {
    return { visualTag: null, filePath: null, markdownFallback }
  }
}

/**
 * Build a concise Markdown fallback list with clickable file:// links.
 * @param {import('./classifier.mjs').ClassifiedDeliverable[]} deliverables
 * @param {import('./classifier.mjs').ClassifiedDeliverable[]} suppressed
 * @param {string} [lang]
 * @returns {string}
 */
export function formatUserMarkdownSummary(deliverables, suppressed = [], lang = 'zh-CN') {
  if (!deliverables || deliverables.length === 0) return ''
  const tr = CARD_I18N[normalizeCardLang(lang)]
  const lines = [tr.markdownTitle]
  for (const item of deliverables) {
    const uri = pathToFileURL(item.absPath).href
    const safeName = String(item.name || '').replace(/([\[\]])/g, '\\$1')
    lines.push(`- [${safeName}](${uri}) · \`${item.formatLabel}\` · ${item.sizeLabel}`)
  }
  if (suppressed.length > 0) {
    lines.push(tr.markdownFiltered(suppressed.length))
  }
  return lines.join('\n')
}
