import type { Album } from '../spotify/api'
import { PlayIcon } from './icons'

interface Props {
  albums: (Album & { count?: number })[]
  selectedId: string | null
  onSelect: (a: Album) => void
  onOpen: (a: Album) => void
  onPlay: (a: Album) => void
}

export function AlbumGrid({ albums, selectedId, onSelect, onOpen, onPlay }: Props) {
  return (
    <div className="grid">
      {albums.map((a) => (
        <div
          key={a.id}
          className={`grid-item${a.id === selectedId ? ' sel' : ''}`}
          onClick={() => onSelect(a)}
          onDoubleClick={() => onOpen(a)}
        >
          <div className="grid-art">
            {a.image ? <img src={a.image} alt="" loading="lazy" /> : <div className="grid-blank" />}
            <button
              className="grid-play"
              onClick={(e) => {
                e.stopPropagation()
                onPlay(a)
              }}
              aria-label={`Play ${a.name}`}
            >
              <PlayIcon size={12} />
            </button>
          </div>
          <div className="grid-title">{a.name}</div>
          <div className="grid-artist">{a.artist}</div>
        </div>
      ))}
      {albums.length === 0 && <div className="grid-empty">No albums</div>}
    </div>
  )
}
