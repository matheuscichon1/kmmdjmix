export function clock(seconds: number) {
  const tenths = Math.floor(seconds * 10)
  const minutes = Math.floor(tenths / 600)
  const rest = String(Math.floor(tenths / 10) % 60).padStart(2, '0')
  return `${minutes}:${rest},${tenths % 10}`
}
