// Narrow screens: a classic click-wheel iPod (5th-gen video / 3rd-gen nano), driven by a virtual wheel.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { search as spotifySearch, type Album, type Playlist, type Track } from '../../spotify/api'
import type { Player } from '../../spotify/usePlayer'
import { isDemo } from '../../demo'
import type { Folders } from '../../folders'
import { CoverFlow } from '../CoverFlow'
import { FolderIcon } from '../icons'
import { fmt } from '../Toolbar'
import './ipod.css'

export interface IPodProps {
  p: Player
  liked: Track[]
  savedAlbums: Album[]
  playlists: Playlist[]
  folders: Folders
  plTracks: Record<string, Track[]>
  ensurePlaylist: (id: string) => void
  albumTracks: Record<string, Track[]>
  ensureAlbum: (id: string) => void
  loading: string | null
  onCar?: () => void
}

type Screen =
  | { k: 'root' }
  | { k: 'music' }
  | { k: 'playlists' }
  | { k: 'folder'; id: string; name: string }
  | { k: 'playlist'; pl: Playlist }
  | { k: 'artists' }
  | { k: 'artist'; name: string }
  | { k: 'artistSongs'; name: string }
  | { k: 'albums' }
  | { k: 'album'; album: Album }
  | { k: 'songs' }
  | { k: 'search' }
  | { k: 'spotify'; q: string }
  | { k: 'speakers'; playOn?: boolean }
  | { k: 'coverflow' }
  | { k: 'now' }

interface Entry {
  s: Screen
  sel: number
  top: number
  id: number
}

interface Row {
  label: string
  sub?: string
  chev?: boolean
  right?: React.ReactNode
  act?: () => void
}
interface ListDef {
  title: string
  n: number
  row: (i: number) => Row
  empty?: string
  /** Sorted by name: spinning fast shows the letter you're at. */
  az?: boolean
}

type Btn = 'menu' | 'prev' | 'next' | 'play' | 'select'
type NpMode = 'progress' | 'scrub' | 'opts'

const ROWS = 8
const SEARCH_ROWS = 5
const STEP_DEG = 18
const CHARS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split(''), ' ', 'DEL', 'DONE']

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })
const sortKey = (s: string) => s.replace(/^the\s+/i, '')
/** Sorts by name, working out each key once (comparing 6,000 songs asks for keys 80,000 times). */
function byKey<T>(list: Iterable<T>, ...keys: ((x: T) => string)[]): T[] {
  return Array.from(list, (x) => ({ x, k: keys.map((f) => sortKey(f(x))) }))
    .sort((a, b) => {
      for (let i = 0; i < a.k.length; i++) {
        const c = collator.compare(a.k[i], b.k[i])
        if (c) return c
      }
      return 0
    })
    .map((e) => e.x)
}
const initial = (s: string) => {
  const c = sortKey(s).trim().charAt(0).toUpperCase()
  return /\d/.test(c) ? '#' : c
}
/**
 * Rows per wheel click. Slow turning is always one at a time; from about one turn a second it
 * speeds up, more so in long lists, so even thousands of songs are a couple of spins end to end.
 */
function rowsPerClick(degPerSec: number, n: number) {
  if (n < 30 || degPerSec < 380) return 1
  return Math.max(1, Math.round(Math.min(((degPerSec - 380) / 360) ** 2 * (n / 60) + 1, n / 35)))
}
const firstArtist = (t: Track) => t.artist.split(', ')[0] || 'Unknown Artist'
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const mod = (a: number, n: number) => ((a % n) + n) % n

let nextId = 1
const mk = (s: Screen): Entry => ({ s, sel: 0, top: 0, id: nextId++ })

/** Moves a selection by d, scrolling the window just enough to keep it visible. */
function moveSel(e: Entry, d: number, n: number, rows: number): Entry {
  if (!n) return e
  const sel = clamp(e.sel + d, 0, n - 1)
  let top = clamp(e.top, 0, Math.max(0, n - rows))
  if (sel < top) top = sel
  if (sel >= top + rows) top = sel - rows + 1
  return sel === e.sel && top === e.top ? e : { ...e, sel, top }
}

/** Scrolls the window by d rows, taking the highlight along only when it would leave the screen. */
function scrollBy(e: Entry, d: number, n: number, rows: number): Entry {
  const top = clamp(e.top + d, 0, Math.max(0, n - rows))
  return { ...e, top, sel: clamp(e.sel, top, Math.min(n, top + rows) - 1) }
}

// ---------------- click sound ----------------
let audio: AudioContext | null = null
let blip: AudioBuffer | null = null
let audioTried = false
function ensureAudio() {
  if (audioTried) return
  audioTried = true
  try {
    // On iPhone, plain Web Audio would pause the Spotify app playing behind Tunes; "ambient" mixes with it.
    const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession
    const phone = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || navigator.maxTouchPoints > 1
    if (session) session.type = 'ambient'
    else if (phone) return
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    audio = new AC()
    const len = Math.floor(audio.sampleRate * 0.004)
    blip = audio.createBuffer(1, len, audio.sampleRate)
    const d = blip.getChannelData(0)
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 4)
  } catch {
    audio = null
  }
}
function click() {
  if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(5)
  if (!audio || !blip) return
  // Also "interrupted" on iOS, after another app had the sound. Skip this click rather than queue it up.
  if (audio.state !== 'running') return void audio.resume().catch(() => {})
  const src = audio.createBufferSource()
  src.buffer = blip
  const g = audio.createGain()
  g.gain.value = 0.18
  src.connect(g).connect(audio.destination)
  src.start()
}

