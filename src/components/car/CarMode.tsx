import { useEffect, useRef, useState } from 'react'
import type { Playlist, Track } from '../../spotify/api'
import { HERE, type Player } from '../../spotify/usePlayer'
import { DeviceIcon } from '../icons'
import { fmt } from '../Toolbar'
import './car.css'

interface Props {
  p: Player
  liked: Track[]
  playlists: Playlist[]
  onExit: () => void
}

/** Car Mode: the iTunes player, sized for a phone on a dash mount. Big targets, glanceable, swipe to skip. */
export function CarMode({ p, liked, playlists, onExit }: Props) {
  const [, tick] = useState(0)
  const [picker, setPicker] = useState(false)
  const [nudge, setNudge] = useState<'next' | 'prev' | null>(null)
  const swipe = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(id)
  }, [])

  // Keep the screen awake while driving.
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null
    const grab = () =>
      (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<typeof lock> } }).wakeLock
        ?.request('screen')
        .then((l) => (lock = l))
        .catch(() => {})
    grab()
    const onVis = () => document.visibilityState === 'visible' && grab()
    document.addEventListener('visibilitychange', onVis)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      lock?.release().catch(() => {})
    }
  }, [])

  useEffect(() => {
    if (p.needDevice) setPicker(true)
  }, [p.needDevice])

  const t = p.track
  const dur = p.duration || t?.duration || 0
  const pos = p.livePosition()
  const pct = dur ? Math.min(100, (pos / dur) * 100) : 0
  const now = new Date()
  const clock = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const where = p.activeDevice ? (p.isLocal ? HERE.label : p.activeDevice.name) : null

  const skip = (dir: 'next' | 'prev') => {
    setNudge(dir)
    setTimeout(() => setNudge(null), 350)
    navigator.vibrate?.(12)
    if (dir === 'next') p.next()
    else p.previous()
  }

  const shuffleLiked = () => {
    if (!liked.length) return
    if (!p.shuffle) p.toggleShuffle()
    p.playList(liked, Math.floor(Math.random() * liked.length))
  }

  const tiles = playlists.slice(0, 7)

  return (
    <div className="car">
      <header className="car-top">
        <button className="car-exit" onClick={onExit} aria-label="Leave Car Mode">
          <svg width="18" height="18" viewBox="0 0 12 12">
            <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
        <span className="car-brand">Tunes</span>
        <span className="car-clock">{clock}</span>
      </header>

      <main className="car-main">
        <div
          className={`car-art${nudge ? ' nudge-' + nudge : ''}`}
          onPointerDown={(e) => (swipe.current = { x: e.clientX, y: e.clientY })}
          onPointerUp={(e) => {
            const s = swipe.current
            swipe.current = null
            if (!s) return
            const dx = e.clientX - s.x
            if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(e.clientY - s.y)) skip(dx < 0 ? 'next' : 'prev')
            else if (Math.abs(dx) < 10) p.togglePlay()
          }}
        >
          {t?.album.imageLarge ? <img src={t.album.imageLarge} alt="" draggable={false} /> : <div className="car-noart" />}
          {!p.playing && t && (
            <div className="car-paused">
              <svg width="64" height="64" viewBox="0 0 14 16">
                <path d="M2 1v14l11-7z" fill="#fff" />
              </svg>
            </div>
          )}
        </div>

        <section className="car-side">
          <div className="car-lcd">
            <div className="car-title">{t?.name ?? 'Not Playing'}</div>
            <div className="car-artist">{t ? `${t.artist} — ${t.album.name}` : 'Pick something below'}</div>
            <div className="car-progress">
              <span>{fmt(pos)}</span>
              <div className="car-bar">
                <i style={{ width: `${pct}%` }} />
              </div>
              <span>-{fmt(Math.max(0, dur - pos))}</span>
            </div>
          </div>

          <div className="car-transport">
            <button className="car-btn" onClick={() => skip('prev')} aria-label="Previous">
              <svg width="46" height="30" viewBox="0 0 16 12">
                <path d="M8 6l7-5.5v11zM1 6l7-5.5v11z" fill="currentColor" />
              </svg>
            </button>
            <button className="car-btn big" onClick={p.togglePlay} aria-label={p.playing ? 'Pause' : 'Play'}>
              {p.playing ? (
                <svg width="40" height="46" viewBox="0 0 14 16">
                  <rect x="1.5" y="1" width="4" height="14" rx=".5" fill="currentColor" />
                  <rect x="8.5" y="1" width="4" height="14" rx=".5" fill="currentColor" />
                </svg>
              ) : (
                <svg width="44" height="48" viewBox="0 0 14 16">
                  <path d="M2.5 1v14l11-7z" fill="currentColor" />
                </svg>
              )}
            </button>
            <button className="car-btn" onClick={() => skip('next')} aria-label="Next">
              <svg width="46" height="30" viewBox="0 0 16 12">
                <path d="M8 6L1 .5v11zM15 6L8 .5v11z" fill="currentColor" />
              </svg>
            </button>
          </div>

          <div className="car-modes">
            <button className={`car-pill${p.shuffle ? ' on' : ''}`} onClick={p.toggleShuffle}>
              Shuffle
            </button>
            <button className={`car-pill${p.repeat !== 'off' ? ' on' : ''}`} onClick={p.cycleRepeat}>
              {p.repeat === 'track' ? 'Repeat 1' : 'Repeat'}
            </button>
            <button
              className="car-pill where"
              onClick={() => {
                p.refreshDevices()
                setPicker(true)
              }}
            >
              {where ?? 'Choose Speaker'}
            </button>
          </div>
        </section>
      </main>

      <nav className="car-tiles">
        <button className="car-tile shuffle" onClick={shuffleLiked}>
          <span className="car-tile-art">
            <svg width="34" height="26" viewBox="0 0 16 12">
              <path d="M0 3h3c3 0 4.5 6 8 6h2M0 9h3c3 0 4.5-6 8-6h2" stroke="#fff" strokeWidth="1.5" fill="none" />
              <path d="M12.5 0.5l3 2.5-3 2.5zM12.5 6.5l3 2.5-3 2.5z" fill="#fff" />
            </svg>
          </span>
          <span>Shuffle Songs</span>
        </button>
        {tiles.map((pl) => (
          <button key={pl.id} className="car-tile" onClick={() => p.playContext(pl.uri)}>
            <span className="car-tile-art">{pl.image ? <img src={pl.image} alt="" loading="lazy" /> : null}</span>
            <span>{pl.name}</span>
          </button>
        ))}
      </nav>

      {p.message && <div className="car-toast">{p.message}</div>}

      {picker && (
        <div
          className="car-sheet-scrim"
          onClick={() => {
            setPicker(false)
            if (p.needDevice) p.dismissNeedDevice()
          }}
        >
          <div className="car-sheet" onClick={(e) => e.stopPropagation()}>
            <h2>Play On</h2>
            {p.speakers.map((s) => (
              <button
                key={s.key}
                className={s.active ? 'on' : ''}
                onClick={() => {
                  s.pick()
                  setPicker(false)
                }}
              >
                <DeviceIcon type={s.type} size={26} /> {s.label}
              </button>
            ))}
            <button
              className="cancel"
              onClick={() => {
                setPicker(false)
                if (p.needDevice) p.dismissNeedDevice()
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
