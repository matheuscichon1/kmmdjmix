import { Analyser } from '../analysis/analyser'
import type { Reading } from '../analysis/analyser'
import { remove } from './playlists'
import type { Playlist } from './playlists'
import { DecodeError } from '../audio/decode'
import { readBackup, writeBackup } from './backup'
import { foldBpm } from './camelot'
import { fingerprint } from './fingerprint'
import { readInfo } from './info'
import type { DjSet } from '../set/types'
import { baseOf } from '../version/even'
import { describe } from '../version/version'
import type { Version } from '../version/version'
import type { Store } from './store'
import { DEFAULT_SETTINGS } from './types'
import type { Folder, Place, Settings, Show, Track } from './types'

export const AUDIO = /\.(mp3|wav|flac|m4a|aac|aif|aiff|aifc)$/i
/** Below this lead over the next best guess, the key gets a question mark. */
const SURE_KEY = 0.04
/** Leaves processors for the audio and the page. */
const READERS = navigator.hardwareConcurrency >= 8 ? 2 : 1

/** `locked` needs a click from the person; `away` is not connected. */
export type FolderStatus = 'ready' | 'locked' | 'away' | 'reading'
export type LibraryState = {
  tracks: Track[]
  /** Ids of the tracks whose file can be opened now. */
  here: ReadonlySet<string>
  folders: { id: string; name: string; status: FolderStatus }[]
  shows: Show[]
  sets: DjSet[]
  playlists: Playlist[]
  settings: Settings
  /** Tracks still to be read. */
  waiting: number
  /** Reading waits while music plays or a show is open, so it never disturbs the sound. */
  isResting: boolean
  /** Nothing here outlives the page. */
  isTemporary: boolean
  /** The browser refused to save, so changes would be lost. */
  saveFailed: boolean
}

export type TrackEdit = Partial<
  Pick<Track, 'title' | 'artist' | 'bpm' | 'firstBeat' | 'key' | 'energy' | 'tags' | 'cues' | 'bpmChecked' | 'keyChecked'>
>
/** What can play. Only one of them should at a time. */
export type Player = 'decks' | 'set' | 'version'
type Opener = () => Promise<File>
type Permission = { queryPermission(): Promise<PermissionState>; requestPermission(): Promise<PermissionState> }

const newId = () => crypto.randomUUID()
/** Takes the place of a folder for the versions made here. */
const VERSIONS = 'versions'

export class Library {
  private state: LibraryState = {
    tracks: [], here: new Set(), folders: [], shows: [], sets: [], playlists: [], settings: DEFAULT_SETTINGS, waiting: 0,
    isResting: false, isTemporary: false, saveFailed: false,
  }
  private readonly tracks = new Map<string, Track>()
  private readonly folders = new Map<string, Folder>()
  private readonly status = new Map<string, FolderStatus>()
  /** How to open each track, by the folder it is in ('' for files on their own). */
  private readonly files = new Map<string, Map<string, Opener>>()
  private readonly listeners = new Set<() => void>()
  private notifying = false
  /** Kept after use, because starting one can disturb a playing deck. */
  private readonly analysers: Analyser[] = []
  private reading = 0

  static async open(store: Store) {
    const library = new Library(store)
    const [tracks, folders, shows, sets, versions, playlists, settings] = await Promise.all([
      store.all('tracks'), store.all('folders'), store.all('shows'), store.all('sets'), store.all('versions'),
      store.all('playlists'),
      store.settings(),
    ])
    for (const track of tracks) library.tracks.set(track.id, track)
    for (const folder of folders) library.folders.set(folder.id, folder)
    for (const { id, file } of versions) library.setOpener(VERSIONS, id, async () => file)
    library.state = { ...library.state, shows, sets, playlists, settings, isTemporary: store.isTemporary }
    library.updateRest()
    for (const folder of folders) void library.readFolder(folder)
    return library
  }

  private constructor(private readonly store: Store) {}

  // For useSyncExternalStore.
  readonly current = () => this.state
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  async addFolder(handle: FileSystemDirectoryHandle) {
    for (const folder of this.folders.values())
      if (await folder.handle.isSameEntry(handle)) return this.readFolder(folder)
    const folder = { id: newId(), name: handle.name, handle }
    this.folders.set(folder.id, folder)
    await this.keep(this.store.put('folders', [folder]))
    this.askToKeep()
    return this.readFolder(folder)
  }

