import fs from 'node:fs'
import zlib from 'node:zlib'

const MAX_RAW_ENTRIES = 32
const MAX_PARSED_ENTRIES = 32

/** @type {Map<string, { mtimeMs: number, size: number, raw: string }>} */
const rawCache = new Map()
/** @type {Map<string, { mtimeMs: number, size: number, parsed: any }>} */
const parsedCache = new Map()

let cacheStats = { rawHits: 0, rawMisses: 0, parsedHits: 0, parsedMisses: 0 }

function setLru(map, key, value, max) {
  if (map.has(key)) map.delete(key)
  map.set(key, value)
  while (map.size > max) {
    const oldest = map.keys().next().value
    if (oldest === undefined) break
    map.delete(oldest)
  }
}

export function statTranscriptKey(transcriptPath) {
  if (!transcriptPath || transcriptPath.startsWith('opencode-sqlite://')) return null
  try {
    const st = fs.statSync(transcriptPath)
    if (!st.isFile()) return null
    return { mtimeMs: st.mtimeMs, size: st.size }
  } catch {
    return null
  }
}

export function readTranscriptRawCached(transcriptPath) {
  const stamp = statTranscriptKey(transcriptPath)
  if (!stamp) return null
  const hit = rawCache.get(transcriptPath)
  if (hit && hit.mtimeMs === stamp.mtimeMs && hit.size === stamp.size) {
    cacheStats.rawHits += 1
    setLru(rawCache, transcriptPath, hit, MAX_RAW_ENTRIES)
    return hit.raw
  }
  cacheStats.rawMisses += 1
  try {
    let raw = null
    if (/\.(zst|zstd)$/i.test(transcriptPath)) {
      if (typeof zlib.zstdDecompressSync !== 'function') return null
      raw = zlib.zstdDecompressSync(fs.readFileSync(transcriptPath)).toString('utf8')
    } else {
      raw = fs.readFileSync(transcriptPath, 'utf8')
    }
    if (raw != null) {
      setLru(rawCache, transcriptPath, { mtimeMs: stamp.mtimeMs, size: stamp.size, raw }, MAX_RAW_ENTRIES)
    }
    return raw
  } catch {
    return null
  }
}

export function getCachedTranscriptTurns(transcriptPath) {
  const stamp = statTranscriptKey(transcriptPath)
  if (!stamp) return { hit: false, stamp: null, value: null }
  const entry = parsedCache.get(transcriptPath)
  if (entry && entry.mtimeMs === stamp.mtimeMs && entry.size === stamp.size) {
    cacheStats.parsedHits += 1
    setLru(parsedCache, transcriptPath, entry, MAX_PARSED_ENTRIES)
    return { hit: true, stamp, value: entry.parsed }
  }
  cacheStats.parsedMisses += 1
  return { hit: false, stamp, value: null }
}

export function setCachedTranscriptTurns(transcriptPath, stamp, parsed) {
  if (!transcriptPath || !stamp) return
  setLru(parsedCache, transcriptPath, { mtimeMs: stamp.mtimeMs, size: stamp.size, parsed }, MAX_PARSED_ENTRIES)
}

export function getTranscriptCacheStats() {
  return { ...cacheStats, rawSize: rawCache.size, parsedSize: parsedCache.size }
}

export function clearTranscriptParseCache() {
  rawCache.clear()
  parsedCache.clear()
  cacheStats = { rawHits: 0, rawMisses: 0, parsedHits: 0, parsedMisses: 0 }
}
