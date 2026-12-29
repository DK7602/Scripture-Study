/**
 * Outline highlights: a line drawn round the words, or a box round the verses, in the label's colour (a long passage
 * can be marked without filling it with colour). This works out the outlines' runs, how they nest where two or three
 * meet, and their paths; the Reader measures the page and draws them.
 */
import { hexToRgb, isWords, MAX_COLOURS, verseLabels } from './highlights'
import type { Highlight } from './types'

/** Between one line and the next where outlines sit inside each other (px). */
export const OUTLINE_STEP = 3.5
export const OUTLINE_WIDTH = 2.5

export interface OutlineRun {
  id: string
  label: string
  v1: number
  v2: number
  /** some words only: token indexes in v1 / v2 */
  w1?: number
  w2?: number
  depth: number // 0 = the outermost line
  layers: number // how many lines there are where this one is
}

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/**
 * A chapter's outlines. Verses side by side with the same label share one box, as if drawn in a printed Bible. Longer
 * ones go outside shorter ones.
 */
export function outlineRuns(hs: Highlight[], version: string, known: (label: string) => boolean): OutlineRun[] {
  const out: OutlineRun[] = []
  const whole = hs.filter((h) => !isWords(h, version) && known(h.label))
  const outlined = whole.filter((h) => h.style === 'outline')
  if (outlined.length) {
    const has = (label: string, v: number) =>
      outlined.some((h) => h.label === label && h.v1 <= v && v <= h.v2) && verseLabels(whole, v, MAX_COLOURS).includes(label)
    for (const label of new Set(outlined.map((h) => h.label))) {
      const mine = outlined.filter((h) => h.label === label)
      const end = Math.max(...mine.map((h) => h.v2))
      let open: OutlineRun | null = null
      for (let v = Math.min(...mine.map((h) => h.v1)); v <= end; v++) {
        if (!has(label, v)) open = null
        else if (open) open.v2 = v
        else out.push((open = { id: `${label}-${v}`, label, v1: v, v2: v, depth: 0, layers: 1 }))
      }
    }
  }
  for (const h of hs)
    if (h.style === 'outline' && isWords(h, version) && known(h.label))
      out.push({ id: h.id, label: h.label, v1: h.v1, v2: h.v2, w1: h.w1, w2: h.w2 ?? 9999, depth: 0, layers: 1 })
  nest(out.filter((r) => r.w1 === undefined))
  nest(out.filter((r) => r.w1 !== undefined))
  return out
}

function nest(runs: OutlineRun[]) {
  const from = (r: OutlineRun) => r.v1 * 10000 + (r.w1 ?? 0)
  const to = (r: OutlineRun) => r.v2 * 10000 + (r.w2 ?? 9999)
  const meet = (a: OutlineRun, b: OutlineRun) => from(a) <= to(b) && from(b) <= to(a)
  const placed: OutlineRun[] = []
  for (const r of [...runs].sort((a, b) => to(b) - from(b) - (to(a) - from(a)))) {
    const taken = new Set(placed.filter((p) => meet(p, r)).map((p) => p.depth))
    while (taken.has(r.depth)) r.depth++
    placed.push(r)
  }
  for (const r of runs) r.layers = 1 + Math.max(...runs.filter((p) => meet(p, r)).map((p) => p.depth))
}

/** The words' boxes gathered into lines of text, top to bottom. */
export function textLines(boxes: Box[]): Box[] {
  const lines: Box[] = []
  for (const b of [...boxes].sort((a, z) => a.top + a.bottom - z.top - z.bottom)) {
    if (b.right - b.left < 0.5 || b.bottom - b.top < 0.5) continue
    const last = lines[lines.length - 1]
    const mid = (b.top + b.bottom) / 2
    if (last && ((mid > last.top && mid < last.bottom) || ((last.top + last.bottom) / 2 > b.top && (last.top + last.bottom) / 2 < b.bottom))) {
      last.left = Math.min(last.left, b.left)
      last.right = Math.max(last.right, b.right)
      last.top = Math.min(last.top, b.top)
      last.bottom = Math.max(last.bottom, b.bottom)
    } else lines.push({ ...b })
  }
  return lines
}

/**
 * One line round lines of text: straight down the sides, stepped only where the passage starts and ends part way
 * along a line. Two pieces that do not touch (the end of one line, the start of the next) get a box each. `out` is
 * how much further out this line is than the innermost one.
 */