// ---------------- glyphs ----------------
const PlayGlyph = ({ c = 'currentColor' }: { c?: string }) => (
  <svg viewBox="0 0 10 12" className="ip-g">
    <path d="M1 1v10l8.5-5z" fill={c} />
  </svg>
)
const PauseGlyph = ({ c = 'currentColor' }: { c?: string }) => (
  <svg viewBox="0 0 10 12" className="ip-g">
    <rect x="1" y="1" width="3" height="10" fill={c} />
    <rect x="6" y="1" width="3" height="10" fill={c} />
  </svg>
)
const Battery = () => (
  <svg viewBox="0 0 26 12" className="ip-batt">
    <defs>
      <linearGradient id="ipBatt" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#c8f59a" />
        <stop offset=".5" stopColor="#6fcf2c" />
        <stop offset="1" stopColor="#3f9b12" />
      </linearGradient>
    </defs>
    <rect x=".75" y=".75" width="22" height="10.5" rx="1.6" fill="#fff" stroke="#6b6e72" strokeWidth="1.5" />
    <rect x="23" y="3.6" width="2.4" height="4.8" rx=".6" fill="#6b6e72" />
    <rect x="2.4" y="2.4" width="16.5" height="7.2" rx=".6" fill="url(#ipBatt)" />
  </svg>
)
const Speaker = ({ big }: { big?: boolean }) => (
  <svg viewBox="0 0 15 11" className={`ip-spk${big ? ' big' : ''}`}>
    <path d="M0 4h2.5L5.5 1.5v8L2.5 7H0z" fill="currentColor" />
    {big && <path d="M7.5 3.2a3 3 0 010 4.6M9.5 1.5a5.5 5.5 0 010 8" stroke="currentColor" strokeWidth="1.3" fill="none" />}
  </svg>
)
const SkipGlyph = ({ back }: { back?: boolean }) => (
  <svg viewBox="0 0 22 12" className="ip-wl-skip" style={back ? { transform: 'scaleX(-1)' } : undefined}>
    <path d="M1 1v10l8-5zM10 1v10l8-5z" fill="currentColor" />
    <rect x="18.5" y="1" width="2.3" height="10" fill="currentColor" />
  </svg>
)

