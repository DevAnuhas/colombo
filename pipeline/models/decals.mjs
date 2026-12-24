// Number plates and signwriting as pictures for the Blender scripts. A browser draws them because Sinhala needs one.
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const out = fileURLToPath(new URL('../../data/models/decals/', import.meta.url))
mkdirSync(out, { recursive: true })
const sinhala = "'Noto Sans Sinhala', 'Sinhala MN', sans-serif"
const plate = (ground, number) => [256, 64, ground, `<div style="position:absolute;inset:2px;border:2px solid #141414;border-radius:6px"></div><b style="font:800 35px Arial">${number}</b>`]
const signs = {
  'slogan': [512, 96, '#17181a', `<i style="font:italic 800 56px Georgia;color:#f2b91c">Ceylon Express</i>`],
  'board': [768, 128, '#0d0e10', `<b style="position:absolute;inset:0 auto 0 14px;font:800 92px/128px Arial;color:#fff;letter-spacing:-2px">100</b>
    <div style="margin-left:170px;color:#f4e9c8"><b style="font:800 54px/58px Arial;display:block;letter-spacing:6px">PETTAH</b><b style="font:700 44px/54px ${sinhala};display:block">පිටකොටුව</b></div>`],
  'leyland': [768, 40, '#c4c8ca', `<b style="font:800 31px/40px Arial;letter-spacing:5px;color:#15171a">LANKA ASHOK LEYLAND</b>`],
  'sltb': [384, 256, '#b8141b', `<svg width="384" height="256" style="position:absolute;inset:0"><path d="M192 6 L372 92 L300 250 H84 L12 92 Z" fill="#1c2c80" stroke="#e9c33a" stroke-width="5"/></svg>
    <div style="position:relative;color:#f2cf45"><b style="font:700 52px/78px ${sinhala};display:block">ශ්‍රී ලංගම</b><b style="font:800 50px/56px Arial;display:block;letter-spacing:10px">SLTB</b></div>`],
  'depot': [256, 64, '#f2f1ea', `<b style="font:700 27px/64px ${sinhala};color:#a10f17">ලංගම පිටකොටුව</b>`],
  'helmet': [512, 128, '#f1f1ee', `<b style="font:800 104px Arial;color:#1c2f66;letter-spacing:14px">POLICE</b>`],
  'police': [512, 128, '#eef2f4', `<b style="font:800 98px Arial;color:#123a82;letter-spacing:10px">POLICE</b>`],
}
for (const [kind, number] of [['tuktuk', 'WP ABC-0000'], ['car', 'WP CAB-0000'], ['bus', 'WP NB-0000'], ['bike', 'WP BA-0000']]) {
  signs[`${kind}-front`] = plate('#f2f1ea', number)
  signs[`${kind}-rear`] = plate('#f0c51f', number)
}

const browser = await chromium.launch(), page = await browser.newPage()
for (const [name, [width, height, ground, html]] of Object.entries(signs)) {
  await page.setViewportSize({ width, height })
  await page.setContent(`<body style="margin:0;height:100vh;display:grid;grid-auto-flow:column;place-content:center;place-items:center;background:${ground};color:#141414;text-align:center;white-space:nowrap;position:relative">${html}`)
  await page.screenshot({ path: `${out}${name}.png` })
}
await browser.close()
