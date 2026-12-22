/** Explorer copies paths with quotes around them. */
const tidy = (text: string) => text.trim().replace(/^["']+|["']+$/g, '').trim()

/** A folder's address as rekordbox writes it, or null if the path is not a full one. */
function rootOf(typed: string) {
  const path = tidy(typed)
  if (/^[a-z]:([\\/]|$)/i.test(path)) return path.replace(/\\/g, '/').replace(/\/+$/, '')
  // A path that starts with two bars is on the network.
  if (/^\/(?!\/)/.test(path)) return path.replace(/\/+$/, '').slice(1)
  return null
}

export const isFullPath = (typed: string) => rootOf(typed) !== null

/** Where a file is. `file` is its path inside the folder. */
export function locationOf(folder: string, file: string) {
  const root = rootOf(folder)
  if (root === null) throw new Error('Not a full path')
  const parts = [...root.split('/').filter(Boolean), ...file.split('/')]
  // The colon after a drive letter stays as it is.
  return `file://localhost/${parts.map((part, i) => (i === 0 && /^[a-z]:$/i.test(part) ? part : encodeURIComponent(part))).join('/')}`
}

/** File names for the versions. Always the same for the same list. */
export function versionNames(versions: { id: string; title: string }[]) {
  const used = new Set<string>()
  return new Map(
    versions.map(({ id, title }) => {
      const base = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/[. ]+$/, '') || 'versão'
      let name = base
      // Windows and macOS see no difference between upper and lower case.
      for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} ${n}`
      used.add(name.toLowerCase())
      return [id, `${name}.wav`]
    }),
  )
}
