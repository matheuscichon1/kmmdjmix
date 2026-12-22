import type { Cue } from '../library/cues'
import type { Track } from '../library/types'
import type { Plan } from '../set/plan'
import { isFullPath, locationOf, versionNames } from './paths'

/** Files opened on their own, and versions made here, stand beside the folders. */
export const LOOSE = 'loose'
export const VERSIONS = 'versions'
/** Versions get a folder of their own, so they never replace the person's files. */
export const VERSIONS_FOLDER = 'kmmdjmix'

export type Where = { group: string; path: string; size: number }

/** Finds where each track's file is, by track. Tracks that are nowhere are missing. */
export function findFiles(tracks: Track[], folders: { id: string }[]) {
  const open = new Set(folders.map(({ id }) => id))
  const made = tracks.filter(({ version }) => version).sort((a, b) => a.addedAt - b.addedAt)
  const names = versionNames(made)
  const files = new Map<string, Where>()
  for (const { id, places } of tracks) {
    const name = names.get(id)
    const place =
      places.find(({ folder }) => folder !== null && open.has(folder)) ??
      places.findLast(({ folder }) => folder === null)
    if (name) files.set(id, { group: VERSIONS, path: `${VERSIONS_FOLDER}/${name}`, size: 0 })
    else if (place) files.set(id, { group: place.folder ?? LOOSE, path: place.path, size: place.size })
  }
  return files
}

export const locate = ({ group, path }: Where, paths: Record<string, string>) =>
  isFullPath(paths[group] ?? '') ? locationOf(paths[group], path) : null

/** Where the plan enters and leaves each track, by track. */
export function pointsOf(plans: { name: string; plan: Plan }[]) {
  const points = new Map<string, Cue[]>()
  for (const { name, plan } of plans) {
    const label = plans.length > 1 ? ` (${name})` : ''
    for (const { track, part } of plan.slots) {
      const list = points.get(track.id) ?? []
      list.push({ name: `Entra${label}`, position: part.entry })
      if (part.mix !== 'end') list.push({ name: `Sai${label}`, position: part.exit })
      points.set(track.id, list)
    }
  }
  return points
}

/** Whether the path ends in the folder's own name, as far as can be told. */
export function endsIn(typed: string, name: string) {
  if (!/^[^\\/:]+$/.test(name)) return true // the root of a drive
  const last = typed.replace(/["'\s\\/]+$/, '').split(/[\\/]/).at(-1)!
  return last.normalize().toLowerCase() === name.normalize().toLowerCase()
}
