import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Track } from '../spotify/api'
import { PlayingSpeaker } from './icons'
import { fmt } from './Toolbar'

export type SortKey = 'default' | 'name' | 'time' | 'artist' | 'album' | 'added'
export interface Sort {
  key: SortKey
  dir: 1 | -1
}

const narrowQuery = window.matchMedia('(max-width: 820px)')
function useRowHeight() {
  const [narrow, setNarrow] = useState(narrowQuery.matches)
  useEffect(() => {
    const on = () => setNarrow(narrowQuery.matches)
    narrowQuery.addEventListener('change', on)
    return () => narrowQuery.removeEventListener('change', on)
  }, [])
  return narrow ? 34 : 18
}

interface Props {
  tracks: Track[]
  selected: number
  setSelected: (i: number) => void
  onPlay: (i: number) => void
  playingUri: string | null
  playing: boolean
  sort: Sort
  setSort: (s: Sort) => void
  addedLabel?: string
  /** Bumped when the selection should be scrolled into view. */
  revealKey: number
  emptyText: string
}

const COLS: { key: SortKey; label: string; cls: string }[] = [
  { key: 'name', label: 'Name', cls: 'c-name' },
  { key: 'time', label: 'Time', cls: 'c-time' },
  { key: 'artist', label: 'Artist', cls: 'c-artist' },
  { key: 'album', label: 'Album', cls: 'c-album' },
  { key: 'added', label: 'Date Added', cls: 'c-added' },
]

const dateFmt = new Intl.DateTimeFormat(undefined, { month: 'numeric', day: 'numeric', year: '2-digit' })
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })

export function TrackList({ tracks, selected, setSelected, onPlay, playingUri, playing, sort, setSort, addedLabel, revealKey, emptyText }: Props) {
  const ROW = useRowHeight()
  const scroller = useRef<HTMLDivElement>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [height, setHeight] = useState(400)

  useLayoutEffect(() => {
    const el = scroller.current!
    const ro = new ResizeObserver(() => setHeight(el.clientHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Keep the selection visible when it changes from outside (Cover Flow, keyboard).
  useEffect(() => {
    const el = scroller.current
    if (!el || selected < 0) return
    const top = selected * ROW
    if (top < el.scrollTop) el.scrollTop = top
    else if (top + ROW > el.scrollTop + el.clientHeight) el.scrollTop = top - el.clientHeight + ROW * 3
  }, [revealKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const first = Math.max(0, Math.floor(scrollTop / ROW) - 10)
  const last = Math.min(tracks.length, Math.ceil((scrollTop + height) / ROW) + 10)
  // Fill the empty area with stripes, like the real thing.
  const fillerRows = Math.max(0, Math.ceil(height / ROW) - tracks.length)

  const onHeader = (key: SortKey) => {
    if (sort.key === key) setSort({ key, dir: sort.dir === 1 ? -1 : 1 })
    else setSort({ key, dir: key === 'added' ? -1 : 1 })
  }

  const added = (t: Track) => {
    if (!t.addedAt) return ''
    const d = new Date(t.addedAt)
    return addedLabel === 'Played' && Date.now() - d.getTime() < 86_400_000 ? timeFmt.format(d) : dateFmt.format(d)
  }

  return (
    <div
      className="tracklist"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown') {
          e.preventDefault()
          setSelected(Math.min(tracks.length - 1, selected + 1))
        } else if (e.key === 'ArrowUp') {
          e.preventDefault()
          setSelected(Math.max(0, selected - 1))
        } else if (e.key === 'Enter' && selected >= 0) {
          onPlay(selected)
        }
      }}
    >
      <div className="tl-head">
        <div className="c-play" />
        {COLS.map((c) => (
          <div
            key={c.key}
            className={`${c.cls}${sort.key === c.key ? ' sorted' : ''}`}
            onClick={() => onHeader(c.key)}
          >
            {c.key === 'added' && addedLabel ? addedLabel : c.label}
            {sort.key === c.key && <span className="sort-arrow">{sort.dir === 1 ? '▲' : '▼'}</span>}
          </div>
        ))}
      </div>
      <div className="tl-body" ref={scroller} onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}>
        <div style={{ height: tracks.length * ROW, position: 'relative' }}>
          {tracks.slice(first, last).map((t, j) => {
            const i = first + j
            const isPlaying = t.uri === playingUri
            return (
              <div
                key={t.uri + i}
                className={`tl-row${i % 2 ? ' odd' : ''}${i === selected ? ' sel' : ''}`}
                style={{ top: i * ROW }}
                onClick={() => setSelected(i)}
                onDoubleClick={() => onPlay(i)}
              >
                <div className="c-play">{isPlaying && <span className={playing ? '' : 'paused'}><PlayingSpeaker /></span>}</div>
                <div className="c-name">{t.name}</div>
                <div className="c-time">{t.duration ? fmt(t.duration) : ''}</div>
                <div className="c-artist">{t.artist}</div>
                <div className="c-album">{t.album.name}</div>
                <div className="c-added">{added(t)}</div>
              </div>
            )
          })}
        </div>
        {fillerRows > 0 &&
          Array.from({ length: fillerRows }, (_, k) => (
            <div key={k} className={`tl-filler${(tracks.length + k) % 2 ? ' odd' : ''}`} />
          ))}
        {tracks.length === 0 && <div className="tl-empty">{emptyText}</div>}
      </div>
    </div>
  )
}
