import { DEFAULT_SETTINGS } from './types'
import type { Folder, Settings, Show, Track } from './types'

const VERSION = 1
type Stores = { tracks: Track; folders: Folder; shows: Show }

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

/** What stays in the browser between visits. */
export class Store {
  static async open(name = 'kmmdjmix') {
    const request = indexedDB.open(name, VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      for (const store of ['tracks', 'folders', 'shows']) db.createObjectStore(store, { keyPath: 'id' })
      db.createObjectStore('settings')
    }
    return new Store(await done(request))
  }

  private constructor(private readonly db: IDBDatabase) {}

  all<K extends keyof Stores>(store: K): Promise<Stores[K][]> {
    return done(this.db.transaction(store).objectStore(store).getAll())
  }

  /** Saves all of them or none. */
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
