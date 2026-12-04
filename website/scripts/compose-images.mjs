// Composes the README header (docs/assets/header.png and header-dark.png) and
// the OG image (public/og-image.png) from app screenshots. Each is a web page,
// rendered by the same headless Chromium as the intro video. Take the
// screenshots first (from the repo root), then compose:
//
//   bun run app shots main-demo-image-alternate main-demo-image-distractionless og-window
//   cd website && node scripts/compose-images.mjs [--shots=<dir>]
//
// The screenshots are read from src/assets, or the --shots folder. The icon is
// src/assets/icon.png, which `bun run generate-icons` in the repo root writes
// from icons/icon-display.png: re-run this after it changes.
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright-core'

const website = path.join(import.meta.dirname, '..')
const shotsFlag = process.argv.find((a) => a.startsWith('--shots='))
const shots = path.resolve(
  shotsFlag?.slice('--shots='.length) ?? path.join(website, 'src/assets')
)

const dataUrl = (file, type = 'image/png') =>
  `data:${type};base64,${readFileSync(file).toString('base64')}`
const shot = (name, theme = 'light') =>
  dataUrl(
    path.join(shots, `${name}.screenshot${theme === 'dark' ? '.dark' : ''}.png`)
  )
const icon = dataUrl(path.join(website, 'src/assets/icon.png'))
const font = dataUrl(
  path.join(website, 'public/fonts/iAWriterDuoV.ttf'),
  'font/ttf'
)

// The website's background and text colours, and the editor's caret
const COLOURS = {
  light: { bg: '#fffcf0', text: '#100f0f', muted: '#6f6e69' },
  dark: { bg: '#100f0f', text: '#e6e4d9', muted: '#878580' },
}
const CARET = 'oklch(0.7646 0.1514 229.433)'
const tagline = `<span class="mono">Writer mode for your Astro content.<span class="caret"></span></span>`

const page = (theme, styles, body) => `<!doctype html><meta charset="utf-8">
<style>
  @font-face { font-family: 'iA Writer Duo'; src: url('${font}'); font-weight: 100 900; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: -apple-system, system-ui, sans-serif; color: ${COLOURS[theme].text}; -webkit-font-smoothing: antialiased; }
  img { display: block; }
  h1 { font-weight: 800; }
  .mono { font-family: 'iA Writer Duo', monospace; }
  .caret { display: inline-block; width: 0.11em; height: 1.2em; margin-left: 0.08em; vertical-align: -0.22em; background: ${CARET}; }
  ${styles}
</style>
<body>${body}</body>`

// The app with everything showing, above the app with nothing but the writing.
// The card's corners are transparent.
const header = (theme) =>
  page(
    theme,
    `
    .card { width: 1360px; padding: 14px 20px 52px; border-radius: 32px; background: ${COLOURS[theme].bg}; }
    .window { width: 1320px; filter: drop-shadow(0 18px 36px rgb(0 0 0 / ${theme === 'dark' ? 0.6 : 0.16})); }
    .window + .window { margin-top: -6px; }
    footer { display: flex; justify-content: center; align-items: center; gap: 28px; margin-top: 32px; }
    footer img { width: 120px; }
    h1 { font-size: 48px; letter-spacing: -0.01em; margin-bottom: 6px; }
    p { font-size: 30px; color: ${COLOURS[theme].muted}; }
  `,
    `<div class="card">
      <img class="window" src="${shot('main-demo-image-alternate', theme)}">
      <img class="window" src="${shot('main-demo-image-distractionless', theme)}">
      <footer><img src="${icon}"><div><h1>Astro Editor</h1><p>${tagline}</p></div></footer>
    </div>`
  )

// The OG window shot, placed by where the window itself goes: the image has
// the frame's shadow margins around it (46px each side and 38px above, on a
// 2640px wide window)
const ogWindow = (theme, style) => {
  const [left, top, width] = [72, 208, 1056]
  const scale = width / 2640
  return `<img src="${shot('og-window', theme)}" style="position:absolute;left:${left - 46 * scale}px;top:${top - 38 * scale}px;width:${2732 * scale}px;${style}">`
}

// 1200×630: the name and tagline lined up with the window's left edge, and the
// window running off the bottom, light cutting to dark on a slant. The light
// half starts at the window's top edge (2.1% down its image) and has no shadow
// of its own, so the dark window's shadow isn't doubled.
const ogImage = page(
  'light',
  `
  body { width: 1200px; height: 630px; overflow: hidden; position: relative; background: ${COLOURS.light.bg}; }
  .brand { position: absolute; left: 72px; top: 56px; display: flex; align-items: center; gap: 24px; }
  .brand img { width: 104px; }
  h1 { font-size: 62px; letter-spacing: -0.02em; line-height: 1.1; }
  p { font-size: 28px; margin-top: 6px; }
`,
  `<div class="brand"><img src="${icon}"><div><h1>Astro Editor</h1><p>${tagline}</p></div></div>
   ${ogWindow('dark', 'filter:drop-shadow(0 16px 32px rgb(0 0 0 / 0.55))')}
   ${ogWindow('light', 'clip-path:polygon(0 2.1%, 64% 2.1%, 48% 80%, 0 80%)')}`
)

/** Screenshots the page's card, keeping its transparency, or else the whole page */
async function render(html, file, viewport, deviceScaleFactor) {
  // A browser for each image: an agent's sandbox only runs Chromium as a single
  // process, which ends when its first page closes
  const browser = await chromium.launch({
    args: process.env.SANDBOX_RUNTIME ? ['--single-process'] : [],
  })
  const tab = await browser.newPage({ viewport, deviceScaleFactor })
  await tab.setContent(html)
  await tab.evaluate(() =>
    Promise.all([
      document.fonts.ready,
      ...[...document.images].map((img) => img.decode()),
    ])
  )
  const card = await tab.$('.card')
  const png = card
    ? await card.screenshot({ omitBackground: true })
    : await tab.screenshot()
  const target = path.join(website, file)
  writeFileSync(target, png)
  console.log(path.relative(process.cwd(), target))
  await browser.close()
}

for (const theme of ['light', 'dark']) {
  const suffix = theme === 'dark' ? '-dark' : ''
  await render(
    header(theme),
    `../docs/assets/header${suffix}.png`,
    { width: 1360, height: 900 },
    1.5
  )
}
await render(ogImage, 'public/og-image.png', { width: 1200, height: 630 }, 1)