  isPlaying = (what: Player) => this.playing.has(what)

  /** Tells the library whether something plays: the decks, or a preview of a set or of a version. */
  setPlaying(what: Player, playing: boolean) {
    if (playing === this.playing.has(what)) return
    if (playing) this.playing.add(what)
    else this.playing.delete(what)
    this.updateRest()
  }

  setOnDecks(ids: string[]) {
    this.onDecks = ids
    void this.readTracks()
  }

  private readonly playing = new Set<Player>()
  private onDecks: string[] = []

  private updateRest() {
    this.state = { ...this.state, isResting: this.playing.size > 0 || this.openShow() !== undefined }
    this.publish()
    void this.readTracks()
  }

  /** So the browser does not clear the library when the disk fills up. */
  private askToKeep() {
    if (!this.store.isTemporary) void navigator.storage.persist()
  }

  /** Must come from a click, because the browser may ask the person. */
  async unlock(id: string) {
    const folder = this.folders.get(id)
    if (!folder) return
    await (folder.handle as unknown as Permission).requestPermission()
    await this.readFolder(folder)
  }

  /** Forgets the folder. Its tracks stay in the list with everything on them. */
  async removeFolder(id: string) {
    this.folders.delete(id)
    this.files.delete(id)
    this.status.delete(id)
    await this.keep(this.store.remove('folders', [id]))
    const changed = [...this.tracks.values()]
      .filter(({ places }) => places.some(({ folder }) => folder === id))
      .map((track) => ({ ...track, places: track.places.filter(({ folder }) => folder !== id) }))
    await this.save(changed)
  }

  /** Looks again at drives that were away. */
  async recheck() {
    for (const folder of this.folders.values())
      if (this.status.get(folder.id) === 'away') await this.readFolder(folder)
  }

  /** Returns the tracks, in order. Files that cannot be read are left out. */
  async addFiles(files: File[]): Promise<Track[]> {
    const added: string[] = []
    for (const file of files) {
      const place = { folder: null, path: file.name, size: file.size, modified: file.lastModified }
      const id = await this.addFile(file, place, async () => file)
      if (id) added.push(id)
    }
    this.askToKeep()
    return added.map((id) => this.tracks.get(id)!)
  }

  async getFile(id: string): Promise<File | null> {
    const open = async () => {
      for (const files of this.files.values()) {
        try {
          const file = await files.get(id)?.()
          if (file) {
            await file.slice(0, 1).arrayBuffer()
            return file
          }
        } catch {
          // The drive is gone; another folder may still have it.
        }
      }
      return null
    }
    const file = await open()
    if (file) return file
    this.forgetFile(id)
    for (const folder of this.folders.values()) await this.readFolder(folder)
    return open()
  }

  async edit(id: string, edit: TrackEdit) {
    const track = this.tracks.get(id)
    if (!track) return
    const next = { ...track, ...edit }
    // Whatever the person sets, analysis leaves alone from then on.
    if (edit.bpm !== undefined || edit.firstBeat !== undefined) next.bpmChecked = next.bpm !== null
    if (edit.key !== undefined) next.keyChecked = true
    this.tracks.set(id, next)
    this.notify()
    await this.save([next])
    await this.noteChange()
  }

  async removeTrack(id: string) {
    this.tracks.delete(id)
    this.forgetFile(id)
    await this.keep(this.store.remove('tracks', [id]))
    await this.keep(this.store.remove('versions', [id]))
    for (const { id: playlist, tracks } of this.state.playlists)
      if (tracks.includes(id)) await this.changePlaylist(playlist, ({ tracks }) => ({ tracks: remove(tracks, [id]) }))
  }

