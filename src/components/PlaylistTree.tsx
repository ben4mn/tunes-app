import { useRef, useState } from 'react'
import type { Folder, Folders } from '../folders'
import type { Playlist } from '../spotify/api'
import { FolderIcon, PlayingSpeaker, PlaylistIcon, PlusIcon } from './icons'

interface Props {
  f: Folders
  selected: string | null
  onOpen: (pl: Playlist) => void
  playingContext: string | null
}

type Drag = { kind: 'playlist' | 'folder'; id: string }
type Menu = { x: number; y: number; playlist?: Playlist; folder?: Folder }

/** The PLAYLISTS part of the sidebar: folders you can fill by dragging or right-clicking. */
export function PlaylistTree({ f, selected, onOpen, playingContext }: Props) {
  const [drag, setDrag] = useState<Drag | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)

  /** Enter or clicking away saves; Escape (null) keeps the old name. Closing the field may also blur it: only the first counts. */
  const finished = useRef<string | null>(null)
  const startRename = (id: string) => {
    finished.current = null
    setRenaming(id)
  }
  const finishRename = (id: string, name: string | null) => {
    if (finished.current === id) return
    finished.current = id
    if (name !== null) f.rename(id, name)
    setRenaming(null)
  }

  const drop = (to: string | null) => {
    if (drag?.kind === 'playlist') f.movePlaylist(drag.id, to)
    if (drag?.kind === 'folder') f.moveFolder(drag.id, to)
    setDrag(null)
    setOver(null)
  }
  /** Makes a row a drop target for folder `to` (null = out of all folders). */
  const target = (to: string | null) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!drag) return
      e.preventDefault()
      e.stopPropagation()
      setOver(to ?? 'top')
    },
    onDrop: (e: React.DragEvent) => {
      if (!drag) return
      e.preventDefault()
      e.stopPropagation()
      drop(to)
    },
  })
  const source = (d: Drag) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', '')
      setDrag(d)
    },
    onDragEnd: () => {
      setDrag(null)
      setOver(null)
    },
  })
  const openMenu = (e: React.MouseEvent, m: Omit<Menu, 'x' | 'y'>) => {
    e.preventDefault()
    e.stopPropagation()
    setMenu({ x: Math.min(e.clientX, window.innerWidth - 240), y: e.clientY, ...m })
  }

  const level = (id: string | null, depth: number): React.ReactNode => {
    const { folders, playlists } = f.inside(id)
    const pad = { paddingLeft: 20 + depth * 14 }
    return (
      <>
        {folders.map((fo) => {
          const isOpen = f.isOpen(fo.id)
          return (
            <li key={fo.id} role="none">
              <div
                className={`src src-folder${over === fo.id ? ' drop' : ''}`}
                style={pad}
                role="button"
                aria-expanded={isOpen}
                title={fo.name}
                onClick={() => renaming !== fo.id && f.toggle(fo.id)}
                onContextMenu={(e) => openMenu(e, { folder: fo })}
                {...(renaming === fo.id ? {} : source({ kind: 'folder', id: fo.id }))}
                {...target(fo.id)}
              >
                <span className={`src-tri${isOpen ? ' open' : ''}`} style={{ left: 7 + depth * 14 }} />
                <span className="src-icon ic-folder"><FolderIcon /></span>
                {renaming === fo.id ? (
                  <input
                    className="src-rename"
                    defaultValue={fo.name}
                    autoFocus
                    aria-label="Folder name"
                    onFocus={(e) => e.target.select()}
                    onClick={(e) => e.stopPropagation()}
                    onBlur={(e) => finishRename(fo.id, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') finishRename(fo.id, e.currentTarget.value)
                      if (e.key === 'Escape') finishRename(fo.id, null)
                    }}
                  />
                ) : (
                  <span className="src-label">{fo.name}</span>
                )}
              </div>
              {isOpen && <ul>{level(fo.id, depth + 1)}</ul>}
            </li>
          )
        })}
        {playlists.map((pl) => (
          <li
            key={pl.id}
            className={`src${selected === pl.id ? ' sel' : ''}`}
            style={pad}
            title={pl.name}
            onClick={() => onOpen(pl)}
            onContextMenu={(e) => openMenu(e, { playlist: pl })}
            {...source({ kind: 'playlist', id: pl.id })}
            {...target(id)}
          >
            <span className="src-icon"><span className="ic-playlist"><PlaylistIcon /></span></span>
            <span className="src-label">{pl.name}</span>
            {playingContext === pl.uri && <span className="src-playing"><PlayingSpeaker /></span>}
          </li>
        ))}
      </>
    )
  }

  const act = (fn: () => void) => () => {
    setMenu(null)
    fn()
  }
  const inFolder = menu?.playlist && f.folders.find((x) => x.items.includes(menu.playlist!.id))
  const byName = [...f.folders].sort((a, b) => a.name.localeCompare(b.name))

  return (
    <div className="pl-tree">
      <h3 className={over === 'top' ? 'drop' : ''} {...target(null)}>
        PLAYLISTS
        <button className="pl-add" title="New playlist folder" aria-label="New playlist folder" onClick={() => startRename(f.create())}>
          <PlusIcon />
        </button>
      </h3>
      <ul>{level(null, 0)}</ul>

      {menu && (
        <>
          <div className="popover-scrim" onClick={() => setMenu(null)} onContextMenu={(e) => (e.preventDefault(), setMenu(null))} />
          <div className="popover pl-menu" style={{ left: menu.x, ...(menu.y > window.innerHeight / 2 ? { bottom: window.innerHeight - menu.y } : { top: menu.y }) }}>
            {menu.playlist && (
              <>
                <button className="popover-item" onClick={act(() => startRename(f.create(null, menu.playlist!.id)))}>New Folder with Playlist</button>
                {inFolder && <button className="popover-item" onClick={act(() => f.movePlaylist(menu.playlist!.id, null))}>Remove from “{inFolder.name}”</button>}
                {byName.some((x) => x !== inFolder) && <div className="popover-head pl-menu-head">Move to</div>}
                {byName.filter((x) => x !== inFolder).map((x) => (
                  <button key={x.id} className="popover-item" onClick={act(() => f.movePlaylist(menu.playlist!.id, x.id))}>
                    <span className="ic-folder"><FolderIcon /></span> {x.name}
                  </button>
                ))}
              </>
            )}
            {menu.folder && (
              <>
                <button className="popover-item" onClick={act(() => startRename(menu.folder!.id))}>Rename</button>
                <button className="popover-item" onClick={act(() => startRename(f.create(menu.folder!.id)))}>New Folder Inside</button>
                {menu.folder.parent && <button className="popover-item" onClick={act(() => f.moveFolder(menu.folder!.id, null))}>Move to Top</button>}
                <button className="popover-item" onClick={act(() => f.remove(menu.folder!.id))}>Delete Folder (keeps playlists)</button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  )
}
