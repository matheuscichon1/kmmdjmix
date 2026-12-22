import { useSyncExternalStore } from 'react'
import type { Library } from './library/library'

export const useLibrary = (library: Library) =>
  useSyncExternalStore(library.subscribe, library.current)
