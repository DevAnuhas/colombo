/** The first loading screen. index.html holds it, so it is there before any script. It ends by fading into the title, whose logo is in the same place. */
const root = document.querySelector<HTMLElement>('.loader')!, text = root.querySelector('p')!, bar = root.querySelector('i')!, hint = root.querySelector('.hint')!

/** What there is to wait for, out of 100, as measured on a slow line. The missing 8 are the code, which is here by now. */
const parts = { map: 2, streets: 6, surfaces: 8, vehicles: 30, people: 31, city: 15 }
const loaded: Partial<Record<keyof typeof parts, number>> = {}
const hints = [
  'If nobody sees it, nobody calls the police.',
  'The stars flash once the police lose sight of you. Stay hidden until they are gone.',
  'You lose the cash you carry when you are wasted or busted. Pay it in at a cash machine.',
  'Yellow markers on the map are jobs.',
  'Any tuk-tuk can take fares, also one you did not pay for.',
]
hint.textContent = hints[Math.floor(Math.random() * hints.length)]

let shown = 0
function show(percent: number) {
  if (percent <= shown) return
  shown = percent
  bar.style.setProperty('--done', String(percent / 100))
  bar.ariaValueNow = String(Math.round(percent))
  text.textContent = `Loading ${Math.round(percent)}%`
}
show(8)

export const loader = {
  /** Still in front of the game. */
  on: true,
  part(name: keyof typeof parts, share = 1) {
    loaded[name] = share
    show(8 + Object.entries(loaded).reduce((sum, [part, share]) => sum + parts[part as keyof typeof parts] * share, 0))
  },
  finish() {
    if (!loader.on) return
    loader.on = false
    show(100)
    root.classList.add('gone')
    setTimeout(() => root.remove(), 1000)
  },
  fail(message: string) {
    shown = Infinity // whatever still arrives does not matter any more
    root.classList.add('failed')
    text.textContent = message
    hint.textContent = 'Reload the page to try again.'
  },
}
