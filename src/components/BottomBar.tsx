import { useEffect, useRef, useState } from 'react'
import { HERE, type Player } from '../spotify/usePlayer'
import { ArtworkIcon, DeviceIcon, PlusIcon, RepeatIcon, ShuffleIcon, SpeakersIcon } from './icons'

interface Props {
  p: Player
  status: string
  showArtwork: boolean
  toggleArtwork: () => void
  onRefresh: () => void
  onCar: () => void
  onImport: (file: File) => void
  /** null = still checking, or no store here; false = signed out of the store (library sync off). */
  synced: boolean | null
  signInUrl: string
  /** Show the one-time "sign in to sync" hint in the status line. */
  syncHint: boolean
  dismissHint: () => void
}

export function BottomBar({ p, status, showArtwork, toggleArtwork, onRefresh, onCar, onImport, synced, signInUrl, syncHint, dismissHint }: Props) {
  const [open, setOpen] = useState(false)
  const [libOpen, setLibOpen] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  // A play with nowhere to go opens the picker.
  useEffect(() => {
    if (p.needDevice) setOpen(true)
  }, [p.needDevice])

  return (
    <footer className="bottombar">
      <div className="bb-left">
        <button className={`bb-btn${libOpen ? ' on' : ''}`} onClick={() => setLibOpen((v) => !v)} title="Library" aria-label="Library menu">
          <PlusIcon />
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,.zip,application/json,application/zip"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) onImport(f)
          }}
        />
        {libOpen && (
          <>
            <div className="popover-scrim" onClick={() => setLibOpen(false)} />
            <div className="popover popover-left">
              <button
                className="popover-item"
                onClick={() => {
                  setLibOpen(false)
                  onRefresh()
                }}
              >
                Refresh Library
              </button>
              <button
                className="popover-item"
                onClick={() => {
                  setLibOpen(false)
                  fileRef.current?.click()
                }}
              >
                Import Spotify Data…
              </button>
              {synced === false && (
                <a className="popover-item" href={signInUrl}>
                  Sign in to sync your library across devices
                </a>
              )}
              <div className="popover-note">
                {synced
                  ? 'Library sync is on: your devices share one copy of your library.'
                  : 'Import takes YourLibrary.json or the my_spotify_data.zip from Spotify’s privacy page. You can also drop it on the window.'}
              </div>
            </div>
          </>
        )}
        <button className={`bb-btn${p.shuffle ? ' on' : ''}`} onClick={p.toggleShuffle} title="Shuffle" aria-label="Shuffle">
          <ShuffleIcon />
        </button>
        <button className={`bb-btn${p.repeat !== 'off' ? ' on' : ''}`} onClick={p.cycleRepeat} title="Repeat" aria-label="Repeat">
          <RepeatIcon one={p.repeat === 'track'} />
        </button>
        <button className={`bb-btn hide-narrow${showArtwork ? ' on' : ''}`} onClick={toggleArtwork} title="Show artwork" aria-label="Show artwork">
          <ArtworkIcon />
        </button>
        <button className="bb-btn" onClick={onCar} title="Car Mode" aria-label="Car Mode">
          <svg width="18" height="12" viewBox="0 0 18 12">
            <path d="M3 5l1.6-3.4A1.5 1.5 0 016 .8h6a1.5 1.5 0 011.4.8L15 5h1a1 1 0 011 1v3.5a.5.5 0 01-.5.5H15a1.5 1.5 0 01-3 0H6a1.5 1.5 0 01-3 0H1.5a.5.5 0 01-.5-.5V6a1 1 0 011-1zm1.4 0h9.2l-1.2-2.6a.6.6 0 00-.5-.3H6.1a.6.6 0 00-.5.3z" fill="currentColor" />
          </svg>
        </button>
      </div>
      <div className="bb-status">
        {p.message ??
          (syncHint ? (
            <a className="sync-hint" href={signInUrl} onClick={dismissHint}>
              Sign in to sync your library across devices
            </a>
          ) : (
            status
          ))}
      </div>
      <div className="bb-right">
        <button
          className={`bb-btn speakers${open ? ' on' : ''}`}
          onClick={() => {
            p.refreshDevices()
            setOpen((v) => !v)
          }}
          title="Choose where to play"
        >
          <SpeakersIcon />
          <span className="speakers-name">{p.activeDevice ? (p.isLocal ? HERE.short : p.activeDevice.name) : 'Speakers'}</span>
        </button>
        {open && (
          <>
            <div
              className="popover-scrim"
              onClick={() => {
                setOpen(false)
                if (p.needDevice) p.dismissNeedDevice()
              }}
            />
            <div className="popover">
              <div className="popover-head">Play on</div>
              {p.speakers.map((s) => (
                <button
                  key={s.key}
                  className={`popover-item${s.active ? ' active' : ''}`}
                  onClick={() => {
                    s.pick()
                    setOpen(false)
                  }}
                >
                  <DeviceIcon type={s.type} /> {s.label} {s.active && <span className="check">✓</span>}
                </button>
              ))}
              {p.speakers.length === 0 && (
                <div className="popover-note">Open Spotify on any device and it will show up here.</div>
              )}
              {p.localError && <div className="popover-note">{p.localError}</div>}
            </div>
          </>
        )}
      </div>
    </footer>
  )
}
