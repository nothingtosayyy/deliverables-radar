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

/**
 * Render an Orca-chat-visuals compliant self-contained floating HTML deliverable card page.
 * No open buttons are rendered inside the sandboxed visual; clicking a card/filename copies the path
 * and guides the user to locate/open it in the right-hand Deliverables sidebar.
 *
 * @param {{
 *   deliverables: import('./classifier.mjs').ClassifiedDeliverable[],
 *   suppressed: import('./classifier.mjs').ClassifiedDeliverable[],
 *   intent: string,
 *   summaryNotes?: Record<string, string>
 * }} result
 * @returns {string}
 */
export function renderDeliverablesHtml(result) {
  const deliverables = result.deliverables || []
  const suppressed = result.suppressed || []
  const summaryNotes = result.summaryNotes || {}

  const cardsHtml = deliverables
    .map((item) => {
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
        <button class="btn btn-copy" type="button" title="复制路径" aria-label="复制路径" data-copy="${escapeHtml(item.absPath)}" onclick="copyPath(this, event)">
          ${COPY_SVG}
          <span class="btn-label">复制路径</span>
        </button>
      </div>
    </div>`
    })
    .join('\n')

  const foldHtml =
    suppressed.length > 0
      ? `
    <details class="noise-fold">
      <summary>
        <span>▸ 已折叠 ${suppressed.length} 项过程文件</span>
        <span>展开</span>
      </summary>
      <div class="noise-list">
        ${suppressed
          .slice(0, 16)
          .map(
            (s) =>
              `<div class="noise-item"><span title="${escapeHtml(s.absPath)}">${escapeHtml(s.relPath)}</span><span>${escapeHtml(s.reason)}</span></div>`
          )
          .join('')}
      </div>
    </details>`
      : ''

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>本次交付物</title>
  <style>
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: transparent;
      color: var(--foreground, #171717);
      font-family: var(--font-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif);
      font-size: 13px;
      line-height: 1.45;
    }
    .float-shell {
      container-type: inline-size;
      padding: 12px 14px 16px;
      border-radius: 14px;
      background: color-mix(in srgb, var(--card, #ffffff) 96%, var(--background, #ffffff));
      border: 1px solid color-mix(in srgb, var(--border, #e5e7eb) 85%, transparent);
      box-shadow: 0 10px 28px rgba(15, 23, 42, 0.10), 0 2px 8px rgba(15, 23, 42, 0.05);
    }
    html.dark .float-shell {
      background: color-mix(in srgb, var(--card, #1c1c1e) 96%, #111827);
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.42), 0 2px 8px rgba(0, 0, 0, 0.28);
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
    details.noise-fold {
      border: 1px dashed var(--border, #e5e7eb); border-radius: 9px;
      padding: 7px 12px; background: var(--muted, #f9fafb); color: var(--muted-foreground, #6b7280); font-size: 12px;
    }
    details.noise-fold summary { cursor: pointer; user-select: none; display: flex; justify-content: space-between; list-style: none; }
    details.noise-fold summary::-webkit-details-marker { display: none; }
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
          <span>本次交付物</span>
          <span class="pill">${deliverables.length} 项</span>
        </div>
        <button type="button" class="collapse-btn" id="dr-collapse-btn" aria-expanded="true" aria-controls="dr-card-body" onclick="toggleCardCollapse(this)">
          <span class="collapse-chevron" aria-hidden="true">▾</span>
          <span class="collapse-label">折叠</span>
        </button>
      </div>
      <div class="card-body" id="dr-card-body">
        ${cardsHtml || '<div class="card"><div class="info"><div class="meta">本次未检测到用户交付文件</div></div></div>'}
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
      if (label) label.textContent = nextCollapsed ? '展开' : '折叠';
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
        showToast('已复制「' + name + '」路径；点击右侧「交付物」栏的「定位」按钮即可动画高亮并打开');
      });
    }
    function copyPath(btn, ev) {
      if (ev) ev.stopPropagation();
      var val = btn.getAttribute('data-copy') || '';
      var label = btn.querySelector('.btn-label');
      writeClipboard(val).then(function () {
        if (label) {
          var prev = label.textContent;
          label.textContent = '已复制';
          setTimeout(function () { label.textContent = prev; }, 1200);
        } else {
          showToast('已复制文件路径');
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
 *   summaryNotes?: Record<string, string>
 * }} options
 * @returns {{ visualTag: string | null, filePath: string | null, markdownFallback: string }}
 */
export function emitChatVisualCard(options) {
  const scratchDir = resolveScratchDir(options.conversationId)
  const markdownFallback = formatUserMarkdownSummary(options.deliverables, options.suppressed)
  if (!scratchDir || options.deliverables.length === 0) {
    return { visualTag: null, filePath: null, markdownFallback }
  }
  try {
    fs.mkdirSync(scratchDir, { recursive: true })
    const hash = crypto.randomBytes(3).toString('hex')
    const fileName = `deliverables-${hash}.html`
    const filePath = path.join(scratchDir, fileName)
    const html = renderDeliverablesHtml(options)
    if (Buffer.byteLength(html, 'utf8') > 500 * 1024) {
      return { visualTag: null, filePath: null, markdownFallback }
    }
    fs.writeFileSync(filePath, html, 'utf8')
    const visualTag = `::orca-visual{file="${fileName}" title="本次交付物 (${options.deliverables.length})"}`
    return { visualTag, filePath, markdownFallback }
  } catch {
    return { visualTag: null, filePath: null, markdownFallback }
  }
}

/**
 * Build a concise Markdown fallback list with clickable file:// links.
 * @param {import('./classifier.mjs').ClassifiedDeliverable[]} deliverables
 * @param {import('./classifier.mjs').ClassifiedDeliverable[]} suppressed
 * @returns {string}
 */
export function formatUserMarkdownSummary(deliverables, suppressed = []) {
  if (!deliverables || deliverables.length === 0) return ''
  const lines = ['**本次交付物清单**']
  for (const item of deliverables) {
    const uri = pathToFileURL(item.absPath).href
    lines.push(`- [${item.name}](${uri}) · \`${item.formatLabel}\` · ${item.sizeLabel}`)
  }
  if (suppressed.length > 0) {
    lines.push(`- _已自动过滤 ${suppressed.length} 项过程脚本/临时文件_`)
  }
  return lines.join('\n')
}