export function outlinePath(lines: Box[], out = 0): string {
  if (!lines.length) return ''
  const ls = lines.map((l) => ({ ...l }))
  const n = ls.length
  const right = Math.max(...ls.slice(0, Math.max(1, n - 1)).map((l) => l.right))
  const left = Math.min(...ls.slice(Math.min(1, n - 1)).map((l) => l.left))
  for (let i = 0; i < n - 1; i++) ls[i].right = right
  for (let i = 1; i < n; i++) ls[i].left = left
  // sides that differ by a hair are one side
  if (n > 1 && Math.abs(ls[n - 1].right - right) < 8) for (const l of ls) l.right = Math.max(right, lines[n - 1].right)
  if (n > 1 && Math.abs(ls[0].left - left) < 8) for (const l of ls) l.left = Math.min(left, lines[0].left)

  const groups: Box[][] = []
  for (const l of ls) {
    const g = groups[groups.length - 1]
    const p = g?.[g.length - 1]
    if (p && Math.min(p.right, l.right) - Math.max(p.left, l.left) > 6) g.push(l)
    else groups.push([l])
  }
  const padX = 3 + out
  const padY = out
  return groups
    .map((g) => {
      const between = (i: number) => (g[i].bottom + g[i + 1].top) / 2
      const pts: [number, number][] = [
        [g[0].left - padX, g[0].top - padY],
        [g[0].right + padX, g[0].top - padY],
      ]
      for (let i = 0; i < g.length - 1; i++) {
        const [a, b] = [g[i].right, g[i + 1].right]
        if (a === b) continue
        const y = between(i) + (a > b ? out : -out)
        pts.push([a + padX, y], [b + padX, y])
      }
      const z = g[g.length - 1]
      pts.push([z.right + padX, z.bottom + padY], [z.left - padX, z.bottom + padY])
      for (let i = g.length - 1; i > 0; i--) {
        const [a, b] = [g[i].left, g[i - 1].left]
        if (a === b) continue
        const y = between(i - 1) + (a > b ? out : -out)
        pts.push([a - padX, y], [b - padX, y])
      }
      return roundedPath(pts, 4)
    })
    .join(' ')
}

/** A closed path through right-angled corners, each rounded. */
export function roundedPath(pts: [number, number][], radius: number): string {
  const f = (x: number) => +x.toFixed(1)
  const dist = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1])
  const towards = (a: [number, number], b: [number, number], d: number): [number, number] => {
    const len = dist(a, b) || 1
    return [a[0] + ((b[0] - a[0]) * d) / len, a[1] + ((b[1] - a[1]) * d) / len]
  }
  const n = pts.length
  let d = ''
  for (let i = 0; i < n; i++) {
    const p = pts[i]
    const prev = pts[(i + n - 1) % n]
    const next = pts[(i + 1) % n]
    const r = Math.min(radius, dist(p, prev) / 2, dist(p, next) / 2)
    const a = towards(p, prev, r)
    const b = towards(p, next, r)
    d += `${i ? 'L' : 'M'}${f(a[0])} ${f(a[1])}Q${f(p[0])} ${f(p[1])} ${f(b[0])} ${f(b[1])}`
  }
  return `${d}Z`
}

/**
 * A label's colour as a line on a light page: the pale highlighter colours are deepened until a thin line shows
 * clearly (a dark page uses the colour as it is).
 */
export function lineColor(color: string): string {
  const rgb = hexToRgb(color)
  if (!rgb) return color
  const [r, g, b] = rgb.map((x) => x / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const c = max - min
  let l = (max + min) / 2
  let s = c === 0 ? 0 : c / (1 - Math.abs(2 * l - 1))
  let h = 0
  if (c) h = max === r ? ((g - b) / c + 6) % 6 : max === g ? (b - r) / c + 2 : (r - g) / c + 4
  const lum = () => {
    const ch = (n: number) => {
      const k = (n + h * 2) % 12
      const x = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * ch(0) + 0.7152 * ch(8) + 0.0722 * ch(4)
  }
  // yellow turns olive when it is deepened as far as the others: a golden yellow instead
  const yellow = c > 0 && h > 0.75 && h < 1.15
  if (yellow) h = 0.85
  while (l > 0.1 && lum() > (yellow ? 0.56 : 0.42)) l -= 0.02
  return `hsl(${Math.round(h * 60)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%)`
}