  /** Adds a version made from a track, or replaces the one with this id. */
  async saveVersion(id: string | undefined, title: string, version: Version, sound: Blob) {
    const original = this.tracks.get(version.source)
    if (!original) return
    const source = baseOf(version, original)
    const { seconds, bpm, firstBeat, key, cues } = describe(version, source)
    const old = id === undefined ? undefined : this.tracks.get(id)
    const { steady } = source
    const { artist, energy, tags, addedAt } = old ?? { ...source, addedAt: Date.now() }
    const track: Track = {
      id: old?.id ?? newId(), title, artist, seconds, steady, energy, tags, addedAt, version,
      bpm, firstBeat, key, cues, bpmChecked: bpm !== null, keyChecked: source.keyChecked, keySure: source.keySure,
      // Making it again does not bring back what the original lacks.
      kbps: source.kbps, lossless: source.lossless, format: 'WAV',
      places: [], status: 'new', lufs: null, peak: null,
    }
    const file = new File([sound], `${title}.wav`, { type: 'audio/wav' })
    this.setOpener(VERSIONS, track.id, async () => file)
    await this.save([track])
    await this.keep(this.store.put('versions', [{ id: track.id, file }]))
    this.askToKeep()
    await this.noteChange()
    void this.readTracks()
  }

  async changeSettings(change: Partial<Settings>) {
    const settings = { ...this.state.settings, ...change }
    this.state = { ...this.state, settings }
    this.publish()
    await this.keep(this.store.saveSettings(settings))
    if (change.lowestBpm === undefined) return
    await this.save(
      [...this.tracks.values()]
        .filter(({ bpm, bpmChecked }) => bpm !== null && !bpmChecked)
        .map((track) => ({ ...track, bpm: foldBpm(track.bpm!, settings.lowestBpm) })),
    )
  }

  async startShow(place: string) {
    await this.endShow()
    await this.saveShow({ id: newId(), place, startedAt: Date.now(), endedAt: null, played: [] })
  }

  async endShow() {
    const show = this.openShow()
    if (!show) return
    await this.saveShow({ ...show, endedAt: Date.now() })
  }

  openShow = () => this.state.shows.find(({ endedAt }) => endedAt === null)

  /** Does nothing unless a show is open. */
  async notePlayed(id: string) {
    const show = this.openShow()
    const track = this.tracks.get(id)
    if (!show || !track) return
    const { title, artist } = track
    const played = [...show.played, { track: id, title, artist, at: Date.now() }]
    await this.saveShow({ ...show, played })
  }

  async saveSet(set: DjSet) {
    const others = this.state.sets.filter(({ id }) => id !== set.id)
    this.state = { ...this.state, sets: [...others, set] }
    this.publish()
    await this.keep(this.store.put('sets', [set]))
    await this.noteChange()
  }

  async removeSet(id: string) {
    this.state = { ...this.state, sets: this.state.sets.filter((set) => set.id !== id) }
    this.publish()
    await this.keep(this.store.remove('sets', [id]))
    await this.noteChange()
  }

  async savePlaylist(playlist: Playlist) {
    const others = this.state.playlists.filter(({ id }) => id !== playlist.id)
    this.state = { ...this.state, playlists: [...others, playlist] }
    this.publish()
    await this.keep(this.store.put('playlists', [playlist]))
    await this.noteChange()
  }

  /** `change` gets the playlist as it is now. */
  async changePlaylist(id: string, change: (now: Playlist) => Partial<Pick<Playlist, 'name' | 'tracks'>>) {
    const now = this.state.playlists.find((playlist) => playlist.id === id)
    if (now) await this.savePlaylist({ ...now, ...change(now) })
  }

  async removePlaylist(id: string) {
    this.state = { ...this.state, playlists: this.state.playlists.filter((playlist) => playlist.id !== id) }
    this.publish()
    await this.keep(this.store.remove('playlists', [id]))
    await this.noteChange()
  }

  async backup(): Promise<Blob> {
    await this.changeSettings({ backedUpAt: Date.now() })
    const { shows, sets, playlists, settings } = this.state
    const tracks = [...this.tracks.values()]
    return new Blob([writeBackup({ tracks, shows, sets, playlists, settings })], { type: 'application/json' })
  }

