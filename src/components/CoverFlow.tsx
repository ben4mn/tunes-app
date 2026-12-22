import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Album, Track } from '../spotify/api'
import { PlayIcon, PlayingSpeaker } from './icons'
import { fmt } from './Toolbar'

interface Props {
  albums: Album[]
  index: number
  setIndex: (i: number) => void
  onPlay: (i: number) => void
  /** Phone mode: tapping the center cover flips it over to show its songs. */
  flip?: { tracks: (a: Album) => Track[]; onPlayTrack: (t: Track) => void; playingUri: string | null }
}

export function CoverFlow({ albums, index, setIndex, onPlay, flip }: Props) {
  const [flipped, setFlipped] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 800, h: 300 })
  const wheelAcc = useRef(0)
  const flick = useRef({ index, at: 0, quick: false })
  const drag = useRef<{ x: number; start: number; moved: boolean } | null>(null)

  useLayoutEffect(() => {
    const el = box.current!
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const n = albums.length
  const S = Math.max(80, Math.min(size.h * 0.58, size.w * (size.w < 600 ? 0.56 : 0.36), 300))
  const gap = S * 0.72
  const spacing = S * 0.26
  const clamp = (i: number) => Math.max(0, Math.min(n - 1, i))

  const onWheel = (e: React.WheelEvent) => {
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
    wheelAcc.current += d
    const steps = Math.trunc(wheelAcc.current / 45)
    if (steps) {
      wheelAcc.current -= steps * 45
      setIndex(clamp(index + steps))
    }
  }

  const onPointerDown = (e: React.PointerEvent) => {
    drag.current = { x: e.clientX, start: index, moved: false }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current || e.buttons === 0) return
    const dx = drag.current.x - e.clientX
    if (Math.abs(dx) > 6) drag.current.moved = true
    const target = clamp(drag.current.start + Math.round(dx / (spacing * 1.4)))
    if (target !== index) setIndex(target)
  }
  const endDrag = () => {
    setTimeout(() => (drag.current = null), 0)
  }

  const items = []
  // Only what fits (each cover has a reflection to draw), plus two on each side to slide in.
  const side = Math.min(9, Math.ceil(Math.max(0, size.w / 2 - gap) / spacing) + 3)
  // When flipping fast, move fast: covers shouldn't still be settling three albums later.
  const now = performance.now()
  if (flick.current.index !== index) flick.current = { index, at: now, quick: now - flick.current.at < 220 }
  const quick = flick.current.quick
  for (let i = Math.max(0, index - side); i <= Math.min(n - 1, index + side); i++) {
    const d = i - index
    const sgn = Math.sign(d)
    const x = d === 0 ? 0 : sgn * (gap + (Math.abs(d) - 1) * spacing)
    const transform = `translateX(${x}px) translateZ(${d === 0 ? 0 : -S * 0.55}px) rotateY(${-sgn * 72}deg)`
    const a = albums[i]
    items.push(
      <div
        key={a.id}
        className="cf-item"
        style={{ width: S, height: S, marginLeft: -S / 2, transform, zIndex: 100 - Math.abs(d), transitionDuration: quick ? '0.16s' : undefined }}
        onClick={() => {
          if (drag.current?.moved) return
          if (d === 0) {
            if (flip) setFlipped(a.id)
            else onPlay(i)
          } else setIndex(i)
        }}
      >
        {a.image ? <img src={a.image} alt="" draggable={false} decoding="async" /> : <div className="cf-blank">{a.name}</div>}
      </div>,
    )
  }

  const cur = albums[index]
  useEffect(() => {
    setFlipped((f) => (f && f !== cur?.id ? null : f))
  }, [cur?.id])

  return (
    <div className="coverflow">
      <div
        className="cf-stage"
        ref={box}
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onPlay(index)
        }}
      >
        <div className="cf-track" style={{ top: size.h * 0.08 + 0, height: S }}>
          {items}
        </div>
        {cur && (
          <div className="cf-caption" style={{ top: Math.min(size.h * 0.08 + S + S * 0.3, size.h - 38) }}>
            <div className="cf-title">{cur.name}</div>
            <div className="cf-artist">{cur.artist}</div>
          </div>
        )}
        {n === 0 && <div className="cf-empty">No albums</div>}
        {flip && cur && flipped === cur.id && (
          <div className="cf-back-scrim" onClick={() => setFlipped(null)}>
            <div
              className="cf-back"
              style={{ width: Math.min(size.w - 24, S * 1.5), maxHeight: size.h - 16 }}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <div className="cf-back-head">
                {cur.image && <img src={cur.image} alt="" onClick={() => setFlipped(null)} />}
                <div className="cf-back-title">
                  <b>{cur.name}</b>
                  <span>{cur.artist}</span>
                </div>
                <button className="cf-back-play" onClick={() => onPlay(index)} aria-label="Play album">
                  <PlayIcon size={12} />
                </button>
              </div>
              <ol className="cf-back-list">
                {flip.tracks(cur).map((t, k) => (
                  <li key={t.uri + k} onClick={() => flip.onPlayTrack(t)} className={t.uri === flip.playingUri ? 'playing' : ''}>
                    <span className="n">{t.uri === flip.playingUri ? <PlayingSpeaker /> : (t.trackNumber ?? k + 1)}</span>
                    <span className="t">{t.name}</span>
                    <span className="d">{t.duration ? fmt(t.duration) : ''}</span>
                  </li>
                ))}
                {flip.tracks(cur).length === 0 && <li className="empty">Loading…</li>}
              </ol>
            </div>
          </div>
        )}
      </div>
      {n > 1 && (
        <div className="cf-scroll">
          <input
            type="range"
            min={0}
            max={n - 1}
            value={index}
            onChange={(e) => setIndex(Number(e.target.value))}
            aria-label="Browse albums"
            style={{ '--thumb': `${Math.max(8, 100 / Math.sqrt(n))}%` } as React.CSSProperties}
          />
        </div>
      )}
    </div>
  )
}
