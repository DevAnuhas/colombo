/** What survives closing the tab: money, ammunition, records and settings. */
export type JobId = 'fares' | 'race' | 'order' | 'bag'
export interface Progress { cash: number; bank: number; ammo: number; clip: number; done: Partial<Record<JobId, number>>; best: number; tips: string[] }
export interface Settings { volume: number; muted: boolean; look: number; invert: boolean; radar: boolean; speed: boolean; quality: string }

const fresh = (): Progress => ({ cash: 250, bank: 1500, ammo: 36, clip: 12, done: {}, best: 0, tips: [] })
const standard = (): Settings => ({ volume: 0.8, muted: false, look: 1, invert: false, radar: true, speed: false, quality: '' })
const KEY = 'colombo'

function read(): { progress?: Partial<Progress>; settings?: Partial<Settings> } {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}')
  } catch {
    return {} // no storage, or not ours
  }
}

export class Save {
  readonly progress: Progress
  readonly settings: Settings
  constructor(keep = true) {
    const { progress, settings } = keep ? read() : {}
    this.progress = { ...fresh(), ...progress }
    this.settings = { ...standard(), ...settings }
    if (!keep) this.write = () => {}
  }
  write() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ progress: this.progress, settings: this.settings }))
    } catch { /* private windows may not have any room */ }
  }
  /** Start from nothing, but keep the settings. */
  restart() {
    Object.assign(this.progress, fresh())
    this.write()
  }
}