  /** Adds what the backup has to what is here. False if it is not a backup. */
  async restore(text: string): Promise<boolean> {
    const backup = readBackup(text)
    if (!backup) return false
    await this.save(
      backup.tracks.map((track) => ({ ...track, places: this.tracks.get(track.id)?.places ?? [] })),
    )
    // A show left open on another computer is over here.
    const old = backup.shows.map((show) => ({ ...show, endedAt: show.endedAt ?? show.startedAt }))
    const shows = new Map([...old, ...this.state.shows].map((show) => [show.id, show]))
    // What is here may be newer than the backup, so it stays.
    const sets = [...new Map([...backup.sets, ...this.state.sets].map((set) => [set.id, set])).values()]
    const playlists = [
      ...new Map([...backup.playlists, ...this.state.playlists].map((playlist) => [playlist.id, playlist])).values(),
    ]
    this.state = { ...this.state, shows: [...shows.values()], sets, playlists }
    this.publish()
    await this.keep(this.store.put('shows', [...shows.values()]))
    await this.keep(this.store.put('sets', sets))
    await this.keep(this.store.put('playlists', playlists))
    const { lowestBpm, evenVolume } = backup.settings
    await this.changeSettings({ lowestBpm, evenVolume })
    void this.readTracks()
    return true
  }

  private async readFolder(folder: Folder) {
    if (this.status.get(folder.id) === 'reading') return
    const known = new Map<string, string>()
    for (const { id, places } of this.tracks.values())
      for (const place of places)
        if (place.folder === folder.id) known.set(placeKey(place), id)
    const finish = (status: FolderStatus) => {
      this.status.set(folder.id, status)
      this.publish()
    }
    finish('reading')
    this.files.set(folder.id, new Map())
    const found = new Set<string>()
    try {
      const permission = await (folder.handle as unknown as Permission).queryPermission()
      if (permission !== 'granted') return finish('locked')
      for await (const { handle, path } of audioFiles(folder.handle, '')) {
        const file = await handle.getFile()
        const place = { folder: folder.id, path, size: file.size, modified: file.lastModified }
        found.add(placeKey(place))
        // An unchanged file does not need to be read again.
        const id = known.get(placeKey(place))
        if (id && this.tracks.has(id)) this.setOpener(folder.id, id, () => handle.getFile())
        else await this.addFile(file, place, () => handle.getFile())
      }
    } catch {
      this.files.delete(folder.id)
      return finish('away')
    }
    // Files that left the folder. The tracks stay, so nothing done to them is lost.
    const moved = [...this.tracks.values()].filter(({ places }) =>
      places.some((place) => place.folder === folder.id && !found.has(placeKey(place))),
    )
    await this.save(
      moved.map((track) => ({
        ...track,
        places: track.places.filter((p) => p.folder !== folder.id || found.has(placeKey(p))),
      })),
    )
    finish('ready')
    void this.readTracks()
  }

  private async addFile(file: File, place: Place, open: Opener): Promise<string | null> {
    let id: string
    try {
      id = await fingerprint(file)
    } catch {
      return null
    }
    // Asked for only when needed, and again after the wait for a newer version.
    const info = this.tracks.has(id) ? null : await readInfo(file)
    const old = this.tracks.get(id)
    const places = (old?.places ?? []).filter(
      (other) => other.folder !== place.folder || other.path !== place.path,
    )
    const track: Track = old ?? {
      id, ...info!, places: [], status: 'new', bpm: null, firstBeat: null, steady: true,
      key: null, keySure: true, bpmChecked: false, keyChecked: false, lufs: null, peak: null,
      energy: null, tags: [], addedAt: Date.now(),
    }
    this.setOpener(place.folder ?? '', id, open)
    // A file on its own cannot be opened on the next visit, so one place is enough.
    const others = place.folder === null ? places.filter(({ folder }) => folder !== null) : places
    await this.save([{ ...track, places: [...others, place] }])
    void this.readTracks()
    return id
  }

  private setOpener(folder: string, id: string, open: Opener) {
    if (!this.files.has(folder)) this.files.set(folder, new Map())
    this.files.get(folder)!.set(id, open)
    this.publish()
  }

  /** Reads tempo, key and volume of every new track that can be opened. */
  private async readTracks() {
    if (this.reading >= READERS) return
    this.reading++
    const analyser = this.analysers.pop() ?? new Analyser()
    try {
      for (let id = this.nextToRead(); id; id = this.nextToRead()) {
        this.inProgress.add(id)
        try {
          await this.readTrack(id, analyser)
        } finally {
          this.inProgress.delete(id)
        }
      }
    } finally {
      this.analysers.push(analyser)
      this.reading--
    }
  }

  private readonly inProgress = new Set<string>()

