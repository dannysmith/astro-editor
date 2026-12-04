// Writes every copy of the app icon in the repo from the two canonical files in
// icons/ (see icons/README.md). Run it after changing either, then check the
// preview page it prints:
//
//   bun run generate-icons
//
// From icons/icon.svg:
//   src-tauri/icons/       every file bundle.icon lists in tauri.conf.json:
//                          the PNGs, icns and ico from `tauri icon`, and Assets.car,
//                          the Liquid Glass icon macOS 26+ uses, from Xcode's actool
//   website/public/        favicon.png, favicon.ico, apple-touch-icon.png
// From icons/icon-display.png:
//   website/src/assets/icon.png
//
// Needs Xcode, for actool and Icon Composer's renderer (the preview). Both use the
// GPU, so this doesn't run inside a sandbox.
import { Resvg } from '@resvg/resvg-js'
import { $ } from 'bun'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const root = path.join(import.meta.dir, '..')
const icons = path.join(root, 'icons')
const work = await mkdtemp(path.join(os.tmpdir(), 'generate-icons-'))
const svg = await readFile(path.join(icons, 'icon.svg'), 'utf8')

/** The icon cropped to its tile, without the macOS grid's margin and shadow: for small sizes */
const tile = svg
  .replace('viewBox="0 0 1024 1024"', 'viewBox="100 100 824 824"')
  .replace('filter="url(#tile-shadow)"', '')

function png(source: string, size: number) {
  return new Resvg(source, { fitTo: { mode: 'width', value: size } })
    .render()
    .asPng()
}

/** An element of icon.svg by its id, as written there */
function element(id: string) {
  const match = svg.match(
    new RegExp(`<(\\w+) id="${id}"[^>]*?(?:/>|>[\\s\\S]*?</\\1>)`)
  )
  if (!match) throw new Error(`icon.svg has no element with id "${id}"`)
  return match[0]
}

/** A .ico holding PNGs, which every current browser and Windows reads */
function ico(images: Buffer[]) {
  const header = Buffer.alloc(6 + 16 * images.length)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)
  let offset = header.length
  images.forEach((image, i) => {
    const size = image.readUInt32BE(16) // the PNG's width
    const entry = 6 + 16 * i
    header.writeUInt8(size >= 256 ? 0 : size, entry)
    header.writeUInt8(size >= 256 ? 0 : size, entry + 1)
    header.writeUInt16LE(1, entry + 4)
    header.writeUInt16LE(32, entry + 6)
    header.writeUInt32LE(image.length, entry + 8)
    header.writeUInt32LE(offset, entry + 12)
    offset += image.length
  })
  return Buffer.concat([header, ...images])
}

const written: string[] = []
async function write(file: string, data: Buffer | string) {
  await mkdir(path.dirname(path.join(root, file)), { recursive: true })
  await writeFile(path.join(root, file), data)
  written.push(file)
}

// --- The Liquid Glass icon -----------------------------------------------------
// An Icon Composer document with the stars and the cursor as two glass layers on
// the background gradient. macOS draws the glass, and the Dark, Clear and Tinted
// appearances, itself.

