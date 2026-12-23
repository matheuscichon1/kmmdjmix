import type { DragEvent } from 'react'

const TRACKS = 'application/x-kmmdjmix-tracks'

export function dragTracks(event: DragEvent, ids: string[]) {
  event.dataTransfer.setData(TRACKS, JSON.stringify(ids))
  event.dataTransfer.effectAllowed = 'copyMove'
}
/** The names of what is dragged can be seen on the way, but not what it holds. */
export const hasTracks = (event: DragEvent) => event.dataTransfer.types.includes(TRACKS)
export const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files')
/** Empty when something else was dropped. */
export function droppedTracks(event: DragEvent): string[] {
  const data = event.dataTransfer.getData(TRACKS)
  return data ? JSON.parse(data) : []
}
