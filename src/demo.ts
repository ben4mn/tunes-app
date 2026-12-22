// ?demo: a made-up library so the layout can be tried without signing in.
import type { Album, Playlist, Track } from './spotify/api'

export const isDemo = new URLSearchParams(location.search).has('demo')

const WORDS = ['Neon', 'Velvet', 'Paper', 'Static', 'Golden', 'Midnight', 'Glass', 'Electric', 'Quiet', 'Wild', 'Silver', 'Northern', 'Lucky', 'Hollow', 'Bright', 'Satellite']
const NOUNS = ['Harbor', 'Rooms', 'Summer', 'Machines', 'Rivers', 'Hearts', 'Lights', 'Garden', 'Signals', 'Motel', 'Coast', 'Parade', 'Echoes', 'Highway', 'Weather', 'Tapes']
const ARTISTS = ['The Lanterns', 'Mira Vale', 'Coastline', 'Static Bloom', 'June Atlas', 'Paper Kites Club', 'Northbound', 'Lola Ray', 'The Weekday Saints', 'Orchard', 'Kid Meridian', 'Analog Hearts']

function cover(i: number, title: string) {
  const h1 = (i * 47) % 360
  const h2 = (h1 + 40 + ((i * 13) % 80)) % 360
  const shape =
    i % 3 === 0
      ? `<circle cx="150" cy="150" r="${60 + (i % 5) * 12}" fill="hsla(${(h1 + 180) % 360},80%,70%,.55)"/>`
      : i % 3 === 1
        ? `<path d="M0 ${200 - (i % 4) * 20} L300 ${120 + (i % 3) * 30} L300 300 L0 300Z" fill="hsla(${(h2 + 150) % 360},70%,25%,.5)"/>`
        : `<rect x="40" y="40" width="220" height="220" fill="none" stroke="hsla(0,0%,100%,.6)" stroke-width="10"/>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${h1},65%,55%)"/><stop offset="1" stop-color="hsl(${h2},70%,30%)"/></linearGradient></defs><rect width="300" height="300" fill="url(#g)"/>${shape}<text x="20" y="275" font-family="Helvetica" font-weight="bold" font-size="24" fill="white">${title}</text></svg>`
  return 'data:image/svg+xml,' + encodeURIComponent(svg)
}

export function demoLibrary() {
  const albums: (Album & { addedAt: string })[] = []
  const tracks: Track[] = []
  for (let i = 0; i < 36; i++) {
    const name = `${WORDS[i % WORDS.length]} ${NOUNS[(i * 7) % NOUNS.length]}`
    const artist = ARTISTS[i % ARTISTS.length]
    const img = cover(i, name)
    const album: Album = { id: `demo-album-${i}`, uri: `spotify:album:demo${i}`, name, artist, image: img, imageLarge: img, year: String(1998 + (i % 14)) }
    const addedAt = new Date(Date.now() - i * 86_400_000 * 9).toISOString()
    albums.push({ ...album, addedAt })
    const n = 6 + (i % 6)
    for (let t = 0; t < n; t++) {
      tracks.push({
        id: `demo-${i}-${t}`,
        uri: `spotify:track:demo${i}x${t}`,
        name: `${NOUNS[(i + t * 3) % NOUNS.length]} ${['Song', 'Dance', 'Again', 'Tonight', 'Forever', 'Interlude'][t % 6]}`,
        artist,
        album,
        duration: 150_000 + ((i * 31 + t * 17) % 140) * 1000,
        addedAt,
        trackNumber: t + 1,
        discNumber: 1,
      })
    }
  }
  const playlists: Playlist[] = ['Road Trip', 'Sunday Morning', 'Gym', 'Throwbacks', 'Rainy Day'].map((name, i) => ({
    id: `demo-pl-${i}`,
    uri: `spotify:playlist:demo${i}`,
    name,
    owner: 'Demo',
    snapshot: '1',
    total: 20,
  }))
  const playlistTracks = Object.fromEntries(playlists.map((p, i) => [p.id, tracks.filter((_, k) => (k + i) % 5 === 0)]))
  return { albums, tracks, playlists, playlistTracks }
}
