import { getToken } from './auth'
import { cacheGet, cacheSet } from './cache'

const SPOTIFY = 'https://api.spotify.com/v1'
// Requests normally go through Tunes' own server (a plain pass-through), so Spotify's Retry-After
// header is readable. On a static host (VITE_SPOTIFY_DIRECT=1, as on GitHub Pages) they go straight
// to Spotify, whose CORS hides that header; Tunes then guesses how long to wait.
export const isStatic = import.meta.env.VITE_SPOTIFY_DIRECT === '1'
const BASE = isStatic ? SPOTIFY : '/sp'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/*
 * Request governor. Spotify limits each app over a rolling 30-second window, and a
 * limited app that keeps knocking stays limited. So:
 *  - requests go out one at a time with a minimum gap (background reads wait longer),
 *  - after a 429 everyone backs off together (30 s, doubling to 10 min),
 *  - background reads during a cooldown fail at once without touching the network.
 * User actions (play, pause, skip) jump the queue and still try during a cooldown.
 */
type Lane = 'user' | 'bg'
const GAP: Record<Lane, number> = { user: 120, bg: 600 }
let lastSent = 0
let chain: Promise<void> = Promise.resolve()
// Spotify limits endpoints separately (liked songs can be blocked while the player works),
// so cooldowns are kept per endpoint family, e.g. "/me/tracks" or "/me/player".
// Kept in localStorage so a reload (or another tab) doesn't knock again: knocking during a
// daily-quota block can keep the block going.
const cool: Record<string, { until: number; step: number }> = (() => {
  try {
    const all = JSON.parse(localStorage.getItem('tunes.cool') ?? '{}') as Record<string, { until: number; step: number }>
    for (const k of Object.keys(all)) if (all[k].until < Date.now() - 3_600_000) delete all[k]
    return all
  } catch {
    return {}
  }
})()
/** A cooldown this long is a quota block, not a burst: don't even try user actions. */
const LONG = 120_000
const coolListeners = new Set<(until: number, family: string) => void>()
const family = (path: string) => {
  const p = path.startsWith('http') ? new URL(path).pathname.replace(/^\/v1/, '') : path.split('?')[0]
  const parts = p.split('/').filter(Boolean)
  return '/' + (parts[0] === 'me' ? parts.slice(0, 2) : parts.slice(0, 1)).join('/')
}

export const cooldownUntil = (path = '/me/player') => cool[family(path)]?.until ?? 0
export function onCooldown(fn: (until: number, family: string) => void) {
  coolListeners.add(fn)
  return () => void coolListeners.delete(fn)
}
function startCooldown(fam: string, retryAfter: number | null) {
  const step = Math.min((cool[fam]?.step ?? 0) + 1, 6)
  // Spotify says exactly how long to wait; guess (30 s, doubling) only if it doesn't.
  const until = Date.now() + (retryAfter != null ? retryAfter * 1000 + 1000 : Math.min(30_000 * 2 ** (step - 1), 600_000))
  cool[fam] = { until, step }
  localStorage.setItem('tunes.cool', JSON.stringify(cool))
  coolListeners.forEach((f) => f(until, fam))
}
/** Waits until a cooldown is over (for background jobs that should resume, not fail). */
export async function waitForCooldown(path: string) {
  while (Date.now() < cooldownUntil(path)) await sleep(Math.min(cooldownUntil(path) - Date.now() + 250, 30_000))
}

let userWaiting = 0
function slot(lane: Lane): Promise<void> {
  // User actions don't queue behind a long background job.
  if (lane === 'user') {
    userWaiting++
    const wait = Math.max(0, lastSent + GAP.user - Date.now())
    lastSent = Math.max(Date.now(), lastSent + GAP.user)
    return sleep(wait).then(() => void userWaiting--)
  }
  const mine = chain.then(async () => {
    while (userWaiting > 0) await sleep(100)
    const wait = lastSent + GAP.bg - Date.now()
    if (wait > 0) await sleep(wait)
    lastSent = Date.now()
  })
  chain = mine.catch(() => {})
  return mine
}

