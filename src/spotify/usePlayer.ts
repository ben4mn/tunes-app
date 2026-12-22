import { useCallback, useEffect, useRef, useState } from 'react'
import { getToken } from './auth'
import { cooldownUntil, player as remote, slimTrack, type ApiError, type Device, type Track } from './api'
import { isDemo } from '../demo'

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    onSpotifyWebPlaybackSDKReady?: () => void
    Spotify?: any
  }
}

export type Repeat = 'off' | 'context' | 'track'

export interface PlayerState {
  /** This page's own Spotify Connect device. */
  localId: string | null
  localError: string | null
  activeDevice: { id: string; name: string; type: string; fixedVolume?: boolean } | null
  track: Track | null
  playing: boolean
  position: number
  positionAt: number
  duration: number
  shuffle: boolean
  repeat: Repeat
  volume: number
  devices: Device[]
  message: string | null
  /** A play is waiting for the user to pick a device. */
  needDevice: boolean
  /** Spotify's name for the device Tunes runs on (phones), learned from the open-Spotify handoff. */
  thisDeviceName: string | null
}

/** The last thing that played, so Now Playing isn't blank while Spotify is asked. */
const last = (() => {
  if (isDemo) return null
  try {
    return JSON.parse(localStorage.getItem('tunes.last') ?? 'null') as Partial<PlayerState> | null
  } catch {
    return null
  }
})()

const initial: PlayerState = {
  localId: null,
  localError: null,
  activeDevice: null,
  track: last?.track ?? null,
  playing: false,
  position: last?.position ?? 0,
  positionAt: 0,
  duration: last?.duration ?? 0,
  shuffle: last?.shuffle ?? false,
  repeat: last?.repeat ?? 'off',
  volume: Number(localStorage.getItem('tunes.vol') ?? 70),
  devices: (() => {
    try {
      return JSON.parse(localStorage.getItem('tunes.devices') ?? '[]') as Device[]
    } catch {
      return []
    }
  })(),
  message: null,
  needDevice: false,
  thisDeviceName: localStorage.getItem('tunes.thisDevice'),
}

/** A row in the speaker lists. */
export interface Speaker {
  key: string
  label: string
  type: string
  active: boolean
  pick: () => void
}

/** A play request: the main body, and a plain-track-list fallback for when a context is refused. */
interface PlayReq {
  primary: object
  fallback?: object
  /** The song this starts with, if known, to show as soon as a remote speaker accepts it. */
  show?: { track: Track; position: number }
}

const PENDING = 'tunes.openPending'
const LAST_REQ = 'tunes.lastReq'

/**
 * What the last command should lead to. Spotify's reported state lags a few seconds behind, so
 * until this is met (or runs out) older reports are ignored instead of flipping the display back.
 */
interface Expect {
  until: number
  device?: string
  playing?: boolean
  /** The song that was on before a skip or a new play. */
  notUri?: string
}
const SETTLE = 7000

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const deviceGone = (e: unknown) => (e as ApiError).status === 404 && /device/i.test((e as Error).message)

const ua = navigator.userAgent
const IPAD = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) // iPadOS says it's a Mac
const IOS = IPAD || /iPhone|iPod/.test(ua)
/** Phones and tablets can play in the page too, but only after a tap, and iOS keeps the volume to itself. */
const PHONE = IOS || /Android/i.test(ua)
const KIND = IPAD ? 'iPad' : IOS ? 'iPhone' : PHONE ? 'phone' : 'Computer'
/** This page's own player, as the speaker lists show it. */
export const HERE = PHONE ? { label: `This ${KIND}`, short: `This ${KIND}`, type: 'Smartphone' } : { label: 'This Computer', short: 'Computer', type: 'Computer' }
const DEMO_DEVICES: Device[] = [
  { id: 'demo-here', name: HERE.label, type: HERE.type, is_active: false, volume_percent: 70 },
  { id: 'demo-echo', name: 'Kitchen Echo', type: 'Speaker', is_active: false, volume_percent: 40 },
]
/** What other devices see this page as, so "Tunes" on a Mac isn't mistaken for the phone in your hand. */
const PLAYER_NAME = `Tunes on ${KIND !== 'Computer' ? KIND : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'computer'}`

/** iOS: "playback" keeps going with the mute switch on; "ambient" (click sounds) doesn't stop the Spotify app. */
function audioSession(type: 'playback' | 'ambient') {
  const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession
  if (PHONE && session && session.type !== type) session.type = type
}

const REPEAT_MODES: Repeat[] = ['off', 'context', 'track']

