const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let bit = 0; bit < 8; bit++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})

async function checksum(content: Blob) {
  let crc = 0xffffffff
  const reader = content.stream().getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return (crc ^ 0xffffffff) >>> 0
    for (const byte of value) crc = TABLE[(crc ^ byte) & 255] ^ (crc >>> 8)
  }
}

const UTF8_NAME = 0x800
/** 1 January 1980, the earliest the format knows. */
const NO_DATE = 0x21

/** One file in a ZIP, not compressed. Up to 4 GB. */
export async function zip(content: Blob, name: string) {
  const title = new TextEncoder().encode(name)
  const crc = await checksum(content)
  // The same facts come before the file and in the list at the end.
  const facts = (at: DataView, offset: number) => {
    at.setUint16(offset, 20, true)
    at.setUint16(offset + 2, UTF8_NAME, true)
    at.setUint16(offset + 8, NO_DATE, true)
    at.setUint32(offset + 10, crc, true)
    at.setUint32(offset + 14, content.size, true)
    at.setUint32(offset + 18, content.size, true)
    at.setUint16(offset + 22, title.length, true)
  }
  const local = new DataView(new ArrayBuffer(30))
  local.setUint32(0, 0x04034b50, true)
  facts(local, 4)
  const entry = new DataView(new ArrayBuffer(46))
  entry.setUint32(0, 0x02014b50, true)
  entry.setUint16(4, 20, true)
  facts(entry, 6)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, 1, true)
  end.setUint16(10, 1, true)
  end.setUint32(12, 46 + title.length, true)
  end.setUint32(16, 30 + title.length + content.size, true)
  return new Blob([local, title, content, entry, title, end], { type: 'application/zip' })
}
