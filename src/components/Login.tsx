import { useState } from 'react'
import { builtInClientId, getClientId, login, redirectUri, setClientId } from '../spotify/auth'
import { MusicNote } from './icons'

export function Login({ error }: { error: string | null }) {
  const [id, setId] = useState(getClientId() ?? '')
  // Shown again while an ID was typed in here, so a wrong one can be corrected.
  const needsId = !builtInClientId
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  return (
    <div className="login">
      <div className="login-window">
        <div className="login-note"><MusicNote size={56} /></div>
        <h1>Tunes</h1>
        <p className="login-sub">Your Spotify library, the way it used to look.</p>
        {needsId && (
          <div className="login-setup">
            <p className="login-hint">
              Tunes runs on your own free Spotify app. In the{' '}
              <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noreferrer">
                Spotify dashboard
              </a>
              , create one with <b>Web API</b> and <b>Web Playback SDK</b>, and this redirect URI:
            </p>
            <div className="login-uri">
              <code>{redirectUri()}</code>
              <button
                type="button"
                onClick={() =>
                  navigator.clipboard.writeText(redirectUri()).then(
                    () => setCopied(true),
                    () => {},
                  )
                }
              >
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <label>
              Then paste its Client ID
              <input value={id} onChange={(e) => setId(e.target.value.trim())} placeholder="32 letters and numbers" autoComplete="off" spellCheck={false} />
            </label>
          </div>
        )}
        <button
          className="aqua-btn"
          disabled={busy || (needsId && !/^[0-9a-f]{32}$/i.test(id))}
          onClick={async () => {
            if (needsId) setClientId(id)
            setBusy(true)
            await login()
          }}
        >
          Sign In with Spotify
        </button>
        {error && <p className="login-error">{error}</p>}
        <p className="login-fine">
          Playback needs Spotify Premium. <a href="?demo">Try the demo</a>, no account needed.
        </p>
      </div>
    </div>
  )
}
