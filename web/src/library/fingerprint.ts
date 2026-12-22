/** Read from these places in the sound. */
const STARTS = [0, 1_000_000, 3_000_000, 6_000_000, 10_000_000]
const LENGTH = 65_536

/** Identifies a file by its sound, so new tags, names and folders do not matter. */
export async function fingerprint(file: Blob): Promise<string> {
  const [start, end] = await soundRange(file)
  const parts: BlobPart[] = STARTS.map((at) =>
    file.slice(Math.min(start + at, end), Math.min(start + at + LENGTH, end)),
  )
  // Versions of a track may share a start and differ only later.
  parts.push(file.slice(Math.max(start, end - LENGTH), end), String(end - start))
  const digest = await crypto.subtle.digest('SHA-256', await new Blob(parts).arrayBuffer())
  return [...new Uint8Array(digest, 0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Where the sound is, without the tags. The whole file when the format is not known. */
async function soundRange(file: Blob): Promise<[start: number, end: number]> {
  const read = async (at: number, length: number) =>
    new DataView(await file.slice(at, at + length).arrayBuffer())
  const text = (view: DataView, at: number) =>
    at + 4 <= view.byteLength
      ? String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(at + i)))
      : ''
  /** An MP3 can carry APE and ID3v1 tags at the end. */
  async function endBeforeTags() {
    let end = file.size
    if (end >= 128 && text(await read(end - 128, 4), 0).startsWith('TAG')) end -= 128
    if (end < 32) return end
    const footer = await read(end - 32, 32)
    if (text(footer, 0) + text(footer, 4) !== 'APETAGEX') return end
    const header = footer.getUint32(20, true) >>> 31 ? 32 : 0
    return Math.max(0, end - footer.getUint32(12, true) - header)
  }

  const whole: [number, number] = [0, file.size]
  let at = 0
  const head = await read(0, 12)
  const kind = text(head, 0)

  if (kind.startsWith('ID3') && head.byteLength >= 10) {
    // Seven bits per byte.
    const size = [6, 7, 8, 9].reduce((sum, i) => sum * 128 + (head.getUint8(i) & 127), 0)
    at = 10 + size
    // The rest of the tag space may be padding of any length.
    const after = await read(at, LENGTH)
    let padding = 0
    while (padding < after.byteLength && after.getUint8(padding) === 0) padding++
    return [at + padding, await endBeforeTags()]
  }
  if (kind === 'fLaC') {
    for (at = 4; ; ) {
      const block = await read(at, 4)
      if (block.byteLength < 4) return whole
      const header = block.getUint32(0)
      at += 4 + (header & 0xffffff)
      if (header >>> 31) return [at, file.size]
    }
  }
  if (kind === 'RIFF' || kind === 'FORM') {
    const little = kind === 'RIFF'
    for (at = 12; ; ) {
      const chunk = await read(at, 8)
      if (chunk.byteLength < 8) return whole
      const size = chunk.getUint32(4, little)
      // Some recorders leave a size that goes beyond the file.
      if (['data', 'SSND'].includes(text(chunk, 0)))
        return [at + 8, Math.min(at + 8 + size, file.size)]
      at += 8 + size + (size % 2)
    }
  }
  if (text(head, 4) === 'ftyp') {
    for (at = 0; ; ) {
      const box = await read(at, 16)
      if (box.byteLength < 16) return whole
      const size = box.getUint32(0) === 1 ? Number(box.getBigUint64(8)) : box.getUint32(0)
      const isSound = text(box, 4) === 'mdat'
      if (isSound && size === 0) return [at + 8, file.size]
      if (size < 8) return whole
      if (isSound) return [at + 8, Math.min(at + size, file.size)]
      at += size
    }
  }
  return [0, await endBeforeTags()]
}