  private nextToRead() {
    const canRead = (id: string) =>
      this.tracks.get(id)?.status === 'new' && !this.inProgress.has(id) && this.isHere(id)
    // A deck is little use without its tempo, so its track goes first, even while playing.
    const urgent = this.openShow() ? undefined : this.onDecks.find(canRead)
    if (urgent || this.state.isResting) return urgent
    for (const id of this.tracks.keys()) if (canRead(id)) return id
    return undefined
  }

  /** Until its folder is read again. */
  private forgetFile(id: string) {
    for (const files of this.files.values()) files.delete(id)
    this.publish()
  }

  private isHere(id: string) {
    return [...this.files.values()].some((files) => files.has(id))
  }

  private async readTrack(id: string, analyser: Analyser) {
    const file = await this.getFile(id)
    if (!file) return this.forgetFile(id)
    let result: Partial<Track>
    try {
      result = this.understand(await analyser.read(file))
    } catch (error) {
      // A drive pulled out while reading does not make the track a bad one.
      if (!(await this.getFile(id))) return this.forgetFile(id)
      const reason = error instanceof DecodeError ? error.reason : 'unreadable'
      result = { status: 'error', error: reason }
    }
    // The person may have changed or removed the track in the meantime.
    const track = this.tracks.get(id)
    if (!track) return
    const { bpm, firstBeat, steady, key, keySure, ...rest } = result
    await this.save([
      {
        ...track,
        ...rest,
        ...(track.bpmChecked || bpm === undefined ? {} : { bpm, firstBeat, steady }),
        ...(track.keyChecked || key === undefined ? {} : { key, keySure }),
      } as Track,
    ])
  }

  private understand({ bpm, firstBeat, steady, key, keyConfidence, lufs, peak }: Reading) {
    return {
      status: 'ready' as const,
      bpm: bpm === null ? null : foldBpm(bpm, this.state.settings.lowestBpm),
      firstBeat: bpm === null ? null : firstBeat,
      steady,
      key,
      keySure: keyConfidence >= SURE_KEY,
      lufs,
      peak: lufs === null ? null : peak,
    }
  }

  private async keep(saving: Promise<void>) {
    try {
      await saving
      if (!this.state.saveFailed) return
      this.state = { ...this.state, saveFailed: false }
    } catch {
      this.state = { ...this.state, saveFailed: true }
    }
    this.publish()
  }

  private async save(tracks: Track[]) {
    if (tracks.length === 0) return
    for (const track of tracks) this.tracks.set(track.id, track)
    this.publish()
    await this.keep(this.store.put('tracks', tracks))
  }

  private async saveShow(show: Show) {
    const shows = this.state.shows.filter(({ id }) => id !== show.id)
    this.state = { ...this.state, shows: [...shows, show] }
    this.updateRest()
    await this.keep(this.store.put('shows', [show]))
    await this.noteChange()
  }

  /** So the app can remind the person to make a backup. */
  private async noteChange() {
    await this.changeSettings({ changedAt: Date.now() })
  }

  /** Rebuilds what the screen sees, at most once per moment. */
  private publish() {
    if (this.notifying) return
    this.notifying = true
    setTimeout(() => {
      this.notifying = false
      this.notify()
    }, 100)
  }

  private notify() {
    const tracks = [...this.tracks.values()]
    const here = new Set([...this.files.values()].flatMap((files) => [...files.keys()]))
    this.state = {
      ...this.state,
      tracks,
      here,
      waiting: tracks.filter(({ id, status }) => status === 'new' && here.has(id)).length,
      folders: [...this.folders.values()].map(({ id, name }) => ({
        id, name, status: this.status.get(id) ?? 'reading',
      })),
    }
    this.listeners.forEach((listener) => listener())
  }
}

const placeKey = ({ path, size, modified }: Place) => `${path}\n${size}\n${modified}`

async function* audioFiles(
  folder: FileSystemDirectoryHandle,
  path: string,
): AsyncGenerator<{ handle: FileSystemFileHandle; path: string }> {
  for await (const handle of folder.values()) {
    if (handle.name.startsWith('.')) continue
    if (handle.kind === 'directory') yield* audioFiles(handle, `${path}${handle.name}/`)
    else if (AUDIO.test(handle.name)) yield { handle, path: path + handle.name }
  }
}
