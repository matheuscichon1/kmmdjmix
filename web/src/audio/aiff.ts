export type Sound = { sampleRate: number; channels: Float32Array<ArrayBuffer>[] }

/** Reads uncompressed AIFF and AIFC, which Chrome does not. Null if it is not one. */
export function readAiff(file: ArrayBuffer): Sound | null {
  try {
    return read(new DataView(file))
  } catch (error) {
    if (error instanceof RangeError) return null // cut short
    throw error
  }
}

function read(view: DataView): Sound | null {
  const text = (at: number) =>
    String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(at + i)))
  if (text(0) !== 'FORM' || !['AIFF', 'AIFC'].includes(text(8))) return null

  let format: { count: number; frames: number; bits: number; sampleRate: number; codec: string } | undefined
  let soundAt = 0
  for (let at = 12; at + 8 <= view.byteLength; ) {
    const size = view.getUint32(at + 4)
    if (text(at) === 'COMM')
      format = {
        count: view.getUint16(at + 8),
        frames: view.getUint32(at + 10),
        bits: view.getUint16(at + 14),
        sampleRate: extended(view, at + 16),
        codec: size > 18 ? text(at + 26) : 'NONE',
      }
    if (text(at) === 'SSND') soundAt = at + 16 + view.getUint32(at + 8)
    at += 8 + size + (size % 2)
  }
  if (!format || !soundAt || format.count === 0) return null

  const { count, frames, bits, codec, sampleRate } = format
  const width = Math.ceil(bits / 8)
  const sample = reader(view, bits, codec)
  if (!sample) return null
  const channels = Array.from({ length: count }, () => new Float32Array(frames))
  for (let frame = 0, at = soundAt; frame < frames; frame++)
    for (let channel = 0; channel < count; channel++, at += width)
      channels[channel][frame] = sample(at)
  return { sampleRate, channels }
}

function reader(view: DataView, bits: number, codec: string) {
  if (codec.toLowerCase() === 'fl32') return (at: number) => view.getFloat32(at)
  const little = codec === 'sowt'
  if (!little && codec !== 'NONE' && codec !== 'twos') return null
  switch (Math.ceil(bits / 8)) {
    case 1:
      return (at: number) => view.getInt8(at) / 2 ** 7
    case 2:
      return (at: number) => view.getInt16(at, little) / 2 ** 15
    case 3:
      return little
        ? (at: number) => (view.getInt8(at + 2) * 65536 + view.getUint16(at, true)) / 2 ** 23
        : (at: number) => (view.getInt16(at) * 256 + view.getUint8(at + 2)) / 2 ** 23
    case 4:
      return (at: number) => view.getInt32(at, little) / 2 ** 31
  }
  return null
}

/** An 80-bit float, as AIFF stores the sample rate. */
function extended(view: DataView, at: number) {
  const exponent = (view.getUint16(at) & 0x7fff) - 16383
  return view.getUint32(at + 2) * 2 ** (exponent - 31)
}
