import { useEffect, useRef, useState } from 'react'
import type { Player } from '../spotify/usePlayer'
import {
  CoverFlowIcon,
  GridViewIcon,
  ListViewIcon,
  MusicNote,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PrevIcon,
  SearchGlass,
  SpeakerHigh,
  SpeakerLow,
} from './icons'

export type ViewMode = 'list' | 'grid' | 'coverflow'

export const fmt = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

function Lcd({ p }: { p: Player }) {
  const [, tick] = useState(0)
  const [line, setLine] = useState(0)
  const [dragging, setDragging] = useState<number | null>(null)
  const [showRemaining, setShowRemaining] = useState(true)
  const bar = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const a = setInterval(() => tick((n) => n + 1), 250)
    const b = setInterval(() => setLine((n) => n + 1), 3500)
    return () => {
      clearInterval(a)
      clearInterval(b)
    }
  }, [])

  if (!p.track) {
    return (
      <div className="lcd lcd-idle">
        <MusicNote size={26} />
      </div>
    )
  }

  const pos = dragging ?? p.livePosition()
  const dur = p.duration || p.track.duration
  const pct = dur ? (pos / dur) * 100 : 0
  const second = line % 2 === 0 ? p.track.artist : p.track.album.name

  const posFromEvent = (clientX: number) => {
    const r = bar.current!.getBoundingClientRect()
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * dur
  }

  const onDown = (e: React.PointerEvent) => {
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    setDragging(posFromEvent(e.clientX))
  }
  const onMove = (e: React.PointerEvent) => dragging !== null && setDragging(posFromEvent(e.clientX))
  const onUp = (e: React.PointerEvent) => {
    if (dragging === null) return
    p.seek(posFromEvent(e.clientX))
    setDragging(null)
  }

  return (
    <div className="lcd">
      {p.track.album.image && <img className="lcd-art" src={p.track.album.image} alt="" />}
      <div className="lcd-text">
        <div className="lcd-title">{p.track.name}</div>
        <div className="lcd-sub" key={second}>{second}</div>
        <div className="lcd-progress">
          <span className="lcd-time">{fmt(pos)}</span>
          <div className="lcd-bar" ref={bar} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}>
            <div className="lcd-fill" style={{ width: `${pct}%` }} />
            <div className="lcd-knob" style={{ left: `${pct}%` }} />
          </div>
          <span className="lcd-time lcd-time-r" onClick={() => setShowRemaining((v) => !v)}>
            {showRemaining ? `-${fmt(dur - pos)}` : fmt(dur)}
          </span>
        </div>
      </div>
      {p.activeDevice && !p.isLocal && <div className="lcd-device">on {p.activeDevice.name}</div>}
    </div>
  )
}

interface Props {
  p: Player
  view: ViewMode
  setView: (v: ViewMode) => void
  query: string
  setQuery: (q: string) => void
  onSearchSubmit: () => void
  onMenu: () => void
}

export function Toolbar({ p, view, setView, query, setQuery, onSearchSubmit, onMenu }: Props) {
  return (
    <header className="toolbar">
      <div className="transport">
        <button className="menu-btn aqua-sm" onClick={onMenu} aria-label="Library">
          <ListViewIcon />
        </button>
        <button className="round-btn small" onClick={p.previous} aria-label="Previous">
          <PrevIcon />
        </button>
        <button className="round-btn big" onClick={p.togglePlay} aria-label={p.playing ? 'Pause' : 'Play'}>
          {p.playing ? <PauseIcon size={16} /> : <PlayIcon size={16} />}
        </button>
        <button className="round-btn small" onClick={p.next} aria-label="Next">
          <NextIcon />
        </button>
        <div className="volume">
          <SpeakerLow />
          <input
            type="range"
            min={0}
            max={100}
            value={p.volume}
            onChange={(e) => p.setVolume(Number(e.target.value))}
            aria-label="Volume"
            style={{ '--v': `${p.volume}%` } as React.CSSProperties}
          />
          <SpeakerHigh />
        </div>
      </div>

      <Lcd p={p} />

      <div className="toolbar-right">
        <div className="tool-group">
          <div className="segmented">
            {(
              [
                ['list', <ListViewIcon key="l" />, 'List'],
                ['grid', <GridViewIcon key="g" />, 'Grid'],
                ['coverflow', <CoverFlowIcon key="c" />, 'Cover Flow'],
              ] as const
            ).map(([v, icon, label]) => (
              <button key={v} className={view === v ? 'on' : ''} onClick={() => setView(v)} title={label} aria-label={label}>
                {icon}
              </button>
            ))}
          </div>
          <span className="tool-label">View</span>
        </div>
        <div className="tool-group search-group">
          <form
            className="search"
            onSubmit={(e) => {
              e.preventDefault()
              onSearchSubmit()
            }}
          >
            <SearchGlass />
            <input
              type="search"
              placeholder="Search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search"
            />
            {query && (
              <button type="button" className="search-clear" onClick={() => setQuery('')} aria-label="Clear">
                ×
              </button>
            )}
          </form>
          <span className="tool-label">Search · press Return for Spotify</span>
        </div>
      </div>
    </header>
  )
}
