import { useEffect, useState } from 'react'
import { loadBooks, loadVersions, versionInfo, versions } from './lib/data'
import { getState, initUserData, setState, setTab, updateSettings, useStore } from './lib/store'
import type { Tab } from './lib/types'
import { TopBar } from './components/TopBar'
import { BookSidebar } from './components/BookSidebar'
import { ReaderColumn } from './views/Reader'
import { StudyPanel } from './views/Study'
import { HelpOverlay } from './components/HelpOverlay'
import { trimCoveredHighlights } from './lib/highlights'
import { MapsHelps } from './views/MapsHelps'
import { NotesView } from './views/Notes'
import { JournalView } from './views/Journal'
import { SearchView } from './views/Search'
import { SettingsView } from './views/Settings'
import { ResourcesView, SermonMini } from './views/Resources'
import { Popups } from './components/Popups'
import { SelectionBar } from './components/SelectionBar'
import { Editors } from './components/Editors'
import { BottomBar } from './components/BottomBar'
import { MiniPlayer } from './components/AudioBar'
import { Icon } from './components/Icon'
import { locString } from './lib/refs'
import { startSync } from './lib/sync'
import { loadPublicShared } from './lib/shared'

export function useWidth() {
  const [w, setW] = useState(() => window.innerWidth)
  useEffect(() => {
    const on = () => setW(window.innerWidth)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return w
}

const TITLES: Record<Tab, string> = {
  bible: 'Study',
  study: 'Study',
  maps: 'Maps / Helps',
  notes: 'Notes',
  journal: 'Journal',
  search: 'Search Bible',
  resources: 'Resources',
  settings: 'Settings',
}

function ToolView({ tab }: { tab: Tab }) {
  switch (tab) {
    case 'maps':
      return <MapsHelps />
    case 'notes':
      return <NotesView />
    case 'journal':
      return <JournalView />
    case 'search':
      return <SearchView />
    case 'resources':
      return <ResourcesView />
    case 'settings':
      return <SettingsView />
    default:
      return <StudyPanel />
  }
}

export function App() {
  const ready = useStore((s) => s.ready)
  const settings = useStore((s) => s.settings)
  const tab = useStore((s) => s.tab)
  const panel = useStore((s) => s.panel)
  const sidebar = useStore((s) => s.sidebar)
  const loc = useStore((s) => s.loc)
  const drawer = useStore((s) => s.bookMenu)
  const setDrawer = (on: boolean) => setState({ bookMenu: on })
  const [error, setError] = useState('')
  const width = useWidth()
  const wide = width >= 900
  const showSidebar = width >= 1200 && sidebar

  useEffect(() => {
    Promise.all([loadBooks(), loadVersions(), initUserData()])
      .then(() => {
        if (!versionInfo(getState().settings.version)) updateSettings({ version: 'KJV' }) // (see below), before the page opens
        setState({ ready: true })
        void trimCoveredHighlights() // once: older highlights trimmed to the one colour each verse showed
        startSync()
        void loadPublicShared() // the owner's licensed translations, for everyone (if shared that way)
      })
      .catch((e) => setError(String(e)))
  }, [])

  // a version no longer offered (the NIV, chosen before it was taken out, or arriving from another device): the KJV
  useEffect(() => {
    if (versions().length && !versionInfo(settings.version)) updateSettings({ version: 'KJV' })
  }, [settings.version, ready])

  useEffect(() => {
    const r = document.documentElement
    r.dataset.mode = settings.mode
    r.dataset.color = settings.color
    r.dataset.font = settings.font
    r.style.setProperty('--text-size', `${settings.textSize}px`)
    r.style.setProperty('--ui', String((settings.uiSize ?? 125) / 100))
    const meta = document.querySelector('meta[name="theme-color"]')
    meta?.setAttribute('content', getComputedStyle(r).getPropertyValue('--chrome').trim() || '#1f3d2b')
  }, [settings.mode, settings.color, settings.font, settings.textSize, settings.uiSize])

  if (error) return <div className="loading">Could not load Scripture Study data: {error}</div>
  if (!ready)
    return (
      <div className="loading" style={{ background: 'var(--page)' }}>
        <div>
          <div className="spinner" />
          Opening Scripture Study…
        </div>
      </div>
    )

  const toolTab: Tab = tab === 'bible' ? 'study' : tab
  const wideTool = tab === 'journal' || tab === 'notes' || tab === 'maps' || tab === 'search' || tab === 'resources' || tab === 'settings'
  const openDrawer = () => setDrawer(true)

  return (
    <div className="app">
      <TopBar onMenu={openDrawer} wide={wide} />
      {wide ? (
        <main className={`workspace${showSidebar ? '' : ' no-sidebar'}${panel ? '' : ' no-panel'}${wideTool ? ' wide-panel' : ''}`}>
          <aside className="sidebar" aria-label="Books of the Bible">
            <BookSidebar />
          </aside>
          <ReaderColumn onBooks={width >= 1200 ? () => setState({ sidebar: !sidebar }) : openDrawer} />
          <section className="panel" aria-label={TITLES[toolTab]}>
            <div className="panel-head">
              <Icon name={toolTab === 'study' ? 'study' : toolTab === 'maps' ? 'map' : toolTab === 'notes' ? 'note' : toolTab === 'journal' ? 'journal' : toolTab === 'search' ? 'search' : toolTab === 'resources' ? 'pray' : 'gear'} />
              <strong>{TITLES[toolTab]}</strong>
              {toolTab !== 'search' && toolTab !== 'settings' && toolTab !== 'resources' && (
                <>
                  <span className="sep">|</span>
                  <span>{locString(loc.book, loc.chapter)}</span>
                </>
              )}
              <span className="spacer" />
              <button className="icon-btn" title="Hide panel" onClick={() => setState({ panel: false })}>
                <Icon name="collapse" />
              </button>
            </div>
            <div className="panel-body" key={toolTab}>
              <ToolView tab={toolTab} />
            </div>
          </section>
        </main>
      ) : (
        <main className="single">
          {tab === 'bible' ? (
            <ReaderColumn onBooks={openDrawer} />
          ) : (
            <div className="view" key={tab /* each section opens at its top */}>
              <div className="panel-body">
                <ToolView tab={tab} />
              </div>
            </div>
          )}
        </main>
      )}
      {!wide && <BottomBar onBooks={openDrawer} />}
      {drawer && (
        <>
          <div className="drawer-backdrop" onClick={() => setDrawer(false)} />
          <nav className="drawer" aria-label="Books of the Bible">
            <BookSidebar
              onPicked={() => {
                setDrawer(false)
                if (!wide) setTab('bible')
              }}
            />
          </nav>
        </>
      )}
      <HelpOverlay />
      <MiniPlayer wide={wide} />
      <SermonMini />
      <SelectionBar />
      <Popups />
      <Editors />
    </div>
  )
}
