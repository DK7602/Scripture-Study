import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { locString } from '../lib/refs'
import { deleteItem, getState, newId, saveItem, setState, setVerse, updateSettings, useStore } from '../lib/store'
import type { Highlight, HighlightStyle } from '../lib/types'
import { chapterText } from '../lib/providers'
import { plainText } from '../lib/markup'
import { Icon } from './Icon'
import { chapterHighlights, hasLabel, MAX_COLOURS, parseVerses, styleField, styleOf, toggleLabel, verseLabels } from '../lib/highlights'
import { lineColor } from '../lib/outline'
import { ui } from '../lib/ui'

/** Appears when verse numbers are tapped or text is selected: highlight, note, journal, copy, bookmark. */
export function SelectionBar() {
  const sel = useStore((s) => s.selection)
  const labels = useStore((s) => s.labels)
  const loc = useStore((s) => s.loc)
  const highlights = useStore((s) => s.highlights)
  const tab = useStore((s) => s.tab)
  const style = useStore((s) => s.settings.highlightStyle) // solid or outline: stays as last chosen
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: 0, top: 0 })
  const [copied, setCopied] = useState(false)
  const wasOpen = useRef(false)
  const [typed, setTyped] = useState('') // verses typed in: "2-15"
  const typedSel = useRef<unknown>(null) // the selection it made: once verses are tapped instead, what was typed goes
  const [resized, setResized] = useState(0)

  // the phone's keyboard opening and closing: the bar stays above it
  useEffect(() => {
    const on = () => setResized((n) => n + 1)
    window.addEventListener('resize', on)
    window.visualViewport?.addEventListener('resize', on)
    return () => {
      window.removeEventListener('resize', on)
      window.visualViewport?.removeEventListener('resize', on)
    }
  }, [])
  useEffect(() => {
    if (sel !== typedSel.current) setTyped('')
  }, [sel])

  const typeVerses = (text: string) => {
    setTyped(text)
    const chosen = parseVerses(text, lastVerse())
    if (!chosen || !sel) return
    const next = { verses: chosen, x: sel.x, y: sel.y }
    typedSel.current = next
    setState({ selection: next })
  }

  // another page, book or chapter: the verses chosen are no longer on screen, so the bar goes
  useEffect(() => {
    if (!getState().selection) return
    window.getSelection()?.removeAllRanges()
    setState({ selection: null })
  }, [tab, loc.book, loc.chapter])

  useLayoutEffect(() => {
    if (!sel || !ref.current) return
    const r = ref.current.getBoundingClientRect()
    const phone = window.innerWidth < 900
    let left = sel.x - r.width / 2
    let top = sel.y
    left = Math.max(8, Math.min(left, window.innerWidth - r.width - 8))
    // (an iPhone's keyboard covers the page rather than shortening it)
    const vv = window.visualViewport
    const foot = vv && vv.offsetTop + vv.height < window.innerHeight - 120 ? vv.offsetTop + vv.height + 54 : window.innerHeight
    if (phone) top = Math.max(8, foot - r.height - 70)
    else if (top + r.height > window.innerHeight - 8) top = Math.max(8, sel.y - r.height - 60)
    setPos({ left, top })
    if (!phone) return
    // the bar covers the foot of the page: room below the chapter's end (.page, --selbar-space), and the verse chosen
    // last moved up above the bar, so the last verses of a chapter can be chosen and seen
    const root = document.documentElement
    root.style.setProperty('--selbar-space', `${Math.round(window.innerHeight - top + 16)}px`)
    // (for words, only as the bar opens: not while the selection's handles are being moved)
    const opening = !wasOpen.current
    wasOpen.current = true
    if (sel.words && !opening) return
    if (sel === typedSel.current) return // typing a range: the page stays where it is
    const v = sel.words ? sel.words.v2 : Math.max(...sel.verses)
    const row = document.querySelector(`[data-vrow="${v}"]`)
    const box = row?.closest('.page-scroll') as HTMLElement | null
    if (row && box) {
      const over = row.getBoundingClientRect().bottom - (top - 12)
      if (over > 0) box.scrollBy({ top: over, behavior: 'smooth' })
    }
  }, [sel, style, highlights, resized]) // (its lines of labels can change with these)
  useEffect(() => {
    if (sel) return
    document.documentElement.style.removeProperty('--selbar-space')
    wasOpen.current = false
  }, [sel])

  if (!sel) return null

  // verse runs for verse-level actions
  const verses = sel.words ? range(sel.words.v1, sel.words.v2) : sel.verses
  const runs: [number, number][] = []
  for (const v of verses) {
    const last = runs[runs.length - 1]
    if (last && last[1] === v - 1) last[1] = v
    else runs.push([v, v])
  }
  const first = verses[0]
  const last = verses[verses.length - 1]
  // exactly what is selected: "John 15:1, 3, 5–7"
  const refLabel =
    runs.length > 1
      ? `${locString(loc.book, loc.chapter)}:${runs.map(([a, z]) => (a === z ? `${a}` : `${a}–${z}`)).join(', ')}`
      : locString(loc.book, loc.chapter, first, last !== first ? last : undefined)

  const done = () => {
    window.getSelection()?.removeAllRanges()
    setState({ selection: null })
  }

  const badRange = !sel.words && !!typed.trim() && !parseVerses(typed, lastVerse())

  // highlights on exactly the words selected (in this translation), oldest first
  const onWords = () => {
    const w = sel.words!
    const version = getState().settings.version
    return getState()
      .highlights.filter((h) => h.w1 !== undefined && h.book === loc.book && h.chapter === loc.chapter && h.version === version && h.v1 === w.v1 && h.w1 === w.w1 && h.v2 === w.v2 && (h.w2 ?? 9999) === w.w2)
      .sort((a, b) => a.created - b.created)
  }

  const highlight = async (labelId: string) => {
    if (badRange) return // what is typed is not in this chapter: nothing coloured by mistake
    const now = Date.now()
    const version = getState().settings.version
    if (sel.words) {
      // the words chosen: the bar stays, for up to three colours on them (a ticked one comes off, one in the other
      // style changes to this one); the phone's own selection is let go so the colours show
      window.getSelection()?.removeAllRanges()
      const here = onWords()
      const same = here.find((h) => h.label === labelId)
      if (same && styleOf(same) !== style) await saveItem('highlights', { ...same, ...styleField(style) })
      else if (same) await deleteItem('highlights', same.id)
      else {
        for (const old of here.slice(0, Math.max(0, here.length - MAX_COLOURS + 1))) await deleteItem('highlights', old.id)
        const h: Highlight = { id: newId(), label: labelId, book: loc.book, chapter: loc.chapter, v1: sel.words.v1, v2: sel.words.v2, w1: sel.words.w1, w2: sel.words.w2, version, ...styleField(style), created: now }
        await saveItem('highlights', h)
      }
      setState({ highlightLabel: labelId })
      return
    } else {
      // up to three colours on a verse: one it has already is taken off, a new one is added
      await toggleLabel(loc.book, loc.chapter, labelId, verses, style)
    }
    setState({ highlightLabel: labelId })
    done()
  }

  const clear = async () => {
    // selected words: the colours on just those words; verses: every highlight on them
    const hs = sel.words ? onWords() : getState().highlights.filter((h) => h.book === loc.book && h.chapter === loc.chapter && h.v2 >= first && h.v1 <= last)
    for (const h of hs) await deleteItem('highlights', h.id)
    done()
  }

  const copy = async () => {
    const res = await chapterText(getState().settings.version, loc.book, loc.chapter)
    const text = sel.words
      ? sel.words.text
      : verses.map((v) => `${v} ${plainText(res.verses[v - 1] ?? '')}`).join(' ')
    // the reference first, then the passage: "Ephesians 2:1–13 (CSB)"
    const out = `${refLabel} (${getState().settings.version})\n${text}`
    try {
      await navigator.clipboard.writeText(out)
      setCopied(true)
      setTimeout(() => setCopied(false), 1400)
    } catch {
      window.prompt('Copy this text:', out)
    }
  }

  const note = () => {
    setState({ selection: null, editor: { kind: 'note', note: { book: loc.book, chapter: loc.chapter, verse: first, v2: last !== first ? last : undefined } } })
    window.getSelection()?.removeAllRanges()
  }
  const journal = () => {
    setState((s) => ({
      selection: null,
      editor: { kind: 'journal', entry: { book: loc.book, chapter: loc.chapter, verse: first, v2: last !== first ? last : undefined, template: s.settings.journalTemplate } },
    }))
    window.getSelection()?.removeAllRanges()
  }
  const bookmark = async () => {
    await saveItem('bookmarks', { id: newId(), book: loc.book, chapter: loc.chapter, verse: first, created: Date.now() })
    done()
  }

  // the colours every selected verse has, or the selected words, in the style chosen (ticked: tapping one takes it
  // off), and those they have in the other style (a small box, filled or not: tapping one changes it to this style)
  const hs = chapterHighlights(highlights, loc.book, loc.chapter)
  const wordHls = sel.words ? onWords() : []
  const has = (labelId: string, st: HighlightStyle) =>
    sel.words ? wordHls.some((h) => h.label === labelId && styleOf(h) === st) : verses.every((v) => verseLabels(hs, v).includes(labelId) && hasLabel(hs, v, labelId, st))
  const other: HighlightStyle = style === 'outline' ? 'solid' : 'outline'

  return (
    <div ref={ref} className="selbar" style={{ left: pos.left, top: pos.top }} role="toolbar" aria-label="Selection actions" onMouseDown={(e) => !(e.target as Element).closest('.selrange') && e.preventDefault()}>
      <div className="row selhead">
        <strong style={{ fontFamily: 'var(--serif)', fontSize: ui(16) }}>
          {refLabel}
          {sel.words && <span className="faint small"> · selected words</span>}
        </strong>
        <span className="selhint">
          {sel.words ? '' : `Tap verses to add or remove${window.matchMedia?.('(pointer: fine)').matches ? ' (shift-click for a range)' : ''}. `}
          Up to 3 colours; tap a ticked one to undo.
        </span>
        <button className="icon-btn" style={{ width: 30, height: 30 }} onClick={done} aria-label="Close">
          <Icon name="close" size={16} />
        </button>
      </div>
      {!sel.words && (
        <label className="selrange">
          Highlight verses
          <input
            className="input"
            value={typed}
            onChange={(e) => typeVerses(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              e.currentTarget.blur() // the keyboard goes, and the first verse comes into view
              showVerse(first)
            }}
            placeholder="2-15"
            aria-label="Verses to highlight, such as 2-15"
            aria-invalid={badRange}
            autoComplete="off"
            enterKeyHint="done"
          />
        </label>
      )}
      <div className="row">
        {labels.map((l) => {
          const on = has(l.id, style)
          const change = !on && has(l.id, other)
          return (
            <button
              key={l.id}
              className={`swatch${style === 'outline' ? ' outlined' : ''}`}
              style={style === 'outline' ? ({ '--ol': lineColor(l.color), '--ol-dark': l.color } as React.CSSProperties) : { background: l.color }}
              onClick={() => highlight(l.id)}
              title={on ? `Take off “${l.name}”` : change ? `Change “${l.name}” to ${style}` : `${style === 'outline' ? 'Outline' : 'Highlight'} as “${l.name}”`}
              aria-pressed={on}
            >
              {on && <Icon name="check" size={13} stroke={2.8} />}
              {change && <Icon name="square" size={12} fill={other === 'solid'} stroke={2.6} />}
              {l.name}
            </button>
          )
        })}
        {/* one line: Clear, Copy, and the style the colours are put on in */}
        <div className="hl-tools">
          <button className="swatch clear" onClick={clear} title={sel.words ? 'Remove the colours on these words' : 'Remove highlights here'}>
            <Icon name="close" size={13} /> Clear
          </button>
          <button className="swatch clear" onClick={copy} title={sel.words ? 'Copy these words' : 'Copy the verses'}>
            <Icon name={copied ? 'check' : 'copy'} size={14} /> {copied ? 'Copied' : 'Copy'}
          </button>
          <div className="hl-style" role="group" aria-label="Highlight style">
            <button aria-pressed={style !== 'outline'} onClick={() => updateSettings({ highlightStyle: 'solid' })} title="The colour fills the words">
              <Icon name="square" size={13} fill /> Solid
            </button>
            <button aria-pressed={style === 'outline'} onClick={() => updateSettings({ highlightStyle: 'outline' })} title="A line round the words or verses">
              <Icon name="square" size={13} stroke={2.6} /> Outline
            </button>
          </div>
        </div>
      </div>
      <div className="row">
        <button className="btn small" onClick={note}>
          <Icon name="note" size={15} /> Note
        </button>
        <button className="btn small" onClick={journal}>
          <Icon name="journal" size={15} /> Journal
        </button>
        <button className="btn small" onClick={bookmark}>
          <Icon name="bookmark" size={15} /> Bookmark
        </button>
      </div>
    </div>
  )
}

/** The chapter's last verse, in the translation on screen. */
function lastVerse(): number {
  return Math.max(0, ...[...document.querySelectorAll<HTMLElement>('[data-vrow]')].map((el) => +el.dataset.vrow!))
}

function showVerse(v: number) {
  setVerse(v)
  // (once the keyboard has gone and the page has its height back)
  setTimeout(() => document.querySelector(`[data-vrow="${v}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 300)
}

function range(a: number, z: number) {
  const out: number[] = []
  for (let v = a; v <= z; v++) out.push(v)
  return out
}
