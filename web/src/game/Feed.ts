/** What the game wants to tell the player. The HUD shows it. */
export interface Banner { title: string; tone: 'pass' | 'fail' | 'wasted' | 'busted'; lines: string[]; pay?: number }

export class Feed {
  /** What to do next, at the bottom of the screen. */
  objective = ''
  /** Something short that passes. */
  line = ''
  /** A box at the top with a key to press, while it applies. */
  prompt = ''
  /** An explanation, in keys and in thumb buttons. */
  tip: { keys: string; thumbs: string } | null = null
  banner: Banner | null = null
  name = ''
  private left = { line: 0, tip: 0, banner: 0, name: 0 }
  private readonly queue: NonNullable<Feed['tip']>[] = []
  constructor(private readonly known: string[]) {}

  say(text: string, seconds = 4) {
    this.line = text
    this.left.line = seconds
  }
  /** Explain something the first time it comes up. */
  teach(keys: string, thumbs = keys) {
    if (this.known.includes(keys)) return
    this.known.push(keys)
    this.queue.push({ keys, thumbs })
  }
  show(banner: Banner, seconds = 5.5) {
    this.banner = banner
    this.left.banner = seconds
  }
  call(name: string) {
    this.name = name
    this.left.name = 3.4
  }
  update(dt: number) {
    if ((this.left.line -= dt) <= 0) this.line = ''
    if ((this.left.name -= dt) <= 0) this.name = ''
    if (this.banner && (this.left.banner -= dt) <= 0) this.banner = null
    if ((this.left.tip -= dt) <= 0) {
      this.tip = this.queue.shift() ?? null
      this.left.tip = this.tip ? 3 + this.tip.keys.length * 0.055 : 0
    }
  }
}