/** A layer: one element of icon.svg on its own, with its gradient, on the tile */
function layer(id: string, fill: string) {
  const star = element('star').match(/ d="([^"]+)"/)![1]
  const body = element(id).replace(
    /<use href="#star"/g, // Icon Composer's SVG support is limited, so draw each star in full
    `<path d="${star}"`
  )
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><defs>${element(fill)}</defs>${body}</svg>`
}

/** Icon Composer's colour format */
function colour(hex: string) {
  const channels = [1, 3, 5].map(i =>
    (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(5)
  )
  return `srgb:${channels.join(',')},1.00000`
}

function glass(name: string, shadow: string, shadowOpacity: number) {
  return {
    layers: [{ name, 'image-name': `${name}.svg`, glass: true }],
    lighting: 'individual',
    specular: true,
    'blur-material': 0,
    shadow: { kind: shadow, opacity: shadowOpacity },
    translucency: { enabled: false, value: 0 },
  }
}

const stops = [...element('background').matchAll(/stop-color="([^"]+)"/g)]
const top = stops[0]?.[1]
const bottom = stops.at(-1)?.[1]
if (!top || !bottom) throw new Error("icon.svg's background has no gradient")
const document = {
  fill: {
    'linear-gradient': [colour(top), colour(bottom)],
    orientation: { start: { x: 0.5, y: 0 }, stop: { x: 0.5, y: 1 } },
  },
  // Front to back
  groups: [glass('stars', 'neutral', 0.6), glass('cursor', 'layer-color', 0.8)],
  'supported-platforms': { squares: 'shared' },
}
const iconFile = path.join(work, 'AppIcon.icon')
await mkdir(path.join(iconFile, 'Assets'), { recursive: true })
await writeFile(path.join(iconFile, 'icon.json'), JSON.stringify(document))
await writeFile(
  path.join(iconFile, 'Assets/stars.svg'),
  layer('stars', 'star-fill')
)
await writeFile(
  path.join(iconFile, 'Assets/cursor.svg'),
  layer('cursor', 'cursor-fill')
)

// --- src-tauri/icons -------------------------------------------------------------

// The parts of tauri.conf.json this reads
interface TauriConfig {
  bundle: { icon: string[]; macOS: { minimumSystemVersion: string } }
}
const config = JSON.parse(
  await readFile(path.join(root, 'src-tauri/tauri.conf.json'), 'utf8')
) as TauriConfig
const tauriOut = path.join(work, 'tauri')
await $`bunx tauri icon ${path.join(icons, 'icon.svg')} --output ${tauriOut}`
  .cwd(root)
  .quiet()

for (const listed of config.bundle.icon) {
  const file = path.join('src-tauri', listed)
  if (path.extname(listed) === '.car') {
    // The minimum is the app's, so the file also holds the flattened icon
    // macOS 12-15 show.
    const minimum = config.bundle.macOS.minimumSystemVersion
    const out = path.join(work, 'car')
    await mkdir(out)
    await $`xcrun actool ${iconFile} --compile ${out} --platform macosx --target-device mac --minimum-deployment-target ${minimum} --app-icon AppIcon --include-all-app-icons --output-partial-info-plist ${path.join(work, 'partial.plist')} --errors --warnings`.quiet()
    await write(file, await readFile(path.join(out, 'Assets.car')))
  } else {
    await write(
      file,
      await readFile(path.join(tauriOut, path.basename(listed)))
    )
  }
}

// --- website -------------------------------------------------------------------

await write('website/public/favicon.png', png(tile, 32))
await write(
  'website/public/favicon.ico',
  ico([16, 32, 48].map(size => png(tile, size)))
)
await write('website/public/apple-touch-icon.png', png(tile, 180))

const display = path.join(icons, 'icon-display.png')
const websiteIcon = path.join(work, 'icon.png')
await $`sips --resampleHeightWidthMax 512 ${display} --out ${websiteIcon}`.quiet()
await write('website/src/assets/icon.png', await readFile(websiteIcon))

// --- The preview -----------------------------------------------------------------

const appearances = [
  'Default',
  'Dark',
  'ClearLight',
  'ClearDark',
  'TintedLight',
  'TintedDark',
]
const xcode = (await $`xcode-select --print-path`.text()).trim()
const ictool = path.join(
  xcode,
  '../Applications/Icon Composer.app/Contents/Executables/ictool'
)
for (const appearance of appearances) {
  await $`${ictool} ${iconFile} --export-image --output-file ${path.join(work, `glass-${appearance}.png`)} --platform macOS --rendition ${appearance} --width 256 --height 256 --scale 1`.quiet()
}

const image = (src: string, size: number, label: string, pixelated = false) =>
  `<figure><img src="${src}" width="${size}" height="${size}"${pixelated ? ' class="pixelated"' : ''}><figcaption>${label}</figcaption></figure>`
const at = (file: string) => `file://${path.join(root, file)}`
const sections: [string, string[]][] = [
  [
    'Canonical: icons/icon.svg and icons/icon-display.png',
    [
      image(at('icons/icon.svg'), 400, 'icon.svg'),
      image(at('icons/icon-display.png'), 400, 'icon-display.png'),
    ],
  ],
  [
    'macOS 26+: the Liquid Glass icon in each appearance (Assets.car)',
    appearances.map(a => image(`glass-${a}.png`, 160, a)),
  ],
  [
    'App icon files, at their real size',
    [
      ...config.bundle.icon
        .filter(f => f.endsWith('.png') || f.endsWith('.ico'))
        .map(f =>
          image(
            at(`src-tauri/${f}`),
            f.includes('@2x') ? 128 : Number(f.match(/(\d+)x/)?.[1] ?? 32),
            path.basename(f)
          )
        ),
      image(at('src-tauri/icons/32x32.png'), 128, '32x32.png, 4×', true),
    ],
  ],
  [
    'Website, at their real size',
    [
      image(
        at('website/src/assets/icon.png'),
        256,
        'src/assets/icon.png (shown at 256)'
      ),
      image(
        at('website/public/apple-touch-icon.png'),
        180,
        'apple-touch-icon.png'
      ),
      image(at('website/public/favicon.png'), 32, 'favicon.png'),
      image(at('website/public/favicon.ico'), 16, 'favicon.ico (16)'),
      image(at('website/public/favicon.png'), 128, 'favicon.png, 4×', true),
    ],
  ],
]
const preview = path.join(work, 'preview.html')
await writeFile(
  preview,
  `<!doctype html><meta charset="utf-8"><title>Icons</title>
<style>
  body { margin: 0; font: 14px -apple-system, system-ui, sans-serif; }
  .theme { padding: 8px 32px 32px; }
  .light { background: #f2f2f4; color: #222; } .dark { background: #1e1f24; color: #ddd; }
  .row { display: flex; flex-wrap: wrap; gap: 28px; align-items: end; }
  figure { margin: 0; display: grid; justify-items: center; gap: 6px; }
  figcaption { font-size: 12px; opacity: 0.7; }
  .pixelated { image-rendering: pixelated; }
</style>
${['light', 'dark']
  .map(
    theme =>
      `<div class="theme ${theme}">${sections.map(([title, items]) => `<h3>${title}</h3><div class="row">${items.join('')}</div>`).join('')}</div>`
  )
  .join('')}`
)

console.log(`Wrote:\n${written.map(f => `  ${f}`).join('\n')}`)
console.log(`\nCheck them: file://${preview}`)
