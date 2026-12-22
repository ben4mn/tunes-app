import type { Player } from '../spotify/usePlayer'
import type { Folders } from '../folders'
import { AlbumsIcon, ClockIcon, DeviceIcon, MusicNote, PlayingSpeaker, StoreIcon } from './icons'
import { PlaylistTree } from './PlaylistTree'

export type Source =
  | { kind: 'music' }
  | { kind: 'albums' }
  | { kind: 'recent' }
  | { kind: 'search'; q: string }
  | { kind: 'playlist'; id: string }
  | { kind: 'album'; id: string; name: string }

export const sameSource = (a: Source, b: Source) =>
  a.kind === b.kind &&
  (a.kind !== 'playlist' || a.id === (b as typeof a).id) &&
  (a.kind !== 'album' || a.id === (b as typeof a).id)

interface Props {
  source: Source
  setSource: (s: Source) => void
  folders: Folders
  p: Player
  showArtwork: boolean
  playingContext: string | null
  lastSearch: string
}

function Item({
  active,
  onClick,
  icon,
  label,
  playing,
  title,
}: {
  active: boolean
  onClick: () => void
  icon: React.ReactNode
  label: string
  playing?: boolean
  title?: string
}) {
  return (
    <li className={`src${active ? ' sel' : ''}`} onClick={onClick} title={title ?? label}>
      <span className="src-icon">{icon}</span>
      <span className="src-label">{label}</span>
      {playing && (
        <span className="src-playing">
          <PlayingSpeaker />
        </span>
      )}
    </li>
  )
}

export function Sidebar({ source, setSource, folders, p, showArtwork, playingContext, lastSearch }: Props) {
  const is = (s: Source) => sameSource(source, s)

  return (
    <nav className="sidebar">
      <div className="sources">
        <h3>LIBRARY</h3>
        <ul>
          <Item active={is({ kind: 'music' })} onClick={() => setSource({ kind: 'music' })} icon={<span className="ic-music"><MusicNote /></span>} label="Music" playing={playingContext === 'music'} />
          <Item active={is({ kind: 'albums' })} onClick={() => setSource({ kind: 'albums' })} icon={<span className="ic-albums"><AlbumsIcon /></span>} label="Albums" />
          <Item active={is({ kind: 'recent' })} onClick={() => setSource({ kind: 'recent' })} icon={<span className="ic-clock"><ClockIcon /></span>} label="Recently Played" />
        </ul>

        <h3>STORE</h3>
        <ul>
          <Item
            active={source.kind === 'search'}
            onClick={() => setSource({ kind: 'search', q: lastSearch })}
            icon={<span className="ic-store"><StoreIcon /></span>}
            label="Spotify"
            title="Type in Search and press Return"
          />
        </ul>

        <h3>DEVICES</h3>
        <ul>
          {p.speakers.map((s) => (
            <Item
              key={s.key}
              active={false}
              onClick={s.pick}
              icon={<span className="ic-device"><DeviceIcon type={s.type} /></span>}
              label={s.label}
              playing={(s.active || (s.key === p.localId && !p.activeDevice)) && p.playing}
              title={`Play on ${s.label}`}
            />
          ))}
          {p.speakers.length === 0 && <li className="src src-empty">Open Spotify on a device</li>}
        </ul>

        <PlaylistTree
          f={folders}
          selected={source.kind === 'playlist' ? source.id : null}
          onOpen={(pl) => setSource({ kind: 'playlist', id: pl.id })}
          playingContext={playingContext}
        />
      </div>
      {showArtwork && (
        <div className="artwork-viewer">
          <div className="artwork-head">{p.track ? 'Now Playing' : 'Nothing Playing'}</div>
          <div className="artwork-box">
            {p.track?.album.imageLarge ? <img src={p.track.album.imageLarge} alt="" /> : <div className="artwork-empty">No Artwork</div>}
          </div>
        </div>
      )}
    </nav>
  )
}
