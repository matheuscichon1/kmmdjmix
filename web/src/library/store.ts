import { DEFAULT_SETTINGS } from './types'
import type { DjSet } from '../set/types'
import type { Playlist } from './playlists'
import type { Folder, Settings, Show, Track, VersionFile } from './types'

const VERSION = 4
export type Stores = {
  tracks: Track
  folders: Folder
  shows: Show
  sets: DjSet
  versions: VersionFile
  playlists: Playlist
}

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

/** Where the library keeps what it knows. */
export type Store = {
  /** Nothing outlives the page. */
  readonly isTemporary: boolean
  all<K extends keyof Stores>(store: K): Promise<Stores[K][]>
  /** Saves all of them or none. */
  put<K extends keyof Stores>(store: K, items: Stores[K][]): Promise<void>
  remove(store: keyof Stores, ids: string[]): Promise<void>
  settings(): Promise<Settings>
  saveSettings(settings: Settings): Promise<void>
}

/** For pages where the browser forbids saving. The library already keeps everything in memory. */
export const temporaryStore: Store = {
  isTemporary: true,
  all: async () => [],
  put: async () => {},
  remove: async () => {},
  settings: async () => DEFAULT_SETTINGS,
  saveSettings: async () => {},
}

export class BrowserStore implements Store {
  readonly isTemporary = false

  static async open(name = 'kmmdjmix') {
    const request = indexedDB.open(name, VERSION)
    request.onupgradeneeded = ({ oldVersion }) => {
      const db = request.result
      if (oldVersion < 1) {
        for (const store of ['tracks', 'folders', 'shows']) db.createObjectStore(store, { keyPath: 'id' })
        db.createObjectStore('settings')
      }
      if (oldVersion < 2) db.createObjectStore('sets', { keyPath: 'id' })
      if (oldVersion < 3) db.createObjectStore('versions', { keyPath: 'id' })
      if (oldVersion < 4) db.createObjectStore('playlists', { keyPath: 'id' })
    }
    return new BrowserStore(await done(request))
  }

  private constructor(private readonly db: IDBDatabase) {}

  all<K extends keyof Stores>(store: K): Promise<Stores[K][]> {
    return done(this.db.transaction(store).objectStore(store).getAll())
  }

  put<K extends keyof Stores>(store: K, items: Stores[K][]): Promise<void> {
    return this.change(store, (target) => items.forEach((item) => target.put(item)))
  }

  remove(store: keyof Stores, ids: string[]): Promise<void> {
    return this.change(store, (target) => ids.forEach((id) => target.delete(id)))
  }

  async settings(): Promise<Settings> {
    const saved = await done(this.db.transaction('settings').objectStore('settings').get('settings'))
    return { ...DEFAULT_SETTINGS, ...saved }
  }

  saveSettings(settings: Settings): Promise<void> {
    return this.change('settings', (target) => target.put(settings, 'settings'))
  }

  private change(store: string, work: (target: IDBObjectStore) => void): Promise<void> {
    const transaction = this.db.transaction(store, 'readwrite')
    work(transaction.objectStore(store))
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve()
      transaction.onabort = transaction.onerror = () => reject(transaction.error)
    })
  }
}
