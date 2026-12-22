// Optional: a library shared between your devices, kept by a small server of your own.
// Lets a new device skip the ~126-request liked-songs load. Everything here is best effort:
// if the store is down or you're not signed in, Tunes works exactly as before.
import { isStatic, type Album, type Playlist, type Track } from './api'

export type LikedSource = 'spotify' | 'export'
export type SavedAlbum = Album & { addedAt: string }

export interface StoredLibrary {
  liked: Track[]
  likedTotal: number
  likedSource: LikedSource
  albums: SavedAlbum[]
  albumsStamp: string
  playlists: Playlist[]
  updatedAt: number
}

/** What we last learned about the store: absent (404), or its source and time. */
export interface StoreInfo {
  signedIn: boolean
  signInUrl?: string
  has?: { likedSource: LikedSource; updatedAt: number; likedCount: number } | null
}

export const info: StoreInfo = { signedIn: false }

export function signInUrl() {
  return info.signInUrl ?? '#'
}

/** true: signed in. false: there is a store, but you're signed out. null: no store here. */
export async function whoami(): Promise<boolean | null> {
  info.signedIn = false
  if (isStatic) return null
  try {
    const r = await fetch('/store/whoami', { credentials: 'same-origin', cache: 'no-store' })
    // A dev server or static host answers any path with index.html and a 200, so check the body.
    const body = (await r.json()) as { user?: string; signIn?: string }
    if (r.ok && body.user) {
      info.signedIn = true
      return true
    }
    if (r.status === 401 && body.signIn) {
      info.signInUrl = body.signIn
      return false
    }
  } catch {
    /* no store, or unreachable */
  }
  return null
}

/**
 * The stored library, or null if there is none (or it didn't change since `etag`: then
 * `notModified` is true). Throws only on network trouble.
 */
export async function fetchLibrary(etag?: string): Promise<{ lib: StoredLibrary | null; etag?: string; notModified?: boolean }> {
  const r = await fetch('/store/library', { credentials: 'same-origin', cache: 'no-store', headers: etag ? { 'If-None-Match': etag } : {} })
  if (r.status === 304) {
    info.has = { likedSource: r.headers.get('X-Liked-Source') as LikedSource, updatedAt: Number(r.headers.get('X-Updated-At')), likedCount: -1 }
    return { lib: null, etag, notModified: true }
  }
  if (r.status === 404) {
    info.has = null
    return { lib: null }
  }
  if (!r.ok) throw new Error(`store ${r.status}`)
  const lib = (await r.json()) as StoredLibrary
  info.has = { likedSource: lib.likedSource, updatedAt: lib.updatedAt, likedCount: lib.liked?.length ?? 0 }
  return { lib, etag: r.headers.get('ETag') ?? undefined }
}

async function gzip(text: string): Promise<Blob | null> {
  if (typeof CompressionStream === 'undefined') return null
  return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob()
}

/** Uploads the library. Returns the new ETag, or null if the store said no (or is down). */
export async function putLibrary(lib: StoredLibrary): Promise<string | null> {
  try {
    const text = JSON.stringify(lib)
    const gz = await gzip(text)
    const r = await fetch('/store/library', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(gz ? { 'Content-Encoding': 'gzip' } : {}) },
      body: gz ?? text,
    })
    if (!r.ok) return null
    info.has = { likedSource: lib.likedSource, updatedAt: lib.updatedAt, likedCount: lib.liked.length }
    return r.headers.get('ETag')
  } catch {
    return null
  }
}
