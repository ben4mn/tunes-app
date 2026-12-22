// Spotify Authorization Code + PKCE. No client secret: everything runs in the browser.
const SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-library-read',
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'user-read-recently-played',
].join(' ')

const K = {
  clientId: 'tunes.clientId',
  verifier: 'tunes.pkceVerifier',
  tokens: 'tunes.tokens',
}

interface Tokens {
  access: string
  refresh: string
  expiresAt: number
}

/** The client ID this copy was built with, if any. */
export const builtInClientId = import.meta.env.VITE_SPOTIFY_CLIENT_ID as string | undefined

export function getClientId(): string | null {
  return builtInClientId || localStorage.getItem(K.clientId)
}

export function setClientId(id: string) {
  localStorage.setItem(K.clientId, id.trim())
}

/** Where Spotify sends you back: this page, wherever it's hosted. */
export const redirectUri = () => location.origin + import.meta.env.BASE_URL

function randomString(len: number) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~'
  const bytes = crypto.getRandomValues(new Uint8Array(len))
  return Array.from(bytes, (b) => chars[b % chars.length]).join('')
}

async function challenge(verifier: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

export async function login() {
  const clientId = getClientId()
  if (!clientId) throw new Error('No Spotify client ID set')
  const verifier = randomString(64)
  localStorage.setItem(K.verifier, verifier)
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri(),
    code_challenge_method: 'S256',
    code_challenge: await challenge(verifier),
    scope: SCOPES,
  })
  location.href = 'https://accounts.spotify.com/authorize?' + params
}

function saveTokens(json: { access_token: string; refresh_token?: string; expires_in: number }, prevRefresh?: string) {
  const t: Tokens = {
    access: json.access_token,
    refresh: json.refresh_token ?? prevRefresh ?? '',
    expiresAt: Date.now() + json.expires_in * 1000,
  }
  localStorage.setItem(K.tokens, JSON.stringify(t))
  return t
}

function loadTokens(): Tokens | null {
  try {
    return JSON.parse(localStorage.getItem(K.tokens) || 'null')
  } catch {
    return null
  }
}

async function tokenRequest(body: Record<string, string>) {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body),
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error_description || json.error || 'Token request failed')
  return json
}

/** Finishes the login redirect if the URL carries ?code=. Returns an error message, if any. */
export async function handleRedirect(): Promise<string | null> {
  const url = new URL(location.href)
  const code = url.searchParams.get('code')
  const error = url.searchParams.get('error')
  if (!code && !error) return null
  // The iPhone app (ios/) signs in through this page too; it holds the PKCE verifier, so only it can use the code.
  if (url.searchParams.get('state') === 'ios-app') {
    location.replace(`tunes-player://auth?${code ? 'code=' + encodeURIComponent(code) : 'error=' + encodeURIComponent(error!)}`)
    return 'Going back to the Tunes app…'
  }
  history.replaceState(null, '', url.pathname)
  if (error) return `Spotify sign-in failed: ${error}`
  const verifier = localStorage.getItem(K.verifier)
  const clientId = getClientId()
  if (!verifier || !clientId) return 'Sign-in expired. Try again.'
  try {
    const json = await tokenRequest({
      grant_type: 'authorization_code',
      code: code!,
      redirect_uri: redirectUri(),
      client_id: clientId,
      code_verifier: verifier,
    })
    saveTokens(json)
    localStorage.removeItem(K.verifier)
    return null
  } catch (e) {
    return (e as Error).message
  }
}

let refreshing: Promise<Tokens | null> | null = null

async function refresh(t: Tokens): Promise<Tokens | null> {
  refreshing ??= (async () => {
    try {
      const json = await tokenRequest({
        grant_type: 'refresh_token',
        refresh_token: t.refresh,
        client_id: getClientId() ?? '',
      })
      return saveTokens(json, t.refresh)
    } catch {
      // Refresh token revoked or expired: sign in again.
      localStorage.removeItem(K.tokens)
      return null
    } finally {
      refreshing = null
    }
  })()
  return refreshing
}

export function isLoggedIn() {
  return !!loadTokens()
}

export async function getToken(force = false): Promise<string | null> {
  const t = loadTokens()
  if (!t) return null
  if (!force && t.expiresAt - 60_000 > Date.now()) return t.access
  return (await refresh(t))?.access ?? null
}

export function logout() {
  localStorage.removeItem(K.tokens)
  location.reload()
}
