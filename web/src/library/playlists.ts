/** Tracks chosen by hand, in the person's order. */
export type Playlist = {
  id: string
  name: string
  createdAt: number
  /** Each one is here only once. */
  tracks: string[]
}

export function newPlaylist(others: Playlist[], tracks: string[] = [], wanted?: string): Playlist {
  const used = new Set(others.map(({ name }) => name))
  let n = 1
  let name = wanted ?? 'Playlist 1'
  while (used.has(name)) name = `${wanted ?? 'Playlist'} ${++n}`
  return { id: crypto.randomUUID(), name, createdAt: Date.now(), tracks: add([], tracks) }
}

export const add = (tracks: string[], ids: string[]) => [...new Set([...tracks, ...ids])]
export const remove = (tracks: string[], ids: string[]) => tracks.filter((id) => !ids.includes(id))

/** Moves tracks, in the order they already have, to just before another one, or to the end. */
export function moveBefore(tracks: string[], ids: string[], before: string | null) {
  const moving = tracks.filter((id) => ids.includes(id))
  const at = before === null ? tracks.length : tracks.indexOf(before)
  const isStaying = (id: string) => !ids.includes(id)
  return [...tracks.slice(0, at).filter(isStaying), ...moving, ...tracks.slice(at).filter(isStaying)]
}

/** Moves each track one place up (-1) or down (1). */
export function step(tracks: string[], ids: string[], way: -1 | 1) {
  const result = way < 0 ? [...tracks] : tracks.toReversed()
  for (let i = 1; i < result.length; i++)
    if (ids.includes(result[i]) && !ids.includes(result[i - 1]))
      [result[i - 1], result[i]] = [result[i], result[i - 1]]
  return way < 0 ? result : result.reverse()
}
