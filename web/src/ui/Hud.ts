/** Speed, a driving hint that leaves once the player moves, and the data credits the licences require. */
export function createHud(root: HTMLElement) {
  root.innerHTML = `
    <div class="speed"><b>0</b> km/h</div>
    <div class="hint" role="status">Loading Colombo</div>
    <div class="credit">
      © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>,
      <a href="https://docs.overturemaps.org/attribution/">Overture Maps</a>, Google, Microsoft
    </div>`
  const speed = root.querySelector('b')!, hint = root.querySelector<HTMLElement>('.hint')!
  return {
    speed(metresPerSecond: number) {
      const text = String(Math.round(Math.abs(metresPerSecond) * 3.6))
      if (speed.textContent !== text) speed.textContent = text
    },
    ready() { hint.textContent = 'Drive with WASD or the arrow keys. Space brakes, R restarts.' },
    moved() { hint.classList.add('done') },
    fail(message: string) {
      hint.textContent = message
      hint.classList.add('error')
    },
  }
}
