import type { Track } from './types'

export type Branch = {
  /** From the folder the person opened, ending in a slash. Empty for that folder itself. */
  path: string
  name: string
  /** How many tracks are here or further inside. */
  count: number
  inside: Branch[]
}

const names = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' })

/** The folders with music inside one the person opened. */
export function branches(folder: string, tracks: Track[]): Branch {
  const root: Branch = { path: '', name: '', count: 0, inside: [] }
  const all = new Map([['', root]])
  function branch(path: string): Branch {
    const known = all.get(path)
    if (known) return known
    const parts = path.split('/').slice(0, -1)
    const made = { path, name: parts.at(-1)!, count: 0, inside: [] }
    all.set(path, made)
    branch(parts.slice(0, -1).map((part) => `${part}/`).join('')).inside.push(made)
    return made
  }
  for (const { places } of tracks) {
    // A track with copies counts once in each folder.
    const seen = new Set<string>()
    for (const { folder: at, path } of places) {
      if (at !== folder) continue
      for (let end = path.length; end >= 0; ) {
        end = path.lastIndexOf('/', end - 1)
        seen.add(path.slice(0, end + 1))
        if (end <= 0) break
      }
    }
    for (const path of seen) branch(path).count++
  }
  for (const { inside } of all.values()) inside.sort((a, b) => names.compare(a.name, b.name))
  return root
}

/** The tracks in a folder and further inside, by file name. */
export function tracksIn(tracks: Track[], folder: string, path: string): Track[] {
  if (path !== '' && !path.endsWith('/')) return []
  return tracks
    .flatMap((track) => {
      const place = track.places.find((place) => place.folder === folder && place.path.startsWith(path))
      return place ? [{ track, at: place.path }] : []
    })
    .sort((a, b) => names.compare(a.at, b.at))
    .map(({ track }) => track)
}