// ---------------- main ----------------
export function IPod(props: IPodProps) {
  const { p, liked, savedAlbums, plTracks, ensurePlaylist, albumTracks, ensureAlbum, loading } = props

  const [stack, setStack] = useState<Entry[]>(() => [mk({ k: 'root' })])
  const [dir, setDir] = useState<'push' | 'pop' | 'none'>('none')
  const [leaving, setLeaving] = useState<{ id: number; body: React.ReactNode } | null>(null)
  const [cover, setCover] = useState(0)
  const [query, setQuery] = useState('')
  const [charIdx, setCharIdx] = useState(0)
  const [searchFocus, setSearchFocus] = useState<'letters' | 'results'>('letters')
  const [searchSel, setSearchSel] = useState<Entry>(() => mk({ k: 'search' }))
  const [npMode, setNpMode] = useState<NpMode>('progress')
  const [optsSel, setOptsSel] = useState(0)
  const [scrubPos, setScrubPos] = useState<number | null>(null)
  const [volAt, setVolAt] = useState(0)
  const [letter, setLetter] = useState<string | null>(null)
  const letterTimer = useRef(0)
  const [results, setResults] = useState<{ q: string; tracks: Track[] } | null>(null)
  const queue = useRef<Track[]>([])
  const volRef = useRef(p.volume)
  const scrubRef = useRef<number | null>(null)
  const scrubTimers = useRef<{ commit: number; idle: number }>({ commit: 0, idle: 0 })

  const top = stack[stack.length - 1]
  const screen = top.s

  // ---------- library ----------
  const songs = useMemo(() => byKey(liked, (t) => t.name), [liked])
  const artists = useMemo(() => {
    const m = new Set<string>()
    for (const t of liked) m.add(firstArtist(t))
    return byKey(m, (a) => a)
  }, [liked])
  const albums = useMemo(() => {
    const m = new Map<string, Album>()
    for (const t of liked) if (!m.has(t.album.id)) m.set(t.album.id, t.album)
    for (const a of savedAlbums) if (!m.has(a.id)) m.set(a.id, a)
    return byKey(m.values(), (a) => a.name)
  }, [liked, savedAlbums])
  const flowAlbums = useMemo(() => {
    const m = new Map<string, Album>()
    // Sort the albums, not every song.
    for (const t of liked) if (!m.has(t.album.id)) m.set(t.album.id, t.album)
    for (const a of savedAlbums) if (!m.has(a.id)) m.set(a.id, a)
    return byKey(m.values(), (a) => a.artist, (a) => a.name)
  }, [liked, savedAlbums])

  const tracksOfAlbum = useCallback(
    (a: Album) => {
      const full = albumTracks[a.id]
      if (full?.length) return full
      return liked.filter((t) => t.album.id === a.id).sort((x, y) => (x.discNumber ?? 0) - (y.discNumber ?? 0) || (x.trackNumber ?? 0) - (y.trackNumber ?? 0))
    },
    [albumTracks, liked],
  )

  const artistName = screen.k === 'artist' || screen.k === 'artistSongs' ? screen.name : null
  const artistTracks = useMemo(
    () => (artistName === null ? [] : liked.filter((t) => firstArtist(t) === artistName).sort((a, b) => collator.compare(a.album.name, b.album.name) || (a.trackNumber ?? 0) - (b.trackNumber ?? 0))),
    [liked, artistName],
  )
  const artistAlbums = useMemo(() => byKey(new Map(artistTracks.map((t) => [t.album.id, t.album])).values(), (a) => a.name), [artistTracks])

  const localMatches = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    // Best first: titles starting with it, other titles, then artists, then albums.
    const groups: Track[][] = [[], [], [], []]
    for (const t of songs) {
      const at = t.name.toLowerCase().indexOf(q)
      const g = at === 0 ? 0 : at > 0 ? 1 : t.artist.toLowerCase().includes(q) ? 2 : t.album.name.toLowerCase().includes(q) ? 3 : -1
      if (g >= 0) groups[g].push(t)
    }
    return groups.flat()
  }, [songs, query])

  // ---------- navigation ----------
  const push = (s: Screen) => {
    if (s.k === 'album') ensureAlbum(s.album.id)
    if (s.k === 'playlist') ensurePlaylist(s.pl.id)
    if (s.k === 'speakers') p.refreshDevices()
    if (s.k === 'now') setNpMode('progress')
    setDir('push')
    setStack((st) => [...st, mk(s)])
  }
  const pop = () => {
    setDir('pop')
    setStack((st) => (st.length > 1 ? st.slice(0, -1) : st))
  }
  const goNow = () => {
    setNpMode('progress')
    setDir('push')
    setStack((st) => (st[st.length - 1].s.k === 'now' ? st : [...st, mk({ k: 'now' })]))
  }
  const setTop = (f: (e: Entry) => Entry) => setStack((st) => [...st.slice(0, -1), f(st[st.length - 1])])

  useEffect(() => {
    if (!p.needDevice) return
    p.refreshDevices()
    setDir('push')
    setStack((st) => {
      const t = st[st.length - 1]
      if (t.s.k === 'speakers') return [...st.slice(0, -1), { ...t, s: { k: 'speakers', playOn: true } }]
      return [...st, mk({ k: 'speakers', playOn: true })]
    })
  }, [p.needDevice]) // eslint-disable-line react-hooks/exhaustive-deps

  // Spotify search results
  useEffect(() => {
    if (screen.k !== 'spotify') return
    if (results?.q === screen.q) return
    spotifySearch(screen.q)
      .then((r) => setResults({ q: screen.q, tracks: r.tracks }))
      .catch((e) => {
        setResults({ q: screen.q, tracks: [] })
        p.say(e.message)
      })
  }, [screen]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- playback ----------
  const play = (list: Track[], i: number, context?: string) => {
    if (!list.length) return
    queue.current = list
    p.playList(list, i, context)
    goNow()
  }
  const playAlbum = (a: Album) => {
    const list = tracksOfAlbum(a)
    if (!a.uri || isDemo) return play(list, 0) // from a data export
    queue.current = list
    p.playContext(a.uri, list[0])
    goNow()
  }
  const shuffleSongs = () => {
    if (!songs.length) return p.say('No songs yet')
    if (!p.shuffle) p.toggleShuffle()
    play(songs, Math.floor(Math.random() * songs.length))
  }

  const playingUri = p.track?.uri ?? null
  const nowMark = (t: Track) => (t.uri === playingUri ? <Speaker big /> : undefined)
  const songList = (title: string, list: Track[], ctx?: string, empty?: string): ListDef => ({
    title,
    n: list.length,
    empty,
    row: (i) => ({ label: list[i].name, right: nowMark(list[i]), act: () => play(list, i, ctx) }),
  })

  const speakers = useMemo(() => {
    const out: { label: string; active: boolean; act: () => void }[] = []
    const done = (pick: () => void) => {
      pick()
      const wasPlayOn = screen.k === 'speakers' && screen.playOn
      setDir('pop')
      setStack((st) => {
        const rest = st.slice(0, -1)
        if ((wasPlayOn || p.track) && rest[rest.length - 1]?.s.k !== 'now') rest.push(mk({ k: 'now' }))
        return rest.length ? rest : [mk({ k: 'root' })]
      })
    }
    for (const s of p.speakers) out.push({ label: s.label, active: s.active, act: () => done(s.pick) })
    return out
  }, [p, screen]) // eslint-disable-line react-hooks/exhaustive-deps

  const defFor = (s: Screen): ListDef | null => {
    switch (s.k) {
      case 'root': {
        const items: Row[] = [
          { label: 'Music', chev: true, act: () => push({ k: 'music' }) },
          { label: 'Cover Flow', chev: true, act: () => push({ k: 'coverflow' }) },
          { label: 'Shuffle Songs', act: shuffleSongs },
          { label: 'Speakers', chev: true, act: () => push({ k: 'speakers' }) },
          ...(props.onCar ? [{ label: 'Car Mode', act: props.onCar }] : []),
        ]
        if (p.track) items.push({ label: 'Now Playing', chev: true, act: goNow })
        return { title: 'iPod', n: items.length, row: (i) => items[i] }
      }
      case 'music': {
        const items: Row[] = [
          { label: 'Playlists', chev: true, act: () => push({ k: 'playlists' }) },
          { label: 'Artists', chev: true, act: () => push({ k: 'artists' }) },
          { label: 'Albums', chev: true, act: () => push({ k: 'albums' }) },
          { label: 'Songs', chev: true, act: () => push({ k: 'songs' }) },
          { label: 'Search', chev: true, act: () => push({ k: 'search' }) },
        ]
        return { title: 'Music', n: items.length, row: (i) => items[i] }
      }
      case 'playlists':
      case 'folder': {
        const { folders, playlists } = props.folders.inside(s.k === 'folder' ? s.id : null)
        const items: Row[] = [
          ...folders.map((f): Row => ({ label: f.name, right: <span className="ip-folder"><FolderIcon size={32} /></span>, chev: true, act: () => push({ k: 'folder', id: f.id, name: f.name }) })),
          ...playlists.map((pl): Row => ({ label: pl.name, chev: true, act: () => push({ k: 'playlist', pl }) })),
        ]
        return { title: s.k === 'folder' ? s.name : 'Playlists', n: items.length, empty: s.k === 'folder' ? 'Empty folder' : loading ?? 'No playlists', row: (i) => items[i] }
      }
      case 'playlist':
        return songList(s.pl.name, plTracks[s.pl.id] ?? [], s.pl.uri, 'Loading…')
      case 'artists':
        return {
          title: 'Artists',
          az: true,
          n: artists.length,
          empty: loading ?? 'No artists',
          row: (i) => ({ label: artists[i], chev: true, act: () => push({ k: 'artist', name: artists[i] }) }),
        }
      case 'artist': {
        const albs = artistAlbums
        return {
          title: s.name,
          n: albs.length + 1,
          row: (i) =>
            i === 0
              ? { label: 'All Songs', chev: true, act: () => push({ k: 'artistSongs', name: s.name }) }
              : { label: albs[i - 1].name, chev: true, act: () => push({ k: 'album', album: albs[i - 1] }) },
        }
      }
      case 'artistSongs':
        return songList(s.name, artistTracks)
      case 'albums':
        return {
          title: 'Albums',
          az: true,
          n: albums.length,
          empty: loading ?? 'No albums',
          row: (i) => ({ label: albums[i].name, sub: albums[i].artist, chev: true, act: () => push({ k: 'album', album: albums[i] }) }),
        }
      case 'album':
        return songList(s.album.name, tracksOfAlbum(s.album), s.album.uri || undefined, 'Loading…')
      case 'songs':
        return { ...songList('Songs', songs, undefined, loading ?? 'No songs'), az: true }
      case 'spotify': {
        const list = results?.q === s.q ? results.tracks : null
        if (!list) return { title: 'Spotify', n: 0, empty: 'Searching…', row: () => ({ label: '' }) }
        return {
          title: 'Spotify',
          n: list.length,
          empty: 'No results',
          row: (i) => ({ label: list[i].name, sub: list[i].artist, right: nowMark(list[i]), act: () => play(list, i) }),
        }
      }
      case 'speakers':
        return {
          title: s.playOn ? 'Play On' : 'Speakers',
          n: speakers.length,
          empty: 'No speakers found',
          row: (i) => ({ label: speakers[i].label, right: speakers[i].active ? <Speaker big /> : undefined, act: speakers[i].act }),
        }
      default:
        return null
    }
  }

  const searchDef: ListDef = {
    title: 'Search',
    n: (query.trim() ? 1 : 0) + localMatches.length,
    empty: 'Type with the wheel',
    row: (i) => {
      const q = query.trim()
      if (q && i === 0) return { label: `Search Spotify for “${q}”`, chev: true, act: () => push({ k: 'spotify', q }) }
      const k = i - (q ? 1 : 0)
      const t = localMatches[k]
      return { label: t.name, sub: t.artist, right: nowMark(t), act: () => play(localMatches, k) }
    },
  }

  // ---------- now playing actions ----------
  const dur = p.duration || p.track?.duration || 0
  const scrubBy = (d: number) => {
    const base = scrubRef.current ?? p.livePosition()
    const pos = clamp(base + d * 5000, 0, Math.max(0, dur - 1000))
    scrubRef.current = pos
    setScrubPos(pos)
    clearTimeout(scrubTimers.current.commit)
    clearTimeout(scrubTimers.current.idle)
    scrubTimers.current.commit = window.setTimeout(() => {
      if (scrubRef.current !== null) p.seek(scrubRef.current)
      scrubRef.current = null
      setScrubPos(null)
    }, 500)
    scrubTimers.current.idle = window.setTimeout(() => setNpMode((m) => (m === 'scrub' ? 'progress' : m)), 4000)
  }
  useEffect(() => () => clearTimeout(scrubTimers.current.idle), [])

  // ---------- input ----------
  /** Shows the big letter for a moment while flying through a long list. */
  const flash = (text: string) => {
    setLetter(text)
    clearTimeout(letterTimer.current)
    letterTimer.current = window.setTimeout(() => setLetter(null), 700)
  }
  const turn = (clicks: number, speed = 0) => {
    click()
    let d = clicks
    switch (screen.k) {
      case 'coverflow': {
        const n = flowAlbums.length
        const by = rowsPerClick(speed, n)
        const i = clamp(cover + d * by, 0, Math.max(0, n - 1))
        setCover(i)
        if (by > 3 && flowAlbums[i]) flash(initial(flowAlbums[i].artist))
        return
      }
      case 'search':
        if (searchFocus === 'letters') setCharIdx((c) => c + d)
        else setSearchSel((e) => moveSel(e, d, searchDef.n, SEARCH_ROWS))
        return
      case 'now':
        if (npMode === 'scrub') return scrubBy(d)
        if (npMode === 'opts') return setOptsSel((o) => clamp(o + d, 0, 2))
        if (Date.now() - volAt > 1500) volRef.current = p.volume
        volRef.current = clamp(Math.round(volRef.current + d * 4), 0, 100)
        // Some speakers keep their volume to themselves; then a message says so instead of the bar.
        if (p.setVolume(volRef.current) !== false) setVolAt(Date.now())
        return
      default: {
        const def = defFor(screen)
        if (!def?.n) return
        const by = rowsPerClick(speed, def.n)
        d *= by
        const next = moveSel(top, d, def.n, ROWS)
        setTop(() => next)
        if (by > 3 && def.az) flash(initial(def.row(next.sel).label))
      }
    }
  }

  /** Holding MENU goes all the way back, as on the real one. */
  const hold = (b: Btn) => {
    if (b !== 'menu' || screen.k === 'root') return
    click()
    if (p.needDevice) p.dismissNeedDevice()
    setNpMode('progress')
    setDir('pop')
    setStack((st) => st.slice(0, 1))
  }

  const press = (b: Btn) => {
    click()
    if (b === 'prev') return p.track && p.previous()
    if (b === 'next') return p.track && p.next()
    if (b === 'play') {
      if (screen.k === 'coverflow' && flowAlbums[cover]) return playAlbum(flowAlbums[cover])
      if (p.track) return p.togglePlay()
      return
    }
    if (b === 'menu') {
      if (screen.k === 'root') return
      if (screen.k === 'search' && searchFocus === 'results') return setSearchFocus('letters')
      if (screen.k === 'speakers' && screen.playOn && p.needDevice) p.dismissNeedDevice()
      if (screen.k === 'now') setNpMode('progress')
      return pop()
    }
    // select
    switch (screen.k) {
      case 'coverflow': {
        const a = flowAlbums[cover]
        if (a) push({ k: 'album', album: a })
        return
      }
      case 'search': {
        if (searchFocus === 'results') {
          const n = searchDef.n
          if (n) searchDef.row(clamp(searchSel.sel, 0, n - 1)).act?.()
          return
        }
        const c = CHARS[mod(charIdx, CHARS.length)]
        if (c === 'DONE') {
          if (searchDef.n) setSearchFocus('results')
          return
        }
        setQuery((q) => (c === 'DEL' ? q.slice(0, -1) : (q + c).replace(/^ +/, '')))
        setSearchSel(mk({ k: 'search' }))
        return
      }
      case 'now':
        if (npMode === 'progress') {
          if (!p.track) return
          scrubRef.current = null
          setNpMode('scrub')
          clearTimeout(scrubTimers.current.idle)
          scrubTimers.current.idle = window.setTimeout(() => setNpMode((m) => (m === 'scrub' ? 'progress' : m)), 4000)
        } else if (npMode === 'scrub') {
          setNpMode('opts')
          setOptsSel(0)
        } else {
          if (optsSel === 0) p.toggleShuffle()
          else if (optsSel === 1) p.cycleRepeat()
          else setNpMode('progress')
        }
        return
      default: {
        const def = defFor(screen)
        if (def?.n) def.row(clamp(top.sel, 0, def.n - 1)).act?.()
      }
    }
  }

  // The wheel and keyboard always call the latest handlers.
  const typeChar = (c: string) => {
    if (screen.k !== 'search') return false
    setQuery((q) => q + c.toUpperCase())
    setSearchFocus('letters')
    setSearchSel(mk({ k: 'search' }))
    return true
  }
  const h = useRef({ turn, press, hold, typeChar })
  h.current = { turn, press, hold, typeChar }
  // Draw each click of the wheel before the next input is handled. Otherwise a press right after a
  // turn could still see the old highlight and open the row above.
  const now = useCallback((f: () => void) => flushSync(f), [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      ensureAudio()
      if (/^[a-z0-9]$/i.test(e.key) && h.current.typeChar(e.key)) return e.preventDefault()
      const map: Record<string, () => void> = {
        ArrowDown: () => h.current.turn(1),
        ArrowUp: () => h.current.turn(-1),
        ArrowLeft: () => h.current.press('prev'),
        ArrowRight: () => h.current.press('next'),
        Enter: () => h.current.press('select'),
        Escape: () => h.current.press('menu'),
        Backspace: () => h.current.press('menu'),
        ' ': () => h.current.press('play'),
      }
      const f = map[e.key]
      if (f) {
        e.preventDefault()
        f()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const wheelAcc = useRef(0)
  const onWheel = (e: React.WheelEvent) => {
    if ((e.target as Element).closest?.('.cf-stage')) return
    wheelAcc.current += e.deltaY
    const steps = Math.trunc(wheelAcc.current / 40)
    if (steps) {
      wheelAcc.current -= steps * 40
      h.current.turn(steps)
    }
  }

  // ---------- screen body ----------
  let title = ''
  let body: React.ReactNode
  let bare = false
  const def = defFor(screen)

  if (def) {
    title = def.title
    const list = (
      <MenuList
        def={def}
        entry={top}
        rows={ROWS}
        onScroll={(d) => setTop((e) => scrollBy(e, d, def.n, ROWS))}
        onTap={(i) => {
          setTop((e) => moveSel(e, i - e.sel, def.n, ROWS))
          def.row(i).act?.()
        }}
      />
    )
    body = screen.k === 'root' ? <div className="ip-split">{list}<RootArt p={p} albums={flowAlbums} /></div> : list
  } else if (screen.k === 'coverflow') {
    bare = true
    body = (
      <div className="ip-cf">
        <CoverFlow
          albums={flowAlbums}
          index={Math.min(cover, Math.max(0, flowAlbums.length - 1))}
          setIndex={(i) => {
            setCover(i)
          }}
          onPlay={(i) => flowAlbums[i] && push({ k: 'album', album: flowAlbums[i] })}
        />
      </div>
    )
  } else if (screen.k === 'search') {
    title = 'Search'
    body = (
      <div className="ip-search">
        <div className="ip-q">
          <span>{query}</span>
          {searchFocus === 'letters' && <i className="ip-caret" />}
        </div>
        <div className="ip-search-res">
          <MenuList
            def={searchDef}
            entry={searchSel}
            rows={SEARCH_ROWS}
            hideSel={searchFocus !== 'results'}
            onTap={(i) => {
              setSearchFocus('results')
              setSearchSel((e) => moveSel(e, i - e.sel, searchDef.n, SEARCH_ROWS))
              searchDef.row(i).act?.()
            }}
          />
        </div>
        <div className={`ip-letters${searchFocus === 'letters' ? '' : ' off'}`}>
          {Array.from({ length: 15 }, (_, j) => {
            const off = j - 7
            const k = charIdx + off
            const c = CHARS[mod(k, CHARS.length)]
            return (
              <span
                key={k}
                className={`ip-ch${off === 0 ? ' on' : ''}${c.length > 1 ? ' word' : ''}`}
                style={{ left: `calc(50% + ${off * 9 - 4.5}cqw)` }}
                onClick={() => {
                  setSearchFocus('letters')
                  setCharIdx(k)
                }}
              >
                {c === ' ' ? '␣' : c === 'DONE' ? 'Done' : c}
              </span>
            )
          })}
        </div>
      </div>
    )
  } else {
    title = 'Now Playing'
    const idx = p.track ? queue.current.findIndex((t) => t.uri === p.track!.uri) : -1
    body = (
      <NowPlaying
        p={p}
        of={idx >= 0 ? `${idx + 1} of ${queue.current.length}` : ''}
        mode={npMode}
        scrubPos={scrubPos}
        volAt={volAt}
        optsSel={optsSel}
        onSeek={(ms) => p.seek(ms)}
        onOpt={(i) => {
          click()
          setOptsSel(i)
          if (i === 0) p.toggleShuffle()
          else if (i === 1) p.cycleRepeat()
          else setNpMode('progress')
        }}
      />
    )
  }

  // The old screen slides out as the new one slides in. It's only a picture by then: the new
  // screen takes input from its first frame.
  const shown = useRef<{ id: number; body: React.ReactNode } | null>(null)
  if (shown.current && shown.current.id !== top.id && leaving?.id !== shown.current.id && dir !== 'none') setLeaving(shown.current)
  useEffect(() => {
    // In case the animation never reports back (page hidden, reduced motion).
    if (!leaving) return
    const t = setTimeout(() => setLeaving(null), 400)
    return () => clearTimeout(t)
  }, [leaving])
  useEffect(() => {
    shown.current = { id: top.id, body: bare ? <div className="ip-cf" /> : body }
  })

  return (
    <div className="ipod" onWheel={onWheel} onPointerDownCapture={ensureAudio}>
      <div className="ip-bezel">
        <div className="ip-lcd">
          {!bare && (
            <header className="ip-titlebar">
              <span className="ip-tb-l">{p.track ? p.playing ? <PlayGlyph c="#3a7fd8" /> : <PauseGlyph c="#3a7fd8" /> : null}</span>
              <h1>{title}</h1>
              <span className="ip-tb-r">
                <Battery />
              </span>
            </header>
          )}
          <div className={`ip-view${bare ? ' bare' : ''}`}>
            {leaving && (
              <div key={leaving.id} className={`ip-pane out ${dir}`} onAnimationEnd={(e) => e.target === e.currentTarget && setLeaving(null)}>
                {leaving.body}
              </div>
            )}
            <div key={top.id} className={`ip-pane ${dir}`}>
              {body}
            </div>
            {letter && <div className="ip-letter">{letter}</div>}
          </div>
          {p.message && <div className="ip-toast">{p.message}</div>}
          <div className="ip-glare" />
        </div>
      </div>
      <div className="ip-wheelzone">
        <Wheel onTurn={(d, v) => now(() => h.current.turn(d, v))} onPress={(b) => now(() => h.current.press(b))} onHold={(b) => now(() => h.current.hold(b))} />
      </div>
    </div>
  )
}

// ---------------- list ----------------
function MenuList({ def, entry, rows, onTap, onScroll, hideSel }: { def: ListDef; entry: Entry; rows: number; onTap: (i: number) => void; onScroll?: (d: number) => void; hideSel?: boolean }) {
  const drag = useRef<{ y: number; h: number; moved: boolean } | null>(null)
  const n = def.n
  if (!n) return <div className="ip-empty">{def.empty ?? 'Empty'}</div>
  const sel = clamp(entry.sel, 0, n - 1)
  let top = clamp(entry.top, 0, Math.max(0, n - rows))
  if (sel < top) top = sel
  if (sel >= top + rows) top = sel - rows + 1
  const els = []
  for (let i = top; i < Math.min(n, top + rows); i++) {
    const r = def.row(i)
    const on = i === sel && !hideSel
    els.push(
      <div key={i} className={`ip-row${on ? ' sel' : ''}`} onClick={() => onTap(i)}>
        <span className="ip-label">
          {r.label}
          {r.sub && <small> {r.sub}</small>}
        </span>
        {r.right && <span className="ip-right">{r.right}</span>}
        {r.chev && <span className="ip-chev">›</span>}
      </div>,
    )
  }
  const scroll = n > rows
  // A finger on the screen scrolls the list too.
  const onPointerDown = (e: React.PointerEvent) => (drag.current = { y: e.clientY, h: e.currentTarget.clientHeight / rows, moved: false })
  const onPointerMove = (e: React.PointerEvent) => {
    const g = drag.current
    if (!g || !onScroll || !scroll || e.buttons === 0) return
    const d = Math.trunc((g.y - e.clientY) / g.h)
    if (!d) return
    g.y -= d * g.h
    g.moved = true
    onScroll(d)
  }
  return (
    <div
      className={`ip-list${scroll ? ' scrolls' : ''}`}
      style={{ '--rows': rows } as React.CSSProperties}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onClickCapture={(e) => drag.current?.moved && e.stopPropagation()}
    >
      <div className="ip-rows">{els}</div>
      {scroll && (
        <div className="ip-sbar">
          <div className="ip-sthumb" style={{ top: `${(top / n) * 100}%`, height: `${Math.max(6, (rows / n) * 100)}%` }} />
        </div>
      )}
    </div>
  )
}

// ---------------- root art (nano 3G split screen) ----------------
function RootArt({ p, albums }: { p: Player; albums: Album[] }) {
  const [i, setI] = useState(() => Math.floor(Math.random() * 1000))
  useEffect(() => {
    if (p.track) return
    const id = setInterval(() => setI((x) => x + 1), 7000)
    return () => clearInterval(id)
  }, [p.track])
  const a = p.track?.album ?? (albums.length ? albums[i % albums.length] : null)
  const src = a?.imageLarge ?? a?.image
  return (
    <div className="ip-rootart">
      {src ? <img key={src} src={src} alt="" /> : <div className="ip-rootart-blank" />}
    </div>
  )
}

// ---------------- now playing ----------------
function NowPlaying({
  p,
  of,
  mode,
  scrubPos,
  volAt,
  optsSel,
  onSeek,
  onOpt,
}: {
  p: Player
  of: string
  mode: NpMode
  scrubPos: number | null
  volAt: number
  optsSel: number
  onSeek: (ms: number) => void
  onOpt: (i: number) => void
}) {
  const [, tick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 250)
    return () => clearInterval(id)
  }, [])
  const t = p.track
  if (!t) return <div className="ip-empty">Not Playing</div>
  const dur = p.duration || t.duration || 0
  const pos = Math.min(dur, scrubPos ?? p.livePosition())
  const pct = dur ? (pos / dur) * 100 : 0
  const art = t.album.imageLarge ?? t.album.image

  let bottom: React.ReactNode
  if (mode === 'opts') {
    const rows = [
      ['Shuffle', p.shuffle ? 'Songs' : 'Off'],
      ['Repeat', p.repeat === 'off' ? 'Off' : p.repeat === 'track' ? 'One' : 'All'],
      ['Done', ''],
    ]
    bottom = (
      <div className="np-opts">
        {rows.map(([k, v], i) => (
          <div key={k} className={`np-opt${i === optsSel ? ' sel' : ''}`} onClick={() => onOpt(i)}>
            <span>{k}</span>
            <b>{v}</b>
          </div>
        ))}
      </div>
    )
  } else if (Date.now() - volAt < 1500 && mode === 'progress') {
    bottom = (
      <div className="np-vol">
        <Speaker />
        <div className="np-bar">
          <div className="np-fill" style={{ width: `${p.volume}%` }} />
        </div>
        <Speaker big />
      </div>
    )
  } else {
    bottom = (
      <div
        className="np-prog"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          if (dur) onSeek(clamp((e.clientX - r.left) / r.width, 0, 1) * dur)
        }}
      >
        <div className={`np-bar${mode === 'scrub' ? ' scrub' : ''}`}>
          <div className="np-fill" style={{ width: `${pct}%` }} />
          {mode === 'scrub' && <i className="np-diamond" style={{ left: `${pct}%` }} />}
        </div>
        <div className="np-times">
          <span>{fmt(pos)}</span>
          <span>-{fmt(Math.max(0, dur - pos))}</span>
        </div>
      </div>
    )
  }

  return (
    <div className="np">
      <div className="np-of">{of}</div>
      <div className="np-mid">
        <div className="np-art">{art ? <img src={art} alt="" /> : <div className="np-noart" />}</div>
        <div className="np-text">
          <b>{t.name}</b>
          <span>{t.artist}</span>
          <span>{t.album.name}</span>
        </div>
      </div>
      <div className="np-bottom">{bottom}</div>
    </div>
  )
}