/** "3:42 PM", or "in 40 s" when it's soon. */
export function whenText(until: number) {
  const secs = Math.ceil((until - Date.now()) / 1000)
  if (secs < 90) return `in ${Math.max(secs, 1)} s`
  if (secs < 3600) return `in ${Math.round(secs / 60)} min`
  return 'at ' + new Date(until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}
const rateMsg = (fam: string) => `Spotify has paused this for Tunes. It comes back ${whenText(cool[fam]?.until ?? Date.now())}.`

export async function api<T = unknown>(path: string, init: RequestInit & { lane?: Lane } = {}, attempt = 0): Promise<T> {
  const lane: Lane = init.lane ?? (init.method && init.method !== 'GET' ? 'user' : 'bg')
  const fam = family(path)
  const until = cool[fam]?.until ?? 0
  if (Date.now() < until && (lane === 'bg' || until - Date.now() > LONG)) throw new ApiError(429, rateMsg(fam))
  await slot(lane)
  const token = await getToken()
  if (!token) throw new ApiError(401, 'Not signed in')
  const url = path.startsWith(SPOTIFY) ? BASE + path.slice(SPOTIFY.length) : path.startsWith('http') ? path : BASE + path
  const { lane: _lane, ...rest } = init // eslint-disable-line @typescript-eslint/no-unused-vars
  const res = await fetch(url, {
    ...rest,
    headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
  })
  if (res.status === 429) {
    const ra = res.headers.get('Retry-After')
    startCooldown(fam, ra && /^\d+$/.test(ra) ? Number(ra) : null)
    throw new ApiError(429, rateMsg(fam))
  }
  if (res.ok && cool[fam]) {
    delete cool[fam]
    localStorage.setItem('tunes.cool', JSON.stringify(cool))
  }
  if (res.status === 401 && attempt === 0) {
    await getToken(true)
    return api(path, init, 1)
  }
  const text = await res.text()
  let json: any = undefined
  try {
    json = text ? JSON.parse(text) : undefined
  } catch {
    /* some player endpoints return plain text */
  }
  if (!res.ok) {
    throw new ApiError(res.status, json?.error?.message || json?.error_description || `Spotify error ${res.status}`)
  }
  return json as T
}

interface Paging<T> {
  items: T[]
  next: string | null
  total: number
}

export async function paginate<T>(path: string, onProgress?: (loaded: number, total: number) => void): Promise<T[]> {
  const all: T[] = []
  let next: string | null = path
  while (next) {
    const page: Paging<T> = await api<Paging<T>>(next)
    all.push(...page.items)
    onProgress?.(all.length, page.total)
    next = page.next
  }
  return all
}

// ---------- slim models ----------

export interface Album {
  id: string
  uri: string
  name: string
  artist: string
  image?: string // ~300px
  imageLarge?: string // ~640px
  year?: string
}

export interface Track {
  id: string
  uri: string
  name: string
  artist: string
  album: Album
  duration: number
  addedAt?: string
  trackNumber?: number
  discNumber?: number
}

export interface Playlist {
  id: string
  uri: string
  name: string
  owner: string
  image?: string
  snapshot: string
  total: number
}

type Img = { url: string; width?: number | null }

function pickImages(images?: Img[]) {
  if (!images?.length) return {}
  const sorted = [...images].sort((a, b) => (b.width ?? 0) - (a.width ?? 0))
  const mid = sorted.find((i) => (i.width ?? 0) <= 320) ?? sorted[sorted.length - 1]
  return { image: mid?.url ?? sorted[0].url, imageLarge: sorted[0].url }
}

export function slimAlbum(a: any): Album {
  return {
    id: a?.id ?? a?.uri ?? 'unknown',
    uri: a?.uri ?? '',
    name: a?.name ?? 'Unknown Album',
    artist: (a?.artists ?? []).map((x: any) => x.name).join(', '),
    year: a?.release_date?.slice(0, 4),
    ...pickImages(a?.images),
  }
}

export function slimTrack(t: any, addedAt?: string, album?: Album): Track {
  const alb = album ?? slimAlbum(t.album)
  return {
    id: t.id ?? t.uri,
    uri: t.uri,
    name: t.name,
    artist: (t.artists ?? []).map((x: any) => x.name).join(', '),
    album: alb,
    duration: t.duration_ms ?? 0,
    addedAt,
    trackNumber: t.track_number,
    discNumber: t.disc_number,
  }
}

const isTrack = (t: any) => t && t.type === 'track' && t.uri && t.name && !t.is_local

// ---------- library ----------

export async function getMe() {
  return api<{ id: string; display_name: string; images?: Img[] }>('/me')
}

const slimSaved = (items: any[]) => items.filter((i) => isTrack(i.track)).map((i) => slimTrack(i.track, i.added_at))

export const slimLiked = slimSaved

export interface LikedPage {
  items: Track[]
  /** Ids of every row on the page, including unavailable songs that `items` leaves out. */
  rawIds: string[]
  total: number
}
export async function getLikedPage(offset: number, limit = 50): Promise<LikedPage> {
  const r = await api<Paging<any>>(`/me/tracks?limit=${limit}&offset=${offset}`)
  return { items: slimSaved(r.items), rawIds: r.items.map((i) => i.track?.id ?? i.track?.uri ?? ''), total: r.total }
}

export async function getSavedAlbumsHead() {
  const r = await api<Paging<any>>('/me/albums?limit=1')
  return `${r.total}:${r.items[0]?.album?.id ?? ''}`
}

export async function getSavedAlbums() {
  const items = await paginate<any>('/me/albums?limit=50')
  return items.map((i) => ({ ...slimAlbum(i.album), addedAt: i.added_at as string }))
}

export async function getPlaylists(): Promise<Playlist[]> {
  const items = await paginate<any>('/me/playlists?limit=50')
  return items.filter(Boolean).map((p) => ({
    id: p.id,
    uri: p.uri,
    name: p.name,
    owner: p.owner?.display_name ?? '',
    image: pickImages(p.images).image,
    snapshot: p.snapshot_id,
    total: p.items?.total ?? p.tracks?.total ?? 0,
  }))
}

export async function getPlaylistTracks(id: string) {
  const items = await paginate<any>(`/playlists/${id}/items?limit=50`)
  return items
    .map((i) => ({ t: i.item ?? i.track, added: i.added_at }))
    .filter(({ t }) => isTrack(t))
    .map(({ t, added }) => slimTrack(t, added))
}

export async function getAlbumTracks(albumId: string) {
  const a = await api<any>(`/albums/${albumId}`, { lane: 'user' })
  const album = slimAlbum(a)
  let items: any[] = a.tracks?.items ?? []
  if (a.tracks?.next) items = items.concat(await paginate<any>(a.tracks.next))
  return items.filter((t) => t?.uri).map((t) => slimTrack(t, undefined, album))
}

export async function getRecentlyPlayed() {
  const res = await api<{ items: any[] }>('/me/player/recently-played?limit=50')
  const seen = new Set<string>()
  const out: Track[] = []
  for (const i of res.items) {
    if (!isTrack(i.track)) continue
    const t = slimTrack(i.track, i.played_at)
    // the same song back-to-back clutters the list
    const key = t.id + i.played_at.slice(0, 13)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(t)
  }
  return out
}

/** Search is capped at 10 results per request, so fetch a few pages of tracks. */
export async function search(q: string): Promise<{ tracks: Track[]; albums: Album[] }> {
  // The same search within a day comes from the cache.
  const key = 'search:' + q.trim().toLowerCase()
  const hit = await cacheGet<{ at: number; tracks: Track[]; albums: Album[] }>(key)
  if (hit && Date.now() - hit.at < 86_400_000) return hit
  const res = await searchLive(q)
  if (res.tracks.length || res.albums.length) cacheSet(key, { at: Date.now(), ...res })
  return res
}

async function searchLive(q: string) {
  const enc = encodeURIComponent(q)
  const pages: any[] = []
  for (const offset of [0, 10, 20]) {
    pages.push(await api<any>(`/search?q=${enc}&type=track${offset === 0 ? ',album' : ''}&limit=10&offset=${offset}`, { lane: 'user' }).catch(() => null))
  }
  const tracks: Track[] = []
  const seen = new Set<string>()
  for (const p of pages) {
    for (const t of p?.tracks?.items ?? []) {
      if (isTrack(t) && !seen.has(t.id)) {
        seen.add(t.id)
        tracks.push(slimTrack(t))
      }
    }
  }
  const albums: Album[] = (pages[0]?.albums?.items ?? []).filter(Boolean).map(slimAlbum)
  return { tracks, albums }
}

// ---------- player ----------

export interface Device {
  id: string
  name: string
  type: string
  is_active: boolean
  volume_percent: number | null
  supports_volume?: boolean
}

export interface RemoteState {
  device: Device
  is_playing: boolean
  progress_ms: number | null
  shuffle_state: boolean
  repeat_state: 'off' | 'context' | 'track'
  item: any
}

export const player = {
  state: (lane: Lane = 'bg') => api<RemoteState | undefined>('/me/player', { lane }),
  devices: (lane: Lane = 'bg') => api<{ devices: Device[] }>('/me/player/devices', { lane }).then((r) => r.devices),
  transfer: (deviceId: string, play: boolean) =>
    api('/me/player', { method: 'PUT', body: JSON.stringify({ device_ids: [deviceId], play }) }),
  play: (deviceId: string | undefined, body?: object) =>
    api(`/me/player/play${deviceId ? `?device_id=${deviceId}` : ''}`, {
      method: 'PUT',
      body: body ? JSON.stringify(body) : undefined,
    }),
  pause: () => api('/me/player/pause', { method: 'PUT' }),
  next: () => api('/me/player/next', { method: 'POST' }),
  previous: () => api('/me/player/previous', { method: 'POST' }),
  seek: (ms: number) => api(`/me/player/seek?position_ms=${Math.round(ms)}`, { method: 'PUT' }),
  shuffle: (on: boolean) => api(`/me/player/shuffle?state=${on}`, { method: 'PUT' }),
  repeat: (mode: string) => api(`/me/player/repeat?state=${mode}`, { method: 'PUT' }),
  volume: (pct: number) => api(`/me/player/volume?volume_percent=${Math.round(pct)}`, { method: 'PUT' }),
}