/** A small rolling log of player events (localStorage "tunes.log"), for chasing playback glitches. */
export function plog(...parts: unknown[]) {
  try {
    const log = JSON.parse(localStorage.getItem('tunes.log') ?? '[]') as string[]
    log.push(new Date().toISOString().slice(11, 23) + ' ' + parts.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '))
    localStorage.setItem('tunes.log', JSON.stringify(log.slice(-200)))
  } catch {
    /* ignore */
  }
}

function loadSdk() {
  if (document.getElementById('spotify-sdk')) return
  const s = document.createElement('script')
  s.id = 'spotify-sdk'
  s.src = 'https://sdk.scdn.co/spotify-player.js'
  document.body.appendChild(s)
}

/** `library`: the liked songs, to carry on through when a resumed song's own list isn't known. */
export function usePlayer(library: { readonly current: Track[] }) {
  const [st, setSt] = useState<PlayerState>(initial)
  const sdk = useRef<any>(null)
  const stRef = useRef(st)
  stRef.current = st
  const expected = useRef<Expect | null>(null)
  const expecting = () => (expected.current && Date.now() < expected.current.until ? expected.current : null)
  const expect = (e: Omit<Expect, 'until'>) => void (expected.current = { ...expecting(), ...e, until: Date.now() + SETTLE })
  /** When the user last moved the volume; reports from before that are out of date. */
  const volumeAt = useRef(0)
  /** Whether Spotify has been asked yet what is playing. */
  const polled = useRef(false)
  /** Counts connections of this page's player, to tell a new one from the old. */
  const readyCount = useRef(0)
  const chosenRemote = useRef(false)
  /** The user picked this page's own player (on a phone, instead of the Spotify app). */
  const chosenHere = useRef(false)
  const pendingPlay = useRef<PlayReq | null>(null)
  /** The list being played, to show the next song at once on a remote speaker. */
  const playlistRef = useRef<Track[]>([])

  // Remember the current song and speakers between visits.
  const saveLast = () => {
    const s = stRef.current
    if (isDemo || !s.track) return
    const position = Math.min(s.playing ? s.position + Math.max(0, Date.now() - s.positionAt) : s.position, s.duration || Infinity)
    localStorage.setItem('tunes.last', JSON.stringify({ track: s.track, position, duration: s.duration, shuffle: s.shuffle, repeat: s.repeat }))
  }
  useEffect(() => {
    const t = setTimeout(saveLast, 1000)
    return () => clearTimeout(t)
  }, [st.track, st.playing, st.shuffle, st.repeat]) // eslint-disable-line react-hooks/exhaustive-deps
  // Leaving the page: keep how far into the song it got, so Play can pick up there.
  useEffect(() => {
    window.addEventListener('pagehide', saveLast)
    return () => window.removeEventListener('pagehide', saveLast)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!isDemo && st.devices.length) localStorage.setItem('tunes.devices', JSON.stringify(st.devices))
  }, [st.devices])

  const patch = useCallback((p: Partial<PlayerState>) => setSt((s) => ({ ...s, ...p })), [])
  const say = useCallback(
    (message: string | null) => {
      patch({ message })
      if (message) setTimeout(() => setSt((s) => (s.message === message ? { ...s, message: null } : s)), 6000)
    },
    [patch],
  )

  // ----- local playback via the Web Playback SDK -----
  useEffect(() => {
    if (isDemo) return
    let retry = 0
    const init = () => {
      if (sdk.current) return
      const p = new window.Spotify.Player({
        name: PLAYER_NAME,
        enableMediaSession: PHONE, // lock-screen controls
        getOAuthToken: (cb: (t: string) => void) => getToken().then((t) => t && cb(t)),
        volume: stRef.current.volume / 100,
      })
      p.addListener('ready', ({ device_id }: { device_id: string }) => {
        plog('sdk ready', device_id.slice(0, 8))
        retry = 0
        readyCount.current++
        patch({ localId: device_id, localError: null })
      })
      p.addListener('not_ready', () => {
        // The SDK lost its connection (sleep, network change). Reconnect rather than going dead.
        plog('sdk not_ready')
        patch({ localId: null })
        const reconnect = async () => {
          if (sdk.current !== p || stRef.current.localId) return
          // Still offline: try again, waiting a little longer each time.
          const ok = await p.connect().catch(() => false)
          if (!ok) setTimeout(reconnect, Math.min(2000 * 2 ** ++retry, 30_000))
        }
        setTimeout(reconnect, 2000)
      })
      p.addListener('initialization_error', ({ message }: any) => {
        plog('sdk init error', message)
        patch({ localError: message })
      })
      p.addListener('authentication_error', ({ message }: any) => {
        plog('sdk auth error', message)
        patch({ localError: message })
        // Usually an expired token: get a new one and reconnect once.
        getToken(true).then(() => setTimeout(() => sdk.current === p && p.connect(), 1000))
      })
      p.addListener('account_error', () => patch({ localError: 'Spotify Premium is needed to play here.' }))
      p.addListener('playback_error', ({ message }: any) => {
        plog('sdk playback error', message)
        say(message)
      })
      // The browser blocked sound until the page is clicked (autoplay rules).
      p.addListener('autoplay_failed', () => {
        plog('sdk autoplay_failed')
        say('Your browser held the sound back. Press Play to start.')
        setSt((prev) => ({ ...prev, playing: false }))
      })
      p.addListener('player_state_changed', (s: any) => {
        if (!s) {
          // Playback moved off this computer: find out where it went.
          setSt((prev) => (prev.activeDevice?.id === prev.localId ? { ...prev, activeDevice: null, playing: false } : prev))
          setTimeout(() => pollRef.current(), 800)
          return
        }
        const cur = s.track_window?.current_track
        const ex = expecting()
        // Leftover events from before the last command: another speaker was picked, or this is the old song.
        if (ex?.device && ex.device !== stRef.current.localId) return
        if (ex?.notUri && cur?.uri === ex.notUri) return
        // A starting song is first reported as paused at 0:00. Don't flash the Play button for that.
        const starting = s.paused && ex?.playing === true && (s.loading || s.position === 0)
        if (cur?.uri !== stRef.current.track?.uri || s.paused !== !stRef.current.playing)
          plog('sdk state', s.paused ? 'paused' : 'playing', cur?.name, Math.round(s.position / 1000) + 's', s.loading ? 'loading' : '')
        setSt((prev) => ({
          ...prev,
          activeDevice: { id: prev.localId ?? '', name: HERE.label, type: HERE.type },
          track: cur ? slimTrack({ ...cur, type: 'track' }) : prev.track,
          playing: starting || !s.paused,
          position: s.position,
          positionAt: Date.now(),
          duration: s.duration,
          shuffle: s.shuffle,
          repeat: REPEAT_MODES[s.repeat_mode] ?? 'off',
          // Coming back from another speaker: show this player's own volume again.
          volume: prev.activeDevice?.id === prev.localId ? prev.volume : Number(localStorage.getItem('tunes.vol') ?? 70),
        }))
      })
      p.connect()
      sdk.current = p
    }
    // The SDK calls this once when it loads; if it already loaded (a remount), start now.
    if (window.Spotify?.Player) init()
    else window.onSpotifyWebPlaybackSDKReady = init
    loadSdk()
    return () => {
      sdk.current?.disconnect()
      sdk.current = null
    }
  }, [patch, say])

  // Read through the ref: media-key handlers and timers hold on to older renders.
  const isLocal = () => !!stRef.current.localId && stRef.current.activeDevice?.id === stRef.current.localId

  // ----- remote state polling (phone, or another device is playing) -----
  const poll = useCallback(async () => {
    if (isDemo) return
    const s = stRef.current
    // While this computer is the player, the SDK's own events are the truth. Asking the
    // Web API too would only bring back older, laggier state and make the display jump.
    if (s.localId && s.activeDevice?.id === s.localId) return
    if (Date.now() < cooldownUntil()) return
    try {
      const r = await remote.state()
      polled.current = true
      // This computer took over while Spotify was answering: the answer is out of date.
      if (isLocal()) return
      const ex = expecting()
      if (ex) {
        const caughtUp =
          !!r?.device &&
          (!ex.device || r.device.id === ex.device) &&
          (ex.playing === undefined || r.is_playing === ex.playing) &&
          (!ex.notUri || r.item?.uri !== ex.notUri)
        if (!caughtUp) return pollSoon(2000)
        expected.current = null
      }
      if (!r || !r.device) return patch({ activeDevice: null, playing: false })
      if (r.device.id === stRef.current.localId) {
        // Playback is (now) here: the SDK takes over from this point.
        setSt((prev) => ({ ...prev, activeDevice: { id: r.device.id, name: HERE.label, type: HERE.type } }))
        return
      }
      const item = r.item && r.item.type === 'track' ? slimTrack(r.item) : null
      setSt((prev) => ({
        ...prev,
        activeDevice: { id: r.device.id, name: r.device.id === prev.localId ? HERE.label : r.device.name, type: r.device.type, fixedVolume: r.device.supports_volume === false },
        track: item ?? prev.track,
        playing: r.is_playing,
        position: r.progress_ms ?? 0,
        positionAt: Date.now(),
        duration: item?.duration ?? prev.duration,
        shuffle: r.shuffle_state,
        repeat: r.repeat_state,
        // So does a volume the user is changing right now.
        volume: Date.now() - volumeAt.current < 5000 ? prev.volume : r.device.volume_percent ?? prev.volume,
      }))
    } catch {
      /* transient */
    }
  }, [patch]) // eslint-disable-line react-hooks/exhaustive-deps
  const pollRef = useRef(poll)
  pollRef.current = poll
  const pollTimer = useRef(0)
  /** One follow-up poll; a newer request replaces the one waiting. */
  function pollSoon(ms: number) {
    clearTimeout(pollTimer.current)
    pollTimer.current = window.setTimeout(() => pollRef.current(), ms)
  }

  // While playing here, correct the position from the SDK now and then (no network).
  useEffect(() => {
    const id = setInterval(async () => {
      const s = stRef.current
      if (!sdk.current || !s.localId || s.activeDevice?.id !== s.localId || !s.playing) return
      const cur = await sdk.current.getCurrentState?.()
      if (cur) setSt((prev) => ({ ...prev, position: cur.position, positionAt: Date.now(), playing: !cur.paused }))
    }, 5000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    // Poll quickly while something plays elsewhere, slowly when idle, never when hidden.
    let timer = 0
    let alive = true
    const loop = async () => {
      if (document.visibilityState === 'visible') await poll()
      if (!alive) return
      const s = stRef.current
      const localPlaying = s.playing && !!s.localId && s.activeDevice?.id === s.localId
      // Look again right as the song ends, so the next one shows up on time.
      const left = s.duration - (s.position + Date.now() - s.positionAt) + 800
      timer = window.setTimeout(loop, localPlaying ? 15000 : s.playing ? Math.max(1500, Math.min(5000, left)) : 30000)
    }
    loop()
    let hiddenAt = 0
    const onVis = () => {
      if (document.visibilityState === 'hidden') return void (hiddenAt = Date.now())
      poll()
      if (Date.now() - hiddenAt > 5 * 60_000) refreshDevicesRef.current()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      alive = false
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [poll])

  /** Devices are fetched at start, when a speaker menu opens, and after the app was away a while. */
  const refreshDevices = useCallback(async () => {
    if (isDemo) return patch({ devices: DEMO_DEVICES })
    try {
      patch({ devices: await remote.devices('user') })
    } catch {
      /* ignore */
    }
  }, [patch])
  const refreshDevicesRef = useRef(refreshDevices)
  refreshDevicesRef.current = refreshDevices

  useEffect(() => {
    refreshDevices()
  }, [refreshDevices])

  const soon = () => pollSoon(1200)

  /** The Spotify app on this phone: known by name, or the only phone there is. */
  const spotifyApp = (devices: Device[]) => {
    const phones = devices.filter((d) => d.type === 'Smartphone' || d.type === 'Tablet')
    return phones.find((d) => d.name === stRef.current.thisDeviceName) ?? (phones.length === 1 ? phones[0] : undefined)
  }

  /** Which device a new "play" should go to. */
  const targetDevice = async (): Promise<string | null> => {
    const s = stRef.current
    if (PHONE && !chosenHere.current) {
      const on = s.activeDevice
      // Keep using a speaker that was picked here, or one that's already playing. Not a computer:
      // that's usually a forgotten tab, and the music would start in another room.
      if (on?.id && on.id !== s.localId && (chosenRemote.current || (s.playing && on.type !== 'Computer'))) return on.id
    }
    // Otherwise play here, unless the user picked another speaker.
    // On a phone that's also the answer when the picked speaker has gone away: the Spotify app falls
    // asleep soon after a pause, and playing here needs no trip to open it.
    const here = !chosenRemote.current || (PHONE && !s.activeDevice)
    if (s.localId && here) return s.localId
    if (here && !s.localError) {
      // The player here is still connecting. Wait for it rather than starting on some other speaker.
      if (!s.localId) say('Starting the player…')
      for (let i = 0; i < 40 && !stRef.current.localId && !stRef.current.localError; i++) await sleep(200)
      say(null)
      if (stRef.current.localId) return stRef.current.localId
      if (!s.activeDevice?.id) return null
    }
    if (s.activeDevice?.id) return s.activeDevice.id
    if (s.localId) return s.localId
    const devices = await remote.devices('user').catch(() => [] as Device[])
    patch({ devices })
    const mine = devices.find((d) => d.name === s.thisDeviceName)
    const phone = mine ?? devices.find((d) => d.type === 'Smartphone') ?? devices[0]
    return phone?.id ?? null
  }

  const playOn = async (device: string, req: PlayReq, retried = false) => {
    const local = device === stRef.current.localId
    audioSession(local ? 'playback' : 'ambient')
    expect({ device, playing: true })
    plog('play on', local ? 'this computer' : device.slice(0, 8))
    const attempt = async (body: object) => {
      try {
        await remote.play(device, body)
      } catch (e) {
        // "Device not found": a browser player that just connected, or a phone whose Spotify app is
        // asleep. Moving playback to it first registers or wakes it; then play again.
        if (!deviceGone(e)) throw e
        plog('device not found; transferring first')
        await remote.transfer(device, false)
        await sleep(900)
        await remote.play(device, body)
      }
    }
    try {
      await attempt(req.primary)
    } catch (e) {
      plog('play failed', (e as Error).message)
      if (!req.fallback || (e as ApiError).status === 429 || deviceGone(e)) throw e
      await attempt(req.fallback)
    }
    localStorage.setItem(LAST_REQ, JSON.stringify({ primary: req.primary }))
    if (local) {
      // The SDK reports what's playing here.
      if (PHONE) nudge(!retried)
      return
    }
    const d = stRef.current.devices.find((x) => x.id === device)
    patch({
      playing: true,
      ...(d ? { activeDevice: { id: d.id, name: d.name, type: d.type, fixedVolume: d.supports_volume === false } } : {}),
      ...(req.show ? { track: req.show.track, duration: req.show.track.duration, position: req.show.position, positionAt: Date.now() } : {}),
    })
  }

  /** Nowhere to play (yet): keep the request and let the UI show the speaker picker. */
  const askForDevice = (req: PlayReq) => {
    expected.current = null
    pendingPlay.current = req
    patch({ needDevice: true, playing: false })
  }

  /** Plays now if there's somewhere to play; otherwise asks the UI to show the device picker. */
  const playReq = (req: PlayReq) =>
    run(async () => {
      activate()
      const mine = ++playSeq.current
      // Show the song straight away, waiting at its start until Spotify confirms.
      const { show } = req
      if (show) patch({ track: show.track, duration: show.track.duration, position: show.position, positionAt: Date.now() + 5000, playing: true })
      const device = await targetDevice()
      if (mine !== playSeq.current) return // another song was picked meanwhile
      if (!device) return askForDevice(req)
      const wasPhone = PHONE && [stRef.current.activeDevice, ...stRef.current.devices].some((d) => d?.id === device && d.type === 'Smartphone')
      try {
        await playOn(device, req)
      } catch (e) {
        if (!deviceGone(e)) throw e
        // This page's own player was dropped (iOS does that to a page left alone): connect it again.
        // The same goes for the Spotify app here falling asleep: carry on in the page.
        if (device === stRef.current.localId || wasPhone) {
          const local = device === stRef.current.localId ? await reconnect() : stRef.current.localId
          if (local) {
            chosenRemote.current = false
            return playOn(local, req)
          }
        }
        // That speaker is really gone: ask for another one instead of just showing an error.
        askForDevice(req)
        refreshDevices()
      }
    })
  const playSeq = useRef(0)

  /** The song on display again, from where it left off. */
  const resumeReq = (): PlayReq | null => {
    const { track, position, duration, playing, positionAt } = stRef.current
    if (!track) return null
    const at_ms = playing ? position + Math.max(0, Date.now() - positionAt) : position
    const position_ms = Math.round(at_ms < duration - 3000 ? at_ms : 0)
    const at = library.current.findIndex((t) => t.uri === track.uri)
    // Queue the songs around it too; on its own, Next would just stop the music.
    const only = { uris: at < 0 ? [track.uri] : library.current.slice(Math.max(0, at - 50), at + 100).map((t) => t.uri), offset: { uri: track.uri }, position_ms }
    let primary: { context_uri?: string; uris?: string[] } | undefined
    try {
      primary = (JSON.parse(localStorage.getItem(LAST_REQ) ?? 'null') as PlayReq | null)?.primary
    } catch {
      /* ignore */
    }
    // Carry on through the same list or album, if the song is still part of it.
    const same = primary?.context_uri || primary?.uris?.includes(track.uri)
    const show = { track, position: position_ms }
    return same ? { primary: { ...primary, offset: { uri: track.uri }, position_ms }, fallback: only, show } : { primary: only, show }
  }
  /** Nothing is active on Spotify: start the song on display again. */
  const resume = () => {
    const req = resumeReq()
    return req ? playReq(req) : undefined
  }

  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
    } catch (e) {
      if (isDemo) return // demo mode fakes playback; Spotify calls there just fail quietly
      if (expected.current?.playing) patch({ playing: false })
      expected.current = null
      const msg = (e as Error).message
      say(/no active device/i.test(msg) ? 'Open Spotify on your phone or computer, then pick it from the speaker menu.' : msg)
    }
    soon()
  }

  /**
   * Lets this page make sound; browsers want this called straight from a click or tap.
   * Skipped on a phone while something else is playing: it would interrupt the Spotify app there.
   */
  const activate = (local = !PHONE || isLocal() || !stRef.current.activeDevice || !stRef.current.playing) => {
    if (!local) return
    audioSession('playback')
    sdk.current?.activateElement?.()
  }

  /** Gives this page's player a fresh connection. Returns its device id, or null if that failed. */
  const reconnect = async (): Promise<string | null> => {
    const p = sdk.current
    if (!p) return null
    plog('reconnecting the player here')
    const before = readyCount.current
    p.disconnect()
    await p.connect().catch(() => false)
    for (let i = 0; i < 40; i++) {
      await sleep(200)
      if (readyCount.current > before) return stRef.current.localId
    }
    return null
  }

  /** iPhones may leave a new song paused until it's asked again, or until the next tap. */
  const nudge = async (again = true) => {
    const mine = playSeq.current
    const stuck = async () => {
      if (mine !== playSeq.current || expecting()?.playing !== true) return false
      const s = await sdk.current?.getCurrentState?.()
      return !s ? 'gone' : s.paused && 'paused'
    }
    await sleep(2500)
    let why = await stuck()
    if (!why) return
    plog('not playing here yet:', why)
    if (why === 'paused') {
      await sdk.current.resume()
      await sleep(1200)
      why = await stuck()
      if (!why) return
    }
    // The connection went stale while the page was in the background.
    const req = again && resumeReq()
    if (req && (await reconnect())) {
      if (mine !== playSeq.current) return
      return run(() => playOn(stRef.current.localId!, req, true))
    }
    expected.current = null
    patch({ playing: false })
    say('Press Play to start the sound.')
  }

  /** Play `tracks[index]`, continuing through the list (or the context, if given). */
  const playList = (tracks: Track[], index: number, contextUri?: string) => {
    const t = tracks[index]
    if (!t) return
    if (isDemo) {
      // Demo: no Spotify. Show the song as playing on whichever device was picked.
      playlistRef.current = tracks
      return patch({ activeDevice: stRef.current.activeDevice ?? { id: 'demo-here', name: HERE.label, type: HERE.type }, track: t, playing: true, position: 0, positionAt: Date.now(), duration: t.duration })
    }
    const was = stRef.current.track?.uri
    expected.current = null
    expect({ playing: true, notUri: was === t.uri ? undefined : was })
    playlistRef.current = tracks
    const start = Math.max(0, index - 50)
    const list = { uris: tracks.slice(start, start + 150).map((x) => x.uri), offset: { position: index - start } }
    const show = { track: t, position: 0 }
    return playReq(contextUri ? { primary: { context_uri: contextUri, offset: { uri: t.uri } }, fallback: list, show } : { primary: list, show })
  }

  const playContext = (contextUri: string, first?: Track) => {
    if (isDemo) return
    expected.current = null
    playlistRef.current = []
    return playReq({ primary: { context_uri: contextUri }, show: first && !stRef.current.shuffle ? { track: first, position: 0 } : undefined })
  }

  const togglePlay = () => {
    if (isDemo) {
      const s = stRef.current
      return patch({ playing: !s.playing, position: s.position + (s.playing ? Math.max(0, Date.now() - s.positionAt) : 0), positionAt: Date.now() })
    }
    activate()
    if (isLocal() && sdk.current) {
      expected.current = null
      if (PHONE && !stRef.current.playing) {
        expect({ playing: true })
        patch({ playing: true, positionAt: Date.now() })
        nudge()
        return sdk.current.resume()
      }
      return sdk.current.togglePlay()
    }
    const s = stRef.current
    if (!s.activeDevice)
      return run(async () => {
        // Just opened: something may be on elsewhere that Tunes hasn't heard about yet.
        const r = polled.current ? undefined : await remote.state('user').catch(() => undefined)
        if (!r?.device || r.device.id === stRef.current.localId) return void (await resume())
        if (!r.is_playing) await remote.play(undefined)
        expect({ playing: true })
      })
    expect({ playing: !s.playing })
    patch({ playing: !s.playing, position: s.position + (s.playing ? Math.max(0, Date.now() - s.positionAt) : 0), positionAt: Date.now() })
    return run(async () => {
      try {
        await (s.playing ? remote.pause() : remote.play(undefined))
      } catch (e) {
        patch({ playing: s.playing })
        // The speaker went idle since: start the song again from here.
        if (s.playing || !deviceGone(e)) throw e
        patch({ activeDevice: null })
        await resume()
      }
    })
  }

  const skip = (dir: 'nextTrack' | 'previousTrack') => {
    // Back starts the song over first, like every iPod did.
    if (dir === 'previousTrack' && stRef.current.activeDevice && livePosition() > 3000) return seek(0)
    if (isLocal() && sdk.current) {
      expected.current = null
      expect({ playing: true })
      return sdk.current[dir]()
    }
    if (!stRef.current.activeDevice && stRef.current.track && !isDemo) return togglePlay()
    const s = stRef.current
    expect({ playing: true, notUri: s.track?.uri })
    // Playing straight through a list, the next song is known: show it now, not when Spotify gets round to it.
    const list = playlistRef.current
    const at = s.shuffle || s.repeat === 'track' ? -1 : list.findIndex((t) => t.uri === s.track?.uri)
    const to = at < 0 ? undefined : list[at + (dir === 'nextTrack' ? 1 : -1)]
    if (to) patch({ track: to, duration: to.duration, position: 0, positionAt: Date.now(), playing: true })
    if (isDemo) return
    return run(dir === 'nextTrack' ? remote.next : remote.previous)
  }
  const next = () => skip('nextTrack')
  const previous = () => skip('previousTrack')

  const seek = (ms: number) => {
    patch({ position: ms, positionAt: Date.now() })
    if (isDemo) return
    if (isLocal() && sdk.current) return sdk.current.seek(ms)
    return run(() => remote.seek(ms))
  }

  const volTimer = useRef<number>(0)
  /** Returns false (and says why) if this speaker's volume can't be set from here. */
  const setVolume = (pct: number): boolean => {
    // For the Spotify app on this phone, Spotify's volume is the phone's own, so the two match.
    // Where Spotify can't set it, don't pretend: the slider would drift from what you hear.
    const on = stRef.current.activeDevice
    if ((IOS && isLocal()) || on?.fixedVolume) {
      say(PHONE && (isLocal() || on?.type === 'Smartphone') ? `Use the volume buttons on your ${KIND}.` : `${on?.name} has its own volume control.`)
      return false
    }
    volumeAt.current = Date.now()
    patch({ volume: pct })
    localStorage.setItem('tunes.vol', String(pct))
    // The local player keeps its own volume, so always keep it in step.
    sdk.current?.setVolume(pct / 100)
    if (isLocal()) return true
    clearTimeout(volTimer.current)
    volTimer.current = window.setTimeout(() => remote.volume(pct).catch(() => say('This device does not allow volume control.')), 250)
    return true
  }

  const toggleShuffle = () => {
    const on = !stRef.current.shuffle
    patch({ shuffle: on })
    return run(() => remote.shuffle(on))
  }

  const cycleRepeat = () => {
    const mode = REPEAT_MODES[(REPEAT_MODES.indexOf(stRef.current.repeat) + 1) % 3]
    patch({ repeat: mode })
    return run(() => remote.repeat(mode))
  }

  const transferTo = (deviceId: string) =>
    run(async () => {
      activate(deviceId === stRef.current.localId)
      if (deviceId !== stRef.current.localId) audioSession('ambient')
      chosenRemote.current = deviceId !== stRef.current.localId
      chosenHere.current = !chosenRemote.current
      const picked = stRef.current.devices.find((x) => x.id === deviceId)
      // Several phones on the account: the first one picked on a phone is taken to be this one.
      if (PHONE && picked?.type === 'Smartphone' && !stRef.current.thisDeviceName) setThisDevice(picked.name)
      patch({ needDevice: false })
      const req = pendingPlay.current
      pendingPlay.current = null
      if (isDemo) {
        const d = DEMO_DEVICES.find((x) => x.id === deviceId)
        const t = stRef.current.track
        return patch({
          activeDevice: d ? { id: d.id, name: d.name, type: d.type, fixedVolume: d.supports_volume === false } : null,
          ...(t ? { track: t, playing: true, position: 0, positionAt: Date.now(), duration: t.duration } : {}),
        })
      }
      if (req) return playOn(deviceId, req)
      const s = stRef.current
      const d = s.devices.find((x) => x.id === deviceId)
      expected.current = null
      expect({ device: deviceId })
      if (d && deviceId !== s.localId) patch({ activeDevice: { id: d.id, name: d.name, type: d.type, fixedVolume: d.supports_volume === false } })
      try {
        await remote.transfer(deviceId, s.playing || !s.activeDevice)
        if (PHONE && deviceId === s.localId && (s.playing || !s.activeDevice)) {
          expect({ playing: true })
          nudge()
        }
      } catch (e) {
        patch({ activeDevice: s.activeDevice })
        throw e
      }
    })

  const dismissNeedDevice = () => {
    pendingPlay.current = null
    patch({ needDevice: false })
  }

  const setThisDevice = (name: string | null) => {
    if (name) localStorage.setItem('tunes.thisDevice', name)
    else localStorage.removeItem('tunes.thisDevice')
    patch({ thisDeviceName: name })
  }

  /**
   * The Spotify app keeps playing with the phone locked, so it's offered next to playing in the page.
   * When Tunes comes back to the front, the device that appeared is this phone: Tunes
   * remembers its name and starts the waiting song (or current playback) on it.
   */
  const wakeApp = (req: PlayReq | null) => {
    pendingPlay.current = req
    expected.current = null
    patch({ playing: false })
    openSpotifyHere()
  }

  /**
   * "Spotify App" in a phone's speaker lists: play in the Spotify app on this phone. If it's awake the
   * song starts there; if not, it's opened, and the song starts when Tunes is back in front.
   */
  const playOnPhone = () => {
    const req = pendingPlay.current ?? resumeReq()
    const app = spotifyApp(stRef.current.devices)
    patch({ needDevice: false })
    // Straight from the tap: iOS is stricter about opening apps later on.
    if (!app) return wakeApp(req)
    pendingPlay.current = null
    chosenRemote.current = true
    chosenHere.current = false
    if (stRef.current.activeDevice?.id === app.id && !req) return
    return run(async () => {
      try {
        if (req) await playOn(app.id, req)
        else await remote.transfer(app.id, true)
      } catch (e) {
        if (!deviceGone(e)) throw e
        wakeApp(req)
      }
    })
  }

  const openSpotifyHere = () => {
    const s = stRef.current
    sessionStorage.setItem(
      PENDING,
      JSON.stringify({ at: Date.now(), known: s.devices.map((d) => d.id), req: pendingPlay.current, resume: s.playing }),
    )
    patch({ needDevice: false })
    // Timers stop while Spotify is in front, so note the switch itself rather than the time.
    let left = false
    document.addEventListener('visibilitychange', () => (left = true), { once: true })
    location.href = 'spotify:'
    // If iOS didn't switch apps (it can insist on a direct tap), show the speakers: tapping
    // "Spotify App" there is one.
    setTimeout(() => {
      if (left || !sessionStorage.getItem(PENDING)) return
      sessionStorage.removeItem(PENDING)
      say('Tap “Spotify App” to open it.')
      patch({ needDevice: true })
    }, 2500)
  }

  useEffect(() => {
    let tries = 0
    const finish = async () => {
      const raw = sessionStorage.getItem(PENDING)
      if (!raw || document.visibilityState !== 'visible') return
      const pend = JSON.parse(raw) as { at: number; known: string[]; req: PlayReq | null; resume: boolean }
      if (Date.now() - pend.at > 5 * 60_000) return sessionStorage.removeItem(PENDING)
      const devices = await remote.devices('user').catch(() => [] as Device[])
      patch({ devices })
      const fresh = devices.find((d) => (d.type === 'Smartphone' || d.type === 'Tablet') && !pend.known.includes(d.id))
      const here = fresh ?? spotifyApp(devices)
      if (!here) {
        // The app can take a few seconds to show up as a device.
        if (++tries < 6) return void setTimeout(finish, 2000)
        sessionStorage.removeItem(PENDING)
        say(`Couldn't find Spotify on this ${KIND}. Start any song there once, then pick it in Speakers.`)
        return
      }
      sessionStorage.removeItem(PENDING)
      tries = 0
      setThisDevice(here.name)
      chosenRemote.current = true
      chosenHere.current = false
      await run(async () => {
        if (pend.req) await playOn(here.id, pend.req)
        else await remote.transfer(here.id, true)
      })
    }
    const onVis = () => {
      tries = 0
      finish()
    }
    document.addEventListener('visibilitychange', onVis)
    finish()
    return () => document.removeEventListener('visibilitychange', onVis)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  /** Interpolated position for smooth display. */
  const livePosition = () => {
    const s = stRef.current
    const p = s.playing ? s.position + Math.max(0, Date.now() - s.positionAt) : s.position
    return Math.min(p, s.duration || p)
  }

  // One list for every layout. The player here comes first; on phones, then the phone's Spotify app.
  const app = PHONE ? spotifyApp(st.devices) : undefined
  const speakers: Speaker[] = [
    ...(st.localId ? [{ key: st.localId, label: HERE.label, type: HERE.type, active: isLocal(), pick: () => void transferTo(st.localId!) }] : []),
    ...(PHONE ? [{ key: 'phone', label: 'Spotify App', type: 'Smartphone', active: !!app && st.activeDevice?.id === app.id, pick: playOnPhone }] : []),
    ...st.devices
      .filter((d) => d.id !== st.localId && d.id !== app?.id)
      .map((d) => ({ key: d.id, label: d.name, type: d.type, active: st.activeDevice?.id === d.id, pick: () => void transferTo(d.id) })),
  ]

  return {
    ...st,
    speakers,
    isLocal: isLocal(),
    playList,
    playContext,
    togglePlay,
    next,
    previous,
    seek,
    setVolume,
    toggleShuffle,
    cycleRepeat,
    transferTo,
    dismissNeedDevice,
    refreshDevices,
    livePosition,
    say,
  }
}

export type Player = ReturnType<typeof usePlayer>
