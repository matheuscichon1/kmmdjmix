import type { Listed } from './recording'

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

type About = { name: string; tracks: Listed[] }
export type Rescued = About & { pieces: Blob[] }

/** Keeps the current recording on the disk, for when the app stops without warning. */
export class Rescue {
  private db: Promise<IDBDatabase> | undefined
  constructor(private readonly name = 'kmmdjmix-recording') {}

  private open() {
    return (this.db ??= (() => {
      const request = indexedDB.open(this.name, 1)
      request.onupgradeneeded = () => {
        request.result.createObjectStore('pieces', { autoIncrement: true })
        request.result.createObjectStore('about')
      }
      return done(request)
    })())
  }

  private async change(work: (pieces: IDBObjectStore, about: IDBObjectStore) => void) {
    const db = await this.open()
    const all = db.transaction(['pieces', 'about'], 'readwrite')
    work(all.objectStore('pieces'), all.objectStore('about'))
    await new Promise<void>((resolve, reject) => {
      all.oncomplete = () => resolve()
      all.onabort = () => reject(all.error)
    })
  }

  start = (name: string) =>
    this.change((pieces, about) => {
      pieces.clear()
      about.put({ name, tracks: [] } satisfies About, 0)
    })
  add = (piece: Blob) => this.change((pieces) => void pieces.add(piece))
  describe = (about: About) => this.change((_, store) => void store.put(about, 0))
  clear = () =>
    this.change((pieces, about) => {
      pieces.clear()
      about.clear()
    })

  async load(): Promise<Rescued | null> {
    const db = await this.open()
    const all = db.transaction(['pieces', 'about'])
    const [pieces, about] = await Promise.all([
      done<Blob[]>(all.objectStore('pieces').getAll()),
      done<About | undefined>(all.objectStore('about').get(0)),
    ])
    return about && pieces.length > 0 ? { ...about, pieces } : null
  }
}
