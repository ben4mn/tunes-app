import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  getAlbumTracks,
  getLikedPage,
  getMe,
  getPlaylists,
  getPlaylistTracks,
  getRecentlyPlayed,
  getSavedAlbums,
  getSavedAlbumsHead,
  onCooldown,
  search,
  waitForCooldown,
  whenText,
  cooldownUntil,
  type LikedPage,
  type Album,
  type ApiError,
  type Playlist,
  type Track,
} from './spotify/api'
import { handleRedirect, isLoggedIn, logout } from './spotify/auth'
import { cacheGet, cacheSet } from './spotify/cache'
import { useFolders } from './folders'
import { usePlayer } from './spotify/usePlayer'
import { fetchLibrary, info as storeInfo, putLibrary, signInUrl, whoami, type LikedSource, type StoredLibrary } from './spotify/store'
import { isExportAlbum, readExportFile } from './spotify/exportImport'
import { demoLibrary, isDemo } from './demo'
import { AlbumGrid } from './components/AlbumGrid'
import { IPod } from './components/ipod/IPod'
import { CarMode } from './components/car/CarMode'
import { BottomBar } from './components/BottomBar'
import { CoverFlow } from './components/CoverFlow'
import { Login } from './components/Login'
import { Sidebar, sameSource, type Source } from './components/Sidebar'
import { Toolbar, type ViewMode } from './components/Toolbar'
import { TrackList, type Sort } from './components/TrackList'

type SavedAlbum = Album & { addedAt: string }

// ?nosync: show the cached/stored library without asking Spotify for liked songs, albums or
// playlists (for testing while Spotify's quota is used up).
const noSync = new URLSearchParams(location.search).has('nosync')

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })
const stripThe = (s: string) => s.replace(/^the\s+/i, '')

function sortTracks(list: Track[], sort: Sort) {
  if (sort.key === 'default') return list
  const k = sort.key
  const val = (t: Track): string | number =>
    k === 'name' ? t.name : k === 'time' ? t.duration : k === 'artist' ? stripThe(t.artist) : k === 'album' ? stripThe(t.album.name) : t.addedAt ?? ''
  return [...list].sort((a, b) => {
    const x = val(a)
    const y = val(b)
    let c = typeof x === 'number' ? x - (y as number) : collator.compare(x, y as string)
    // within an artist/album, keep album track order
    if (c === 0 && (k === 'artist' || k === 'album')) {
      c = collator.compare(a.album.name, b.album.name) || (a.discNumber ?? 0) - (b.discNumber ?? 0) || (a.trackNumber ?? 0) - (b.trackNumber ?? 0)
      return c
    }
    return c * sort.dir
  })
}

function summarize(tracks: Track[]) {
  const ms = tracks.reduce((s, t) => s + t.duration, 0)
  // Songs imported from a Spotify data export have no durations.
  if (!ms && tracks.length) return `${tracks.length.toLocaleString()} ${tracks.length === 1 ? 'song' : 'songs'}`
  const h = ms / 3_600_000
  const time = h >= 24 ? `${(h / 24).toFixed(1)} days` : h >= 1 ? `${h.toFixed(1)} hours` : `${Math.round(ms / 60000)} minutes`
  return `${tracks.length.toLocaleString()} ${tracks.length === 1 ? 'song' : 'songs'}, ${time}`
}

function uniqueAlbums(tracks: Track[]) {
  const seen = new Map<string, Album>()
  for (const t of tracks) if (!seen.has(t.album.id)) seen.set(t.album.id, t.album)
  return [...seen.values()]
}

const narrowQuery = window.matchMedia('(max-width: 820px)')
function useNarrow() {
  const [narrow, setNarrow] = useState(narrowQuery.matches)
  useEffect(() => {
    const on = () => setNarrow(narrowQuery.matches)
    narrowQuery.addEventListener('change', on)
    return () => narrowQuery.removeEventListener('change', on)
  }, [])
  return narrow
}

const likedWaitMsg = (until: number) =>
  until - Date.now() > 3_600_000
    ? `Spotify's daily limit for Tunes is used up. Liked songs load ${whenText(until)}; playlists and playback still work.`
    : `Spotify asked Tunes to slow down. Liked songs carry on loading ${whenText(until)}.`

