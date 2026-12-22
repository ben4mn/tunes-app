// Playlist folders. Spotify's API doesn't expose its own folders, so Tunes keeps its own:
// saved on this device and, if there is a library store and you're signed in, shared through it.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isDemo } from './demo'
import type { Playlist } from './spotify/api'

export interface Folder {
  id: string
  name: string
  /** Folder this one sits in, or null at the top. */
  parent: string | null
  /** Playlist ids, in order. */
  items: string[]
}
interface Saved {
  folders: Folder[]
  updatedAt: number
}

const KEY = isDemo ? 'tunes.folders.demo' : 'tunes.folders'
const OPEN = 'tunes.folders.open'
const read = <T,>(key: string, or: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? or
  } catch {
    return or
  }
}

async function fetchFolders(): Promise<Saved | null> {
  const r = await fetch('/store/folders', { credentials: 'same-origin', cache: 'no-store' })
  if (r.status === 404) return null
  if (!r.ok) throw new Error(`store ${r.status}`)
  return (await r.json()) as Saved
}
const putFolders = (s: Saved) =>
  fetch('/store/folders', { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(s) })

/** `synced`: signed in to the store, so folders are shared between devices. */
export function useFolders(playlists: Playlist[], synced: boolean | null) {
  const [saved, setSaved] = useState<Saved>(() => read<Saved>(KEY, { folders: [], updatedAt: 0 }))
  const [open, setOpen] = useState<string[]>(() => read<string[]>(OPEN, []))
  const cur = useRef(saved)
  const timer = useRef(0)

  const keep = useCallback((s: Saved) => {
    cur.current = s
    setSaved(s)
    localStorage.setItem(KEY, JSON.stringify(s))
  }, [])

  /** The newer copy wins, whichever side it is on. */
  const sync = useCallback(async () => {
    try {
      const there = await fetchFolders()
      const here = cur.current
      if (there && there.updatedAt > here.updatedAt) keep(there)
      else if (here.updatedAt > (there?.updatedAt ?? 0)) await putFolders(here)
    } catch {
      /* best effort; tried again next time */
    }
  }, [keep])

  useEffect(() => {
    if (!synced) return
    sync()
    const onVis = () => {
      if (document.visibilityState === 'visible') sync()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [synced, sync])

  const change = (f: (folders: Folder[]) => Folder[]) => {
    keep({ folders: f(cur.current.folders), updatedAt: Math.max(Date.now(), cur.current.updatedAt + 1) })
    if (!synced) return
    clearTimeout(timer.current)
    timer.current = window.setTimeout(sync, 600)
  }

  const folders = saved.folders
  const byId = useMemo(() => new Map(playlists.map((p) => [p.id, p])), [playlists])

  /** What's directly inside a folder (null = top level): folders by name, then playlists. */
  const inside = (id: string | null): { folders: Folder[]; playlists: Playlist[] } => {
    const subs = folders.filter((f) => f.parent === id).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
    if (id === null) {
      const filed = new Set(folders.flatMap((f) => f.items))
      return { folders: subs, playlists: playlists.filter((p) => !filed.has(p.id)) }
    }
    const items = folders.find((f) => f.id === id)?.items ?? []
    return { folders: subs, playlists: items.map((x) => byId.get(x)).filter((p): p is Playlist => !!p) }
  }

  const setOpenList = (f: (o: string[]) => string[]) =>
    setOpen((o) => {
      const n = f(o)
      localStorage.setItem(OPEN, JSON.stringify(n))
      return n
    })
  const reveal = (id: string) => setOpenList((o) => (o.includes(id) ? o : [...o, id]))

  return {
    folders,
    inside,
    isOpen: (id: string) => open.includes(id),
    toggle: (id: string) => setOpenList((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id])),
    /** Adds a folder (holding `playlist`, if given) and returns its id. */
    create: (parent: string | null = null, playlist?: string) => {
      const id = crypto.randomUUID()
      change((fs) => [
        ...fs.map((f) => (playlist ? { ...f, items: f.items.filter((x) => x !== playlist) } : f)),
        { id, name: 'untitled folder', parent, items: playlist ? [playlist] : [] },
      ])
      if (parent) reveal(parent)
      reveal(id)
      return id
    },
    rename: (id: string, name: string) => name.trim() && change((fs) => fs.map((f) => (f.id === id ? { ...f, name: name.trim() } : f))),
    /** Removes the folder only: what was in it moves up to where the folder was. */
    remove: (id: string) =>
      change((fs) => {
        const gone = fs.find((f) => f.id === id)
        if (!gone) return fs
        return fs
          .filter((f) => f.id !== id)
          .map((f) => ({ ...f, parent: f.parent === id ? gone.parent : f.parent, items: f.id === gone.parent ? [...f.items, ...gone.items] : f.items }))
      }),
    movePlaylist: (playlist: string, to: string | null) => {
      if (folders.find((f) => f.items.includes(playlist))?.id === (to ?? undefined)) return
      change((fs) => fs.map((f) => ({ ...f, items: [...f.items.filter((x) => x !== playlist), ...(f.id === to ? [playlist] : [])] })))
      if (to) reveal(to)
    },
    moveFolder: (id: string, to: string | null) => {
      // Not into itself or something inside it.
      for (let at = to; at; at = folders.find((f) => f.id === at)?.parent ?? null) if (at === id) return
      if (folders.find((f) => f.id === id)?.parent === to) return
      change((fs) => fs.map((f) => (f.id === id ? { ...f, parent: to } : f)))
      if (to) reveal(to)
    },
  }
}

export type Folders = ReturnType<typeof useFolders>
