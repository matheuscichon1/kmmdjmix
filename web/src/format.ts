export function clock(seconds: number) {
  const tenths = Math.floor(seconds * 10)
  const minutes = Math.floor(tenths / 600)
  const rest = String(Math.floor(tenths / 10) % 60).padStart(2, '0')
  return `${minutes}:${rest},${tenths % 10}`
}

/** Minutes and seconds. */
export const length = (seconds: number) => clock(seconds).slice(0, -2)

const bpmFormat = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: false,
})
export const formatBpm = (bpm: number) => bpmFormat.format(bpm)

/** Accepts both 124,5 and 124.5. Returns undefined for anything else. */
export function parseBpm(text: string) {
  const bpm = Number(text.trim().replace(',', '.'))
  return bpm >= 20 && bpm <= 400 ? bpm : undefined
}

export function saveFile(content: Blob, name: string) {
  const url = URL.createObjectURL(content)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
