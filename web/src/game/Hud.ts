import './hud.css'
import { createHud } from '../ui/Hud'
import type { Graphics } from '../render/Graphics'
import type { Lighting } from '../render/Lighting'
import type { Sandbox } from './Sandbox'
import { distance } from './Roads'
import { handling } from './Handling'

export const root = document.querySelector<HTMLElement>('#hud')!
export const hud = createHud(root)

const icon = (d: string) =>
  '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="' +
  d +
  '" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"/></svg>'
const icons = {
  sound: icon('M3 9h4l5-4v14l-5-4H3z M16 8q4 4 0 8 M19 5q7 7 0 14'),
  mute: icon('M3 9h4l5-4v14l-5-4H3z M16 10l5 5m0-5-5 5'),
  sun: icon('M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5'),
  night: icon('M21 14A9 9 0 0 1 10 3a9.2 9.2 0 1 0 11 11Z'),
  graphics: icon('M3 4h18v13H3z M8 21h8m-4-4v4 M6 13l4-5 3 4 2-2 3 3'),
  fare: icon('M5 10l2-5h10l2 5M3 11l2-1h14l2 1v7H3z M6 14h2m8 0h2 M5 18v2m14-2v2'),
  run: icon('M5 22V3q4-2 8 0t7 0v10q-4 2-7 0t-8 0'),
  exit: icon('M10 4H4v16h6M9 12h12m-4-4 4 4-4 4'),
  reset: icon('M4 10a8 8 0 1 1 2 8M4 4v6h6'),
}

export function gameHud(game: Sandbox, light: Lighting, graphics: Graphics) {
  root.insertAdjacentHTML(
    'beforeend',
    `
    <div class="wallet"><span>LKR</span> <strong>0</strong><div class="heat" aria-label="Wanted level">★★★</div></div>
    <div class="settings"><button id="time" title="Time of day (T)"></button><button id="quality" title="Graphics quality"></button><button id="sound" title="Mute sound"></button></div>
    <div class="objective" role="status" hidden><small></small><strong></strong></div>
    <div class="notice" role="status" hidden></div>
    <div class="jobs"><button id="hustle" title="Colombo Tuk-Tuk Hustle (M)">${icons.fare} Hustle</button><button id="run" title="Galle Road Checkpoint Run (G)">${icons.run} Run</button></div>
    <div class="actions"><button id="horn" title="Horn (H)">Horn</button><button id="interact" title="Enter or exit vehicle (F)"></button></div>
    <div class="guide"><kbd>WASD</kbd> <b>Drive</b> <kbd>Space</kbd> <span>Brake</span> <kbd>F</kbd> <em>Exit</em> <span class="driving-only"><kbd>H</kbd> Horn</span><span class="foot-only"><kbd>Shift</kbd> Sprint</span> <kbd>T</kbd> Time <kbd>R</kbd> Reset</div>
    <div class="radar" hidden></div>`,
  )
  const el = (s: string) => root.querySelector<HTMLElement>(s)!
  el('.speed').insertAdjacentHTML('afterbegin', '<small></small>')
  const button = (s: string) => el(s) as HTMLButtonElement
  const set = (s: string, value: string) => {
    const node = el(s)
    if (node.textContent !== value) node.textContent = value
  }
  const { jobs, police, sound } = game
  const actions: Record<string, () => void> = {
    KeyF: () => game.interact(),
    KeyH: () => game.horn(),
    KeyT: () => light.next(),
    KeyM: () => jobs.start('hustle', game.player),
    KeyG: () => jobs.start('run', game.player),
    Space: () => game.jump(),
    KeyQ: () => graphics.next(),
    KeyV: () => {
      sound.muted = !sound.muted
    },
  }
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.altKey || e.ctrlKey || e.repeat) return
    actions[e.code]?.()
  })
  for (const [id, key] of Object.entries({ interact: 'KeyF', time: 'KeyT', hustle: 'KeyM', run: 'KeyG', quality: 'KeyQ', sound: 'KeyV' })) {
    const b = button('#' + id)
    b.onclick = () => {
      actions[key]()
      b.blur()
    }
  }
  let sprint = false
  const horn = button('#horn')
  horn.onpointerdown = (e) => {
    horn.setPointerCapture(e.pointerId)
    if (game.kind) game.horn()
    else sprint = true
  }
  horn.onlostpointercapture = () => {
    sprint = false
  }
  const restart = button('.restart')
  restart.innerHTML = icons.reset
  restart.setAttribute('aria-label', 'Restart')
  restart.title = 'Restart (R)'
  const brake = button('[data-pedal=brake]')
  brake.addEventListener('pointerdown', () => game.jump())
  let last = ''
  return {
    get sprint() {
      return sprint
    },
    update() {
      const state = [game.kind, light.name, graphics.quality, sound.muted, police.stars, jobs.cash, jobs.active].join()
      if (last !== state) {
        last = state
        const money = jobs.cash < 1000000 ? jobs.cash.toLocaleString('en-US') : (jobs.cash / 1000000).toFixed(1) + 'M'
        set('.wallet strong', money)
        el('.heat').innerHTML = '<i>' + '★'.repeat(police.stars) + '</i>' + '★'.repeat(3 - police.stars)
        el('.heat').setAttribute('aria-label', police.stars + ' wanted stars')
        button('#time').innerHTML = (light.name === 'Night' ? icons.night : icons.sun) + light.name
        button('#quality').innerHTML = icons.graphics + graphics.quality
        button('#sound').innerHTML = sound.muted ? icons.mute : icons.sound
        button('#sound').title = sound.muted ? 'Unmute sound' : 'Mute sound'
        for (const job of ['hustle', 'run']) button('#' + job).setAttribute('aria-pressed', String(job === jobs.active))
        root.classList.toggle('on-foot', !game.kind)
        button('#interact').innerHTML = icons.exit + (game.kind ? 'Exit' : 'Enter')
        set('#horn', game.kind ? 'Horn' : 'Sprint')
        set('[data-pedal=go]', game.kind ? 'Go' : 'Walk')
        set('[data-pedal=brake]', game.kind ? 'Brake' : 'Jump')
        set('.guide b', game.kind ? 'Drive' : 'Move')
        set('.guide span', game.kind ? 'Brake' : 'Jump')
        set('.guide em', game.kind ? 'Exit' : 'Enter')
        set('.speed small', game.kind ? handling[game.kind].label : 'On foot')
        el('.guide').classList.toggle('foot', !game.kind)
        horn.title = game.kind ? 'Horn (H)' : 'Hold to sprint'
        el('.guide').classList.toggle('driven', !!game.kind && !el('.hint').classList.contains('done'))
      }
      if (el('.hint').classList.contains('done')) el('.guide').classList.remove('driven')
      el('.objective').hidden = !jobs.target
      if (jobs.target) {
        const meters = Math.round(distance(game.player, jobs.target))
        set('.objective small', jobs.title + (jobs.remaining ? '   ' + Math.ceil(jobs.remaining) + 's' : ''))
        set('.objective strong', jobs.objective + '  ·  ' + meters + ' m')
      }
      el('.notice').hidden = !jobs.message
      set('.notice', jobs.message)
      el('.radar').hidden = !police.stars
      if (police.stars) set('.radar', police.visible ? 'In pursuit' : 'Losing pursuit · ' + Math.ceil(police.clearIn) + 's')
    },
  }
}