// ---------------- click wheel ----------------
function Wheel({ onTurn, onPress, onHold }: { onTurn: (clicks: number, degPerSec: number) => void; onPress: (b: Btn) => void; onHold: (b: Btn) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const g = useRef<{ id: number; cx: number; cy: number; last: number; acc: number; at: number; speed: number; turned: boolean; zone: Btn; timer: number } | null>(null)
  const [down, setDown] = useState<Btn | null>(null)
  useEffect(() => () => clearTimeout(g.current?.timer), [])

  const angle = (cx: number, cy: number, x: number, y: number) => (Math.atan2(y - cy, x - cx) * 180) / Math.PI

  const onPointerDown = (e: React.PointerEvent) => {
    if (g.current) return // a second finger doesn't take over
    const r = ref.current!.getBoundingClientRect()
    const cx = r.left + r.width / 2
    const cy = r.top + r.height / 2
    const dx = e.clientX - cx
    const dy = e.clientY - cy
    const zone: Btn = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'next' : 'prev') : dy < 0 ? 'menu' : 'play'
    try {
      ref.current!.setPointerCapture(e.pointerId)
    } catch {
      /* synthetic pointers can't be captured */
    }
    const timer = window.setTimeout(() => {
      const s = g.current
      if (!s || s.turned || zone !== 'menu') return
      s.turned = true // used up: letting go does nothing more
      setDown(null)
      onHold(zone)
    }, 650)
    g.current = { id: e.pointerId, cx, cy, last: angle(cx, cy, e.clientX, e.clientY), acc: 0, at: performance.now(), speed: 0, turned: false, zone, timer }
    setDown(zone)
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const s = g.current
    if (!s || s.id !== e.pointerId) return
    const a = angle(s.cx, s.cy, e.clientX, e.clientY)
    let d = a - s.last
    if (d > 180) d -= 360
    if (d < -180) d += 360
    s.last = a
    s.acc += d
    const now = performance.now()
    const dt = Math.max(1, now - s.at)
    s.at = now
    // Smoothed over about 80 ms, so one jumpy sample doesn't leap through the list.
    s.speed += (Math.abs(d) / (dt / 1000) - s.speed) * Math.min(1, dt / 80)
    const steps = Math.trunc(s.acc / STEP_DEG)
    if (steps) {
      s.acc -= steps * STEP_DEG
      if (!s.turned) setDown(null)
      s.turned = true
      onTurn(steps, s.speed)
    }
  }
  const end = (e: React.PointerEvent, cancel?: boolean) => {
    const s = g.current
    if (!s || s.id !== e.pointerId) return
    clearTimeout(s.timer)
    g.current = null
    setDown(null)
    // Anything that didn't move the wheel a click is a press, however much the thumb rolled.
    if (!cancel && !s.turned) onPress(s.zone)
  }

  return (
    <div
      className="ip-wheel"
      ref={ref}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => end(e)}
      onPointerCancel={(e) => end(e, true)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <span className={`ip-wl menu${down === 'menu' ? ' down' : ''}`}>MENU</span>
      <span className={`ip-wl prev${down === 'prev' ? ' down' : ''}`}>
        <SkipGlyph back />
      </span>
      <span className={`ip-wl next${down === 'next' ? ' down' : ''}`}>
        <SkipGlyph />
      </span>
      <span className={`ip-wl play${down === 'play' ? ' down' : ''}`}>
        <svg viewBox="0 0 22 12" className="ip-wl-skip">
          <path d="M1 1v10l8-5z" fill="currentColor" />
          <rect x="12" y="1" width="2.6" height="10" fill="currentColor" />
          <rect x="17" y="1" width="2.6" height="10" fill="currentColor" />
        </svg>
      </span>
      <button
        className="ip-center"
        aria-label="Select"
        onPointerDown={(e) => {
          e.stopPropagation()
          e.currentTarget.classList.add('down')
        }}
        onPointerUp={(e) => {
          e.stopPropagation()
          e.currentTarget.classList.remove('down')
          onPress('select')
        }}
        onPointerLeave={(e) => e.currentTarget.classList.remove('down')}
        onPointerCancel={(e) => e.currentTarget.classList.remove('down')}
      />
    </div>
  )
}
