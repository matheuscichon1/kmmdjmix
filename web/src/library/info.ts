import type { Track } from './types'

type Info = Pick<Track, 'title' | 'artist' | 'seconds' | 'format' | 'kbps' | 'lossless'>

/** What the file says about itself. Falls back to its name. */
export async function readInfo(file: File): Promise<Info> {
  const name = file.name.replace(/\.[^.]+$/, '')
  const dash = name.indexOf(' - ')
  const info: Info = {
    title: dash > 0 ? name.slice(dash + 3).trim() : name,
    artist: dash > 0 ? name.slice(0, dash).trim() : '',
    seconds: 0,
    format: (file.name.split('.').pop() ?? '').toUpperCase(),
    kbps: 0,
    lossless: false,
  }
  try {
    const { parseBlob } = await import('music-metadata')
    const { common, format } = await parseBlob(file, { skipCovers: true })
    return {
      ...info,
      title: common.title?.trim() || info.title,
      artist: common.artist?.trim() || (common.title ? '' : info.artist),
      seconds: format.duration ?? 0,
      kbps: Math.round((format.bitrate ?? 0) / 1000),
      lossless: format.lossless ?? false,
    }
  } catch {
    return info
  }
}
