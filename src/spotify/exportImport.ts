// Spotify "Account data" export -> liked songs. Accepts YourLibrary.json or the export .zip
// (my_spotify_data.zip, with "Spotify Account Data/YourLibrary.json" inside).
// The export has no artwork, durations or added dates. Mirrors server/library.mjs.
import type { Track } from './api'

interface ExportRow {
  artist?: string
  album?: string
  track?: string
  uri?: string
}

export function tracksFromExport(json: unknown): Track[] {
  const rows = (json as { tracks?: ExportRow[] })?.tracks
  if (!Array.isArray(rows)) throw new Error('That file has no "tracks" list. Pick YourLibrary.json from your Spotify data export.')
  const out: Track[] = []
  const seen = new Set<string>()
  for (const r of rows) {
    const m = /^spotify:track:([A-Za-z0-9]+)$/.exec(r?.uri ?? '')
    if (!m || seen.has(m[1])) continue
    seen.add(m[1])
    const artist = String(r.artist ?? '')
    const album = String(r.album ?? '')
    out.push({
      id: m[1],
      uri: r.uri!,
      name: String(r.track ?? ''),
      artist,
      album: { id: `export:${artist}|${album}`, uri: '', name: album, artist },
      duration: 0,
    })
  }
  return out
}

export const isExportAlbum = (id: string) => id.startsWith('export:')

/** Reads a dropped/picked file: .json directly, .zip via its central directory. */
export async function readExportFile(file: File): Promise<Track[]> {
  const buf = new Uint8Array(await file.arrayBuffer())
  const isZip = buf[0] === 0x50 && buf[1] === 0x4b
  const text = isZip ? await unzipEntry(buf, (name) => /(^|\/)YourLibrary\.json$/i.test(name)) : new TextDecoder().decode(buf)
  if (text == null) throw new Error('No YourLibrary.json in that zip.')
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    throw new Error("That file isn't valid JSON.")
  }
  return tracksFromExport(json)
}

/** Minimal zip reader: finds one entry by name; stored or deflated; no zip64. */
async function unzipEntry(z: Uint8Array<ArrayBuffer>, match: (name: string) => boolean): Promise<string | null> {
  const dv = new DataView(z.buffer, z.byteOffset, z.byteLength)
  let eocd = -1
  for (let i = z.length - 22; i >= Math.max(0, z.length - 65_557); i--)
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i
      break
    }
  if (eocd < 0) throw new Error("That zip couldn't be read.")
  const count = dv.getUint16(eocd + 10, true)
  let p = dv.getUint32(eocd + 16, true)
  const dec = new TextDecoder()
  for (let n = 0; n < count && dv.getUint32(p, true) === 0x02014b50; n++) {
    const method = dv.getUint16(p + 10, true)
    const csize = dv.getUint32(p + 20, true)
    const nameLen = dv.getUint16(p + 28, true)
    const extraLen = dv.getUint16(p + 30, true)
    const commentLen = dv.getUint16(p + 32, true)
    const local = dv.getUint32(p + 42, true)
    const name = dec.decode(z.subarray(p + 46, p + 46 + nameLen))
    p += 46 + nameLen + extraLen + commentLen
    if (!match(name)) continue
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true)
    const data = z.subarray(start, start + csize)
    if (method === 0) return dec.decode(data)
    if (method !== 8) throw new Error('Unsupported zip compression.')
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
    return new Response(stream).text()
  }
  return null
}
