/** Everything on top of the picture while playing. Most of it only shows while it matters. */
import type { Sandbox } from '../game/Sandbox'
import { angle, bearing } from '../game/Roads'
import type { Settings } from '../game/Save'
import { glyphs, svg } from './icons'

export const credit = `Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>, <a href="https://docs.overturemaps.org/attribution/" target="_blank" rel="noreferrer">Overture Maps</a>, Google, Microsoft. <a href="./credits.html" target="_blank">Models and more</a>`
const money = (n: number) => `LKR ${n.toLocaleString('en-US')}`
const STARS = 5

export function createHud(root: HTMLElement, settings: Settings, act: (what: 'use' | 'interact' | 'fares') => void) {
  root.innerHTML = `
    <div class="hurt" hidden></div>
    <div class="sight" hidden><i></i></div>
    <div class="vitals">
      <div class="bar health" role="meter" aria-label="Health" aria-valuemin="0" aria-valuemax="100"><span>${svg(glyphs.heart, 15)}</span><i></i></div>
      <div class="bar stamina" role="meter" aria-label="Stamina" aria-valuemin="0" aria-valuemax="100"><span>${svg(glyphs.bolt, 15)}</span><i></i></div>
    </div>
    <div class="boxes" role="status"><button class="prompt" type="button" hidden></button><p class="tip" hidden></p><button class="offer" type="button" hidden>Take fares</button></div>
    <div class="corner">
      <div class="stars" role="img" hidden>${`<b>${svg(glyphs.star, 24)}</b>`.repeat(STARS)}</div>
      <div class="purse"><p class="bank">${svg(glyphs.bank, 17)}<span></span></p><p class="cash">${svg(glyphs.wallet, 17)}<span></span></p></div>
      <div class="arms" hidden><span></span><strong></strong><em></em></div>
    </div>
    <div class="radar" role="img" aria-label="Minimap"></div>
    <div class="words"><p class="line" role="status"></p><p class="objective" role="status"></p></div>
    <div class="place"><div class="gauges"></div><p class="speed" hidden></p><p class="name"></p><p class="area"></p></div>
    <div class="banner" role="alert" hidden></div>
    <p class="loading" role="status">Loading Colombo</p>
    <p class="credit">${credit}</p>`
  const el = <T extends HTMLElement = HTMLElement>(s: string) => root.querySelector<T>(s)!
  const text = (node: Element, value: string) => { if (node.textContent !== value) node.textContent = value }
  const show = (node: HTMLElement, on: boolean) => { if (node.hidden === on) node.hidden = !on }
  const lit = (node: HTMLElement, on: boolean) => node.classList.toggle('on', on)
  const health = el('.health'), stamina = el('.stamina'), prompt = el('.prompt'), tip = el('.tip'), offer = el('.offer'), stars = el('.stars'), purse = el('.purse'), arms = el('.arms'), radar = el('.radar'), line = el('.line'), objective = el('.objective')
  const gauges = el('.gauges'), speed = el('.speed'), name = el('.name'), area = el('.area'), banner = el('.banner'), hurt = el('.hurt'), sight = el('.sight'), loading = el('.loading'), credits = el('.credit'), [bank, cash] = [el('.bank span'), el('.cash span')], html = document.documentElement
  let last = { money: '', prompt: '', tip: '', gauges: '', banner: null as unknown, district: '', stars: -1 }, rich = 7, here = 0, since = 0
  prompt.addEventListener('click', () => act(last.prompt.includes('[F]') ? 'interact' : 'use'))
  offer.addEventListener('click', () => act('fares'))

  /** Keys as keys, unless there are only thumbs. */
  const keys = (s: string) => (html.classList.contains('touch') ? s.replace(/^Press \[\w+\] to/, 'Tap here to') : s.replace(/\[(\w+)\]/g, '<kbd>$1</kbd>'))

  return {
    radar,
    loading(place: string | null) {
      html.classList.toggle('loading', place !== null)
      if (place !== null) text(loading, `Loading ${place}`)
    },
    fail(message: string) {
      html.classList.add('loading', 'failed')
      text(loading, message)
    },
    update(dt: number, game: Sandbox, yaw: number) {
      const { foot, ride, police, feed, jobs, save: { progress }, over } = game
      since += dt
      for (const [bar, value] of [[health, foot.hp], [stamina, foot.stamina]] as const) {
        const n = Math.max(0, Math.round(value))
        if (bar.ariaValueNow !== String(n)) { bar.ariaValueNow = String(n); bar.style.setProperty('--full', String(n / 100)) }
      }
      const fights = police.stars > 0 || foot.aiming || foot.raised > 0
      lit(health, foot.hp < 99 || fights || foot.calm < 6)
      health.classList.toggle('low', foot.hp < 26)
      lit(stamina, !ride && foot.stamina < 96)

      const sum = `${progress.bank}|${progress.cash}`
      if (sum !== last.money) {
        if (last.money) rich = 6
        last.money = sum
        text(bank, money(progress.bank))
        text(cash, money(progress.cash))
      }
      rich -= dt
      lit(purse, rich > 0 || /LKR/.test(feed.prompt))
      show(arms, !ride && foot.armed || (!!ride && foot.raised > 0))
      if (!arms.hidden) {
        if (!arms.firstElementChild!.innerHTML) arms.firstElementChild!.innerHTML = svg(glyphs.pistol, 30)
        text(arms.children[1], foot.reloading > 0 ? '··' : String(foot.clip))
        text(arms.children[2], String(foot.ammo))
      }
      if (police.stars !== last.stars) {
        last.stars = police.stars
        show(stars, police.stars > 0)
        stars.ariaLabel = `Wanted level ${police.stars} of ${STARS}`
        ;[...stars.children].forEach((s, i) => s.classList.toggle('on', i < police.stars))
      }
      stars.classList.toggle('lost', police.stars > 0 && !police.seen)

      if (feed.prompt !== last.prompt) {
        last.prompt = feed.prompt
        prompt.innerHTML = keys(feed.prompt)
        show(prompt, !!feed.prompt)
      }
      show(tip, !!feed.tip && !feed.prompt && !over)
      const explain = feed.tip?.[html.classList.contains('touch') ? 'thumbs' : 'keys'] ?? ''
      if (explain && explain !== last.tip) { last.tip = explain; tip.innerHTML = keys(explain) }
      show(offer, !feed.prompt && game.kind === 'tuktuk' && !jobs.active && !police.stars)

      text(line, feed.line)
      line.classList.toggle('big', feed.line.length < 4)
      text(objective, over ? '' : feed.objective)
      const list = jobs.gauges.map((g) => `<p><span>${g.label}</span>${g.share === undefined ? `<b>${g.text}</b>` : `<i style="--full:${Math.max(0, g.share).toFixed(2)}"></i>`}</p>`).join('')
      if (list !== last.gauges) gauges.innerHTML = last.gauges = list
      show(speed, settings.speed && !!ride)
      if (!speed.hidden) text(speed, `${Math.round(Math.abs(ride!.speed) * 3.6)} km/h`)
      lit(name, !!feed.name)
      if (feed.name) text(name, feed.name)
      if ((here -= dt) < -1) {
        const { district } = game
        if (district !== last.district) { last.district = district; text(area, district); here = 4 }
      }
      lit(area, here > 0)

      show(sight, !over && (foot.aiming || foot.raised > 0 || (!!ride && foot.armed)))
      sight.classList.toggle('tight', foot.aiming)
      show(hurt, !!game.hurtFrom && !over)
      if (game.hurtFrom) hurt.style.cssText = `rotate:${angle(bearing(game.player, game.hurtFrom), yaw).toFixed(2)}rad;opacity:${Math.max(0, 1 - game.hurtFrom.time).toFixed(2)}`
      if (feed.banner !== last.banner) {
        last.banner = feed.banner
        const b = feed.banner
        show(banner, !!b)
        banner.dataset.tone = b?.tone ?? ''
        banner.innerHTML = b ? `<h2>${b.title}</h2>${b.lines.map((l) => `<p>${l}</p>`).join('')}${b.pay ? `<p class="pay">+ ${money(b.pay)}</p>` : ''}` : ''
      }
      html.dataset.over = over?.how ?? ''
      html.classList.toggle('on-foot', !ride)
      html.classList.toggle('armed', foot.armed)
      show(radar, settings.radar)
      lit(credits, since < 12 && !police.stars && !!arms.hidden)
    },
  }
}