export default function App() {
  const [authError, setAuthError] = useState<string | null>(null)
  const [authed, setAuthed] = useState<boolean | null>(null)

  useEffect(() => {
    handleRedirect().then((err) => {
      setAuthError(err)
      setAuthed(isDemo || isLoggedIn())
    })
  }, [])

  if (authed === null) return null
  if (!authed) return <Login error={authError} />
  return <Library />
}

function Library() {
  const likedRef = useRef<Track[]>([])
  const p = usePlayer(likedRef)
  const [me, setMe] = useState<{ id: string; display_name: string } | null>(null)
  const [liked, setLiked] = useState<Track[]>([])
  useEffect(() => {
    likedRef.current = liked
  }, [liked])
  const [albums, setAlbums] = useState<SavedAlbum[]>([])
  const [playlists, setPlaylists] = useState<Playlist[]>([])
  const [plTracks, setPlTracks] = useState<Record<string, Track[]>>({})
  const [albumTracks, setAlbumTracks] = useState<Record<string, Track[]>>({})
  const [recent, setRecent] = useState<Track[]>([])
  const [results, setResults] = useState<{ q: string; tracks: Track[]; albums: Album[] }>({ q: '', tracks: [], albums: [] })
  const [loading, setLoading] = useState<string | null>(null)
  const [likedSource, setLikedSource] = useState<LikedSource | null>(null)
  const [synced, setSynced] = useState<boolean | null>(null)
  const [syncHint, setSyncHint] = useState(false)
  const folders = useFolders(playlists, synced)

  const [source, setSourceRaw] = useState<Source>({ kind: 'music' })
  // Narrow screens (a phone, or the Duo folded shut) keep their own view: Cover Flow by default.
  const narrow = useNarrow()
  const viewKey = narrow ? 'tunes.view.narrow' : 'tunes.view'
  const [views, setViews] = useState<Record<string, ViewMode>>(() => ({
    'tunes.view': (localStorage.getItem('tunes.view') as ViewMode) || 'coverflow',
    'tunes.view.narrow': (localStorage.getItem('tunes.view.narrow') as ViewMode) || 'coverflow',
  }))
  const view = views[viewKey]
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>({ key: 'default', dir: 1 })
  const [selected, setSelected] = useState(-1)
  const [cover, setCover] = useState(0)
  const [revealKey, setRevealKey] = useState(0)
  const [showArtwork, setShowArtwork] = useState(() => localStorage.getItem('tunes.art') !== '0')
  const [menuOpen, setMenuOpen] = useState(false)
  const [car, setCarRaw] = useState(() => new URLSearchParams(location.search).has('car') || localStorage.getItem('tunes.car') === '1')
  const setCar = (on: boolean) => {
    setCarRaw(on)
    localStorage.setItem('tunes.car', on ? '1' : '0')
  }
  const [playingContext, setPlayingContext] = useState<string | null>(null)

  const setView = (v: ViewMode) => {
    setViews((s) => ({ ...s, [viewKey]: v }))
    localStorage.setItem(viewKey, v)
  }

  // ---------- shared library store (optional) ----------
  /** Local library as the store wants it, or null if there are no liked songs yet. */
  const localLibrary = async (): Promise<StoredLibrary | null> => {
    const [l, total, src, al, stamp, pl, at] = await Promise.all([
      cacheGet<Track[]>('liked'),
      cacheGet<number>('likedTotal'),
      cacheGet<LikedSource>('likedSource'),
      cacheGet<SavedAlbum[]>('albums'),
      cacheGet<string>('albumsStamp'),
      cacheGet<Playlist[]>('playlists'),
      cacheGet<number>('libAt'),
    ])
    if (!l?.length) return null
    return { liked: l, likedTotal: total ?? -1, likedSource: src ?? 'spotify', albums: al ?? [], albumsStamp: stamp ?? '', playlists: pl ?? [], updatedAt: at ?? 0 }
  }

  /** Uploads the local library if the store lacks it or has an older/weaker copy. */
  const pushIfNewer = async () => {
    if (!storeInfo.signedIn || isDemo) return
    const local = await localLibrary()
    if (!local) return
    const has = storeInfo.has
    const better =
      !has ||
      (has.likedSource === 'export' && local.likedSource === 'spotify') ||
      (has.likedSource === local.likedSource && local.updatedAt > has.updatedAt)
    if (!better) return
    if (!local.updatedAt) {
      local.updatedAt = Date.now()
      await cacheSet('libAt', local.updatedAt)
    }
    const etag = await putLibrary(local)
    if (etag) cacheSet('storeEtag', etag)
  }
  const pushTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const schedulePush = () => {
    clearTimeout(pushTimer.current)
    pushTimer.current = setTimeout(() => void pushIfNewer(), 3000)
  }
  /** Marks the local library as changed by a live Spotify sync just now. */
  const touch = () => cacheSet('libAt', Date.now())

  /**
   * On start: if signed in to the store, take the stored library when it's newer than ours
   * (or we have none), so a new device doesn't reload every liked song from Spotify.
   */
  const reconcileStore = async () => {
    const ok = await whoami()
    setSynced(ok)
    if (ok === null) return
    if (!ok) {
      if (!localStorage.getItem('tunes.syncHint')) {
        localStorage.setItem('tunes.syncHint', '1')
        setSyncHint(true)
      }
      return
    }
    const local = await localLibrary()
    let res
    try {
      res = await fetchLibrary(local ? await cacheGet<string>('storeEtag') : undefined)
    } catch {
      return
    }
    const lib = res.lib
    if (lib?.liked?.length) {
      const adopt =
        !local ||
        (local.likedSource === 'export' && lib.likedSource === 'spotify') ||
        (local.likedSource === lib.likedSource && lib.updatedAt > local.updatedAt)
      if (adopt) {
        setLiked(lib.liked)
        setLikedSource(lib.likedSource)
        if (lib.albums?.length) setAlbums(lib.albums)
        if (lib.playlists?.length) setPlaylists(lib.playlists)
        await Promise.all([
          cacheSet('liked', lib.liked),
          cacheSet('likedTotal', lib.likedTotal),
          cacheSet('likedSource', lib.likedSource),
          lib.albums?.length ? cacheSet('albums', lib.albums) : null,
          lib.albums?.length ? cacheSet('albumsStamp', lib.albumsStamp) : null,
          lib.playlists?.length ? cacheSet('playlists', lib.playlists) : null,
          cacheSet('libAt', lib.updatedAt),
          cacheSet('likedPartial', null),
          res.etag ? cacheSet('storeEtag', res.etag) : null,
        ])
      }
    }
    await pushIfNewer()
  }

  const importExport = async (file: File) => {
    setLoading('Reading Spotify data…')
    try {
      const list = await readExportFile(file)
      if (!list.length) return p.say('No songs found in that file.')
      const local = await localLibrary()
      if ((local && local.likedSource === 'spotify') || storeInfo.has?.likedSource === 'spotify')
        return p.say(`Read ${list.length.toLocaleString()} songs, but your liked songs from Spotify are already here, so Tunes keeps those.`)
      setLiked(list)
      setLikedSource('export')
      await Promise.all([
        cacheSet('liked', list),
        cacheSet('likedTotal', -1),
        cacheSet('likedSource', 'export'),
        cacheSet('likedPartial', null),
        touch(),
      ])
      p.say(`Imported ${list.length.toLocaleString()} songs from your Spotify data. Spotify's own list replaces it once it loads.`)
      if (storeInfo.signedIn && !storeInfo.has?.likedCount) await pushIfNewer()
    } catch (e) {
      p.say((e as Error).message)
    } finally {
      setLoading(null)
    }
  }

  // Drop a Spotify export (YourLibrary.json or the .zip) anywhere on the window.
  useEffect(() => {
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
    }
    const drop = (e: DragEvent) => {
      const f = e.dataTransfer?.files?.[0]
      if (!f) return
      e.preventDefault()
      if (/\.(json|zip)$/i.test(f.name)) importExport(f)
      else p.say('Drop YourLibrary.json or my_spotify_data.zip from your Spotify data export.')
    }
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
    }
  })

  // ---------- loading ----------
  // Spotify's limits are tight, so sync as little as possible: skip if synced in the
  // last few minutes, fetch only songs added since last time, and when a full reload
  // is needed, resume from where it stopped instead of starting over.
  const syncing = useRef(false)
  const loadLibrary = useCallback(async function loadLibrary(force = false): Promise<void> {
    if (syncing.current) return
    syncing.current = true
    const fresh = Date.now() - Number(localStorage.getItem('tunes.syncedAt') ?? 0) < 5 * 60_000
    const cachedLiked = (await cacheGet<Track[]>('liked')) ?? []
    if ((!force && fresh && cachedLiked.length) || noSync) return void (syncing.current = false)
    const fail = (what: string) => (e: unknown) => {
      if ((e as ApiError).status !== 429) p.say(`Couldn't load ${what}: ${(e as Error).message}`)
    }
    try {
      if (!(await cacheGet('me')))
        await getMe()
          .then((m) => {
            setMe(m)
            cacheSet('me', m)
          })
          .catch(() => {})
      const oldPls = JSON.stringify((await cacheGet<Playlist[]>('playlists')) ?? [])
      await getPlaylists()
        .then((pls) => {
          setPlaylists(pls)
          cacheSet('playlists', pls)
          if (JSON.stringify(pls) !== oldPls) touch()
        })
        .catch(fail('playlists'))
      const albumStamp = await getSavedAlbumsHead().catch(() => null)
      if (albumStamp && (force || albumStamp !== (await cacheGet<string>('albumsStamp')))) {
        await getSavedAlbums()
          .then((saved) => {
            setAlbums(saved)
            cacheSet('albums', saved)
            cacheSet('albumsStamp', albumStamp)
            touch()
          })
          .catch(fail('albums'))
      }
      // Liked songs last: it's the biggest job and the one most likely to be rate-limited.
      await syncLiked(cachedLiked, force)
      localStorage.setItem('tunes.syncedAt', String(Date.now()))
      // Share the fresh result with your other devices (best effort).
      schedulePush()
    } catch (e) {
      fail('songs')(e)
    } finally {
      syncing.current = false
      setLoading(null)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  /** Brings liked songs up to date with as few requests as possible. */
  const syncLiked = async (cached: Track[], force: boolean) => {
    // A 429 pauses the job until the shared cooldown ends, then it carries on.
    const page = async (offset: number): Promise<LikedPage> => {
      for (;;) {
        try {
          return await getLikedPage(offset)
        } catch (e) {
          if ((e as ApiError).status !== 429) throw e
          setLoading(likedWaitMsg(cooldownUntil('/me/tracks')))
          await waitForCooldown('/me/tracks')
        }
      }
    }
    setLoading('Checking library…')
    const first = await page(0)
    const lastTotal = (await cacheGet<number>('likedTotal')) ?? -1
    const partial = await cacheGet<{ total: number; offset: number; items: Track[] }>('likedPartial')
    // Songs from a data export can't be updated incrementally: Spotify's list replaces them.
    const fromExport = (await cacheGet<LikedSource>('likedSource')) === 'export'

    if (cached.length && !force && !partial && !fromExport) {
      if (first.total === lastTotal && first.items[0]?.id === cached[0]?.id) return // nothing changed
      // Walk new pages until a song we already have; that's everything added since.
      const known = new Set(cached.map((t) => t.id))
      const added: Track[] = []
      let raw = 0
      let pg = first
      for (let offset = 0; offset < 500; ) {
        const k = pg.rawIds.findIndex((id) => known.has(id))
        const cut = k < 0 ? pg.rawIds.length : k
        raw += cut
        const ids = new Set(pg.rawIds.slice(0, cut))
        added.push(...pg.items.filter((t) => ids.has(t.id)))
        if (k >= 0 || pg.rawIds.length < 50) break
        offset += 50
        pg = await page(offset)
      }
      if (lastTotal >= 0 && lastTotal + raw === first.total) {
        const merged = [...added, ...cached]
        setLiked(merged)
        cacheSet('liked', merged)
        cacheSet('likedTotal', first.total)
        touch()
        return
      }
      // Songs were removed (or the counts don't add up): fall through to a full, resumable reload.
    }

    let job = partial && partial.total === first.total ? partial : { total: first.total, offset: 50, items: first.items }
    while (job.offset < job.total) {
      setLoading(`Loading songs… ${Math.min(job.offset, job.total).toLocaleString()} of ${job.total.toLocaleString()}`)
      const pg = await page(job.offset)
      job = { ...job, offset: job.offset + 50, items: job.items.concat(pg.items) }
      if (!cached.length) setLiked(job.items)
      if ((job.offset / 50) % 10 === 0) cacheSet('likedPartial', job)
    }
    setLiked(job.items)
    setLikedSource('spotify')
    await Promise.all([
      cacheSet('liked', job.items),
      cacheSet('likedTotal', job.total),
      cacheSet('likedSource', 'spotify'),
      cacheSet('likedPartial', null),
      touch(),
    ])
  }

  // Show when Spotify has asked us to slow down.
  useEffect(
    () =>
      onCooldown((until, fam) => {
        const when = whenText(until)
        if (fam === '/me/tracks')
          setLoading(likedWaitMsg(until))
        else if (fam === '/me/player' || fam === '/search') p.say(`Spotify asked Tunes to slow down. Try again ${when}.`)
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  )

  // Ask the browser not to evict the library and artwork caches under storage pressure.
  useEffect(() => {
    navigator.storage?.persist?.().catch(() => {})
  }, [])

  useEffect(() => {
    if (isDemo) {
      const d = demoLibrary()
      setMe({ id: 'demo', display_name: 'Demo' })
      setLiked(d.tracks)
      setAlbums(d.albums)
      setPlaylists(d.playlists)
      setPlTracks(d.playlistTracks)
      setAlbumTracks(Object.fromEntries(d.albums.map((a) => [a.id, d.tracks.filter((t) => t.album.id === a.id)])))
      return
    }
    ;(async () => {
      const [m, l, a, pl, src] = await Promise.all([
        cacheGet<typeof me>('me'),
        cacheGet<Track[]>('liked'),
        cacheGet<SavedAlbum[]>('albums'),
        cacheGet<Playlist[]>('playlists'),
        cacheGet<LikedSource>('likedSource'),
      ])
      if (m) setMe(m)
      if (l) setLiked(l)
      if (a) setAlbums(a)
      if (pl) setPlaylists(pl)
      if (l?.length) setLikedSource(src ?? 'spotify')
      // The shared store first, so a new device doesn't reload every liked song from Spotify.
      await reconcileStore()
      loadLibrary()
    })()
  }, [loadLibrary])

  const ensurePlaylist = useCallback(
    async (id: string) => {
      if (isDemo) return
      const pl = playlists.find((x) => x.id === id)
      const cached = await cacheGet<{ snapshot: string; tracks: Track[] }>('pl:' + id)
      if (cached) setPlTracks((s) => ({ ...s, [id]: cached.tracks }))
      if (cached && pl && cached.snapshot === pl.snapshot) return
      try {
        setLoading('Loading playlist…')
        const tracks = await getPlaylistTracks(id)
        setPlTracks((s) => ({ ...s, [id]: tracks }))
        cacheSet('pl:' + id, { snapshot: pl?.snapshot ?? '', tracks })
      } catch (e) {
        p.say(`Couldn't open playlist: ${(e as Error).message}`)
      } finally {
        setLoading(null)
      }
    },
    [playlists], // eslint-disable-line react-hooks/exhaustive-deps
  )

  const ensureAlbum = useCallback(
    async (id: string) => {
      if (albumTracks[id] || isDemo) return
      // Albums made up from a data export exist only in the liked list.
      if (isExportAlbum(id)) return setAlbumTracks((s) => ({ ...s, [id]: liked.filter((t) => t.album.id === id) }))
      const hit = await cacheGet<Track[]>('al:' + id)
      if (hit) return setAlbumTracks((s) => ({ ...s, [id]: hit }))
      try {
        const tracks = await getAlbumTracks(id)
        setAlbumTracks((s) => ({ ...s, [id]: tracks }))
        cacheSet('al:' + id, tracks)
      } catch (e) {
        p.say(`Couldn't open album: ${(e as Error).message}`)
      }
    },
    [albumTracks, liked], // eslint-disable-line react-hooks/exhaustive-deps
  )

  const runSearch = async (q: string) => {
    if (!q.trim()) return
    setLoading(`Searching Spotify for “${q}”…`)
    try {
      setResults({ q, ...(await search(q)) })
    } catch (e) {
      p.say((e as Error).message)
    } finally {
      setLoading(null)
    }
  }

  const setSource = (s: Source) => {
    setMenuOpen(false)
    if (sameSource(s, source)) return
    setSourceRaw(s)
    setSort({ key: 'default', dir: 1 })
    setSelected(-1)
    setCover(0)
    if (s.kind !== 'search') setQuery('')
    if (s.kind === 'playlist') ensurePlaylist(s.id)
    if (s.kind === 'album') ensureAlbum(s.id)
    if (s.kind === 'recent' && isDemo) setRecent(liked.slice(0, 30))
    else if (s.kind === 'recent') {
      // Show the cached list at once; refresh it at most every two minutes.
      cacheGet<{ at: number; tracks: Track[] }>('recent').then((c) => {
        if (c) setRecent(c.tracks)
        if (c && Date.now() - c.at < 120_000) return
        getRecentlyPlayed()
          .then((tracks) => {
            setRecent(tracks)
            cacheSet('recent', { at: Date.now(), tracks })
          })
          .catch((e) => !c && p.say(e.message))
      })
    }
    if (s.kind === 'search' && s.q && s.q !== results.q) runSearch(s.q)
  }

  // ---------- what's on screen ----------
  const filtering = source.kind !== 'search' && query.trim().length > 0

  const savedAlbumsShown = useMemo(() => {
    if (!filtering) return albums
    const q = query.toLowerCase()
    return albums.filter((a) => a.name.toLowerCase().includes(q) || a.artist.toLowerCase().includes(q))
  }, [albums, filtering, query])

  const baseTracks: Track[] = useMemo(() => {
    switch (source.kind) {
      case 'music':
        return liked
      case 'recent':
        return recent
      case 'search':
        return results.tracks
      case 'playlist':
        return plTracks[source.id] ?? []
      case 'album':
        return albumTracks[source.id] ?? []
      case 'albums': {
        const a = savedAlbumsShown[cover]
        return a ? albumTracks[a.id] ?? [] : []
      }
    }
  }, [source, liked, recent, results, plTracks, albumTracks, savedAlbumsShown, cover])

  const tracks = useMemo(() => {
    let list = baseTracks
    if (filtering && source.kind !== 'albums') {
      const q = query.toLowerCase()
      list = list.filter((t) => t.name.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q) || t.album.name.toLowerCase().includes(q))
    }
    // Cover Flow reads best grouped by album, like the original.
    const s = view === 'coverflow' && sort.key === 'default' && source.kind === 'music' ? ({ key: 'artist', dir: 1 } as Sort) : sort
    return sortTracks(list, s)
  }, [baseTracks, filtering, query, sort, view, source.kind])

  const flowAlbums: Album[] = useMemo(() => {
    if (source.kind === 'albums') return savedAlbumsShown
    if (source.kind === 'search') {
      const fromTracks = uniqueAlbums(tracks)
      const ids = new Set(results.albums.map((a) => a.id))
      return [...results.albums, ...fromTracks.filter((a) => !ids.has(a.id))]
    }
    return uniqueAlbums(tracks)
  }, [source.kind, savedAlbumsShown, tracks, results.albums])

  // Saved albums load their tracks on demand as you flip through them.
  useEffect(() => {
    if (source.kind === 'albums' && savedAlbumsShown[cover]) {
      const id = savedAlbumsShown[cover].id
      const t = setTimeout(() => ensureAlbum(id), 700)
      return () => clearTimeout(t)
    }
  }, [source.kind, cover, savedAlbumsShown, ensureAlbum, narrow, flowAlbums])

  // ---------- selection <-> cover flow sync ----------
  const selectTrack = (i: number) => {
    setSelected(i)
    setRevealKey((k) => k + 1)
    const t = tracks[i]
    if (t && source.kind !== 'albums') {
      const ai = flowAlbums.findIndex((a) => a.id === t.album.id)
      if (ai >= 0) setCover(ai)
    }
  }

  const selectCover = (i: number) => {
    setCover(i)
    if (source.kind === 'albums') {
      setSelected(-1)
      return
    }
    const a = flowAlbums[i]
    const ti = tracks.findIndex((t) => t.album.id === a?.id)
    setSelected(ti)
    if (ti >= 0) setRevealKey((k) => k + 1)
  }

  // ---------- playback ----------
  const contextFor = (): { uri?: string; key: string | null } => {
    const pristine = sort.key === 'default' && !filtering
    if (source.kind === 'playlist') {
      const pl = playlists.find((x) => x.id === source.id)
      return { uri: pristine ? pl?.uri : undefined, key: pl?.uri ?? null }
    }
    if (source.kind === 'album') return { uri: pristine && !isExportAlbum(source.id) ? `spotify:album:${source.id}` : undefined, key: null }
    if (source.kind === 'albums') {
      const a = savedAlbumsShown[cover]
      return { uri: a?.uri, key: null }
    }
    if (source.kind === 'music') {
      // Exported songs may no longer match Spotify's Liked Songs, so play them as a list.
      const isDefault = pristine && view !== 'coverflow' && likedSource !== 'export'
      return { uri: isDefault && me ? `spotify:user:${me.id}:collection` : undefined, key: 'music' }
    }
    return { key: null }
  }

  const playIndex = (i: number) => {
    const ctx = contextFor()
    setPlayingContext(ctx.key)
    setSelected(i)
    p.playList(tracks, i, ctx.uri)
  }

  const playAlbum = (a: Album) => {
    setPlayingContext(null)
    if (a.uri && !isDemo) return p.playContext(a.uri)
    const list = liked.filter((t) => t.album.id === a.id)
    if (list.length) p.playList(list, 0)
  }

  const playCover = (i: number) => {
    const a = flowAlbums[i]
    if (!a) return
    if (source.kind === 'albums' || source.kind === 'search') return playAlbum(a)
    const ti = tracks.findIndex((t) => t.album.id === a.id)
    if (ti >= 0) playIndex(ti)
  }

  // space bar = play/pause, like the desktop app
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if (e.code === 'Space') {
        e.preventDefault()
        if (!e.repeat) p.togglePlay() // holding the key is one press
      } else if (showFlow && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && flowAlbums.length) {
        // Left/right flip through Cover Flow from anywhere, like the original.
        e.preventDefault()
        const cur = Math.min(cover, flowAlbums.length - 1)
        selectCover(Math.max(0, Math.min(flowAlbums.length - 1, cur + (e.key === 'ArrowRight' ? 1 : -1))))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  useEffect(() => {
    document.title = p.track ? `${p.track.name} — ${p.track.artist}` : 'Tunes'
    if ('mediaSession' in navigator && p.track) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: p.track.name,
        artist: p.track.artist,
        album: p.track.album.name,
        artwork: p.track.album.imageLarge ? [{ src: p.track.album.imageLarge, sizes: '640x640', type: 'image/jpeg' }] : [],
      })
      navigator.mediaSession.setActionHandler('previoustrack', () => p.previous())
      navigator.mediaSession.setActionHandler('nexttrack', () => p.next())
    }
  }, [p.track?.uri]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- status line ----------
  let status: string
  if (loading) status = loading
  else if (source.kind === 'albums' && view !== 'coverflow') status = `${savedAlbumsShown.length.toLocaleString()} albums`
  else if (source.kind === 'search' && !results.q) status = 'Type in Search and press Return to search Spotify'
  else status = summarize(tracks)

  const playingUri = p.track?.uri ?? null
  const gridAlbums = source.kind === 'albums' ? savedAlbumsShown : flowAlbums
  // Saved albums have no single song list, so List view shows them as a grid.
  const showGrid = view === 'grid' || (source.kind === 'albums' && view === 'list')
  const showFlow = view === 'coverflow'
  const listEmpty =
    source.kind === 'search'
      ? results.q
        ? 'No results'
        : 'Search Spotify: type above and press Return'
      : source.kind === 'albums'
        ? 'Flip to an album to see its songs'
        : loading
          ? tracks.length
            ? ''
            : loading
          : 'Nothing here yet'

  // Narrow screens (a phone, or the Duo folded shut) get the iPod app instead of the desktop.
  if (car) return <CarMode p={p} liked={liked} playlists={playlists} onExit={() => setCar(false)} />

  if (narrow) {
    return (
      <IPod
        p={p}
        liked={liked}
        savedAlbums={albums}
        playlists={playlists}
        folders={folders}
        plTracks={plTracks}
        ensurePlaylist={ensurePlaylist}
        albumTracks={albumTracks}
        ensureAlbum={ensureAlbum}
        loading={loading}
        onCar={() => setCar(true)}
      />
    )
  }

  return (
    <div className={`app${menuOpen ? ' menu-open' : ''}${narrow && showFlow ? ' flow-only' : ''}`}>
      <Toolbar
        p={p}
        view={view}
        setView={setView}
        query={query}
        setQuery={setQuery}
        onMenu={() => setMenuOpen((v) => !v)}
        onSearchSubmit={() => {
          if (!query.trim()) return
          setSourceRaw({ kind: 'search', q: query })
          setSelected(-1)
          setCover(0)
          setSort({ key: 'default', dir: 1 })
          runSearch(query)
        }}
      />
      <div className="body">
        <div className="sidebar-scrim" onClick={() => setMenuOpen(false)} />
        <Sidebar
          source={source}
          setSource={setSource}
          folders={folders}
          p={p}
          showArtwork={showArtwork}
          playingContext={playingContext}
          lastSearch={results.q}
        />
        <main className="content">
          {showFlow && (
            <CoverFlow
              albums={flowAlbums}
              index={Math.min(cover, Math.max(0, flowAlbums.length - 1))}
              setIndex={selectCover}
              onPlay={playCover}
              flip={
                narrow
                  ? {
                      tracks: (a) => (source.kind === 'albums' || source.kind === 'search' ? albumTracks[a.id] ?? [] : tracks.filter((t) => t.album.id === a.id)),
                      onPlayTrack: (t) => {
                        const i = tracks.indexOf(t)
                        if (i >= 0) return playIndex(i)
                        const list = albumTracks[t.album.id] ?? [t]
                        setPlayingContext(null)
                        p.playList(list, list.indexOf(t), t.album.uri || undefined)
                      },
                      playingUri,
                    }
                  : undefined
              }
            />
          )}
          {showGrid ? (
            <AlbumGrid
              albums={gridAlbums}
              selectedId={gridAlbums[cover]?.id ?? null}
              onSelect={(a) => setCover(gridAlbums.indexOf(a))}
              onOpen={(a) => setSource({ kind: 'album', id: a.id, name: a.name })}
              onPlay={playAlbum}
            />
          ) : (
            <TrackList
              key={source.kind === 'albums' ? `albums:${cover}` : JSON.stringify(source)}
              tracks={tracks}
              selected={selected}
              setSelected={selectTrack}
              onPlay={playIndex}
              playingUri={playingUri}
              playing={p.playing}
              sort={sort}
              setSort={setSort}
              addedLabel={source.kind === 'recent' ? 'Played' : source.kind === 'search' || source.kind === 'album' || source.kind === 'albums' ? ' ' : undefined}
              revealKey={revealKey}
              emptyText={listEmpty}
            />
          )}
        </main>
      </div>
      <BottomBar
        p={p}
        status={status}
        showArtwork={showArtwork}
        toggleArtwork={() => {
          setShowArtwork((v) => {
            localStorage.setItem('tunes.art', v ? '0' : '1')
            return !v
          })
        }}
        onRefresh={() => loadLibrary(true)}
        onCar={() => setCar(true)}
        onImport={importExport}
        synced={synced}
        signInUrl={signInUrl()}
        syncHint={syncHint && !loading}
        dismissHint={() => setSyncHint(false)}
      />
      {me && (
        <button className="signout" onClick={logout} title={`Signed in as ${me.display_name}. Click to sign out.`}>
          {me.display_name}
        </button>
      )}
    </div>
  )
}
