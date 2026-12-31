import { createElement as h } from '../vendor/astryx.mjs'

export function makeIcon(paths: Array<{ tag: string; attrs: Record<string, string> }>) {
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

export const ICON_OPEN_EXTERNAL = makeIcon([
  { tag: 'path', attrs: { d: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' } },
  { tag: 'polyline', attrs: { points: '15 3 21 3 21 9' } },
  { tag: 'line', attrs: { x1: '10', y1: '14', x2: '21', y2: '3' } }
])

export const ICON_OPEN_ORCA = makeIcon([
  { tag: 'rect', attrs: { x: '2', y: '4', width: '20', height: '16', rx: '2' } },
  { tag: 'line', attrs: { x1: '2', y1: '9', x2: '22', y2: '9' } },
  { tag: 'line', attrs: { x1: '6', y1: '6.5', x2: '6.01', y2: '6.5' } },
  { tag: 'line', attrs: { x1: '10', y1: '6.5', x2: '10.01', y2: '6.5' } }
])

export const ICON_FOLDER = makeIcon([
  { tag: 'path', attrs: { d: 'M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z' } }
])

export const ICON_COPY = makeIcon([
  { tag: 'rect', attrs: { x: '9', y: '9', width: '13', height: '13', rx: '2' } },
  { tag: 'path', attrs: { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' } }
])

export const ICON_PIN = makeIcon([
  { tag: 'line', attrs: { x1: '12', y1: '17', x2: '12', y2: '22' } },
  { tag: 'path', attrs: { d: 'M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z' } }
])

export const ICON_PIN_FILLED = h(
  'svg',
  {
    width: 14,
    height: 14,
    viewBox: '0 0 24 24',
    fill: 'currentColor',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true'
  },
  h('line', { x1: '12', y1: '17', x2: '12', y2: '22' }),
  h('path', {
    d: 'M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z'
  })
)

export const ICON_REFRESH = makeIcon([
  { tag: 'polyline', attrs: { points: '23 4 23 10 17 10' } },
  { tag: 'path', attrs: { d: 'M20.49 15a9 9 0 1 1-2.12-9.36L23 10' } }
])

export const ICON_LOCATE = makeIcon([
  { tag: 'circle', attrs: { cx: '12', cy: '12', r: '3' } },
  { tag: 'path', attrs: { d: 'M12 2v3M12 19v3M2 12h3M19 12h3' } }
])

export const ICON_CHEVRON_DOWN = makeIcon([
  { tag: 'polyline', attrs: { points: '6 9 12 15 18 9' } }
])

export const ICON_CHEVRON_RIGHT = makeIcon([
  { tag: 'polyline', attrs: { points: '9 18 15 12 9 6' } }
])

export const ICON_INFO = makeIcon([
  { tag: 'circle', attrs: { cx: '12', cy: '12', r: '10' } },
  { tag: 'line', attrs: { x1: '12', y1: '16', x2: '12', y2: '12' } },
  { tag: 'line', attrs: { x1: '12', y1: '8', x2: '12.01', y2: '8' } }
])

export const ICON_CLOSE = makeIcon([
  { tag: 'line', attrs: { x1: '18', y1: '6', x2: '6', y2: '18' } },
  { tag: 'line', attrs: { x1: '6', y1: '6', x2: '18', y2: '18' } }
])

export const ICON_EYE_OFF = makeIcon([
  { tag: 'path', attrs: { d: 'M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94' } },
  { tag: 'path', attrs: { d: 'M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19' } },
  { tag: 'line', attrs: { x1: '1', y1: '1', x2: '23', y2: '23' } }
])

export const ICON_CHEVRONS_DOWN = makeIcon([
  { tag: 'polyline', attrs: { points: '7 6 12 11 17 6' } },
  { tag: 'polyline', attrs: { points: '7 13 12 18 17 13' } }
])

export const ICON_CHEVRONS_UP = makeIcon([
  { tag: 'polyline', attrs: { points: '17 11 12 6 7 11' } },
  { tag: 'polyline', attrs: { points: '17 18 12 13 7 18' } }
])

export const ICON_ARROW_LEFT = makeIcon([
  { tag: 'line', attrs: { x1: '19', y1: '12', x2: '5', y2: '12' } },
  { tag: 'polyline', attrs: { points: '12 19 5 12 12 5' } }
])

export const ICON_APPEARANCE = makeIcon([
  { tag: 'circle', attrs: { cx: '12', cy: '12', r: '4' } },
  { tag: 'line', attrs: { x1: '12', y1: '2', x2: '12', y2: '4' } },
  { tag: 'line', attrs: { x1: '12', y1: '20', x2: '12', y2: '22' } },
  { tag: 'line', attrs: { x1: '4.93', y1: '4.93', x2: '6.34', y2: '6.34' } },
  { tag: 'line', attrs: { x1: '17.66', y1: '17.66', x2: '19.07', y2: '19.07' } },
  { tag: 'line', attrs: { x1: '2', y1: '12', x2: '4', y2: '12' } },
  { tag: 'line', attrs: { x1: '20', y1: '12', x2: '22', y2: '12' } }
])

export const ICON_INTERACTION = makeIcon([
  { tag: 'path', attrs: { d: 'M4 4l7 17 2.5-7.5L21 11z' } },
  { tag: 'line', attrs: { x1: '13.5', y1: '13.5', x2: '19', y2: '19' } }
])

export const ICON_CONTENT = makeIcon([
  { tag: 'line', attrs: { x1: '8', y1: '6', x2: '21', y2: '6' } },
  { tag: 'line', attrs: { x1: '8', y1: '12', x2: '21', y2: '12' } },
  { tag: 'line', attrs: { x1: '8', y1: '18', x2: '21', y2: '18' } },
  { tag: 'line', attrs: { x1: '3', y1: '6', x2: '3.01', y2: '6' } },
  { tag: 'line', attrs: { x1: '3', y1: '12', x2: '3.01', y2: '12' } },
  { tag: 'line', attrs: { x1: '3', y1: '18', x2: '3.01', y2: '18' } }
])

export const ICON_AGENTS = makeIcon([
  { tag: 'rect', attrs: { x: '4', y: '6', width: '16', height: '12', rx: '2' } },
  { tag: 'line', attrs: { x1: '9', y1: '11', x2: '9.01', y2: '11' } },
  { tag: 'line', attrs: { x1: '15', y1: '11', x2: '15.01', y2: '11' } },
  { tag: 'line', attrs: { x1: '9', y1: '15', x2: '15', y2: '15' } },
  { tag: 'line', attrs: { x1: '12', y1: '3', x2: '12', y2: '6' } }
])

export const ICON_OTHER = makeIcon([
  { tag: 'circle', attrs: { cx: '12', cy: '12', r: '10' } },
  { tag: 'line', attrs: { x1: '12', y1: '8', x2: '12.01', y2: '8' } },
  { tag: 'line', attrs: { x1: '12', y1: '12', x2: '12', y2: '16' } }
])

export const ICON_GITHUB = h(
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
