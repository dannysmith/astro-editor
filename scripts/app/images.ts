// Turns the app's webview snapshots into the website's images: the window in a
// native macOS frame, or a crop on a mat, and contact sheets of a run's shots.
import { PNG } from 'pngjs'
import type { Shot, Theme } from './shot-list'

// The native macOS window frame at 2x, measured from real window captures. The
// soft shadow is a rounded rectangle inset 8px and moved 8px down; `SOFT_SHADOW`
// is its alpha at each pixel outside that rectangle, and `CONTACT_SHADOW` the
// darker line right against the window.
const MARGIN = { left: 46, right: 46, top: 38, bottom: 54 }
const CORNER_RADIUS = 20
const SOFT_SHADOW = [
  44, 42, 40, 39, 38, 36, 34, 33, 31, 29, 28, 26, 25, 23, 22, 20, 19, 17, 16,
  15, 14, 12, 11, 10, 9, 8, 8, 7, 6, 5, 5, 4, 4, 3, 3, 3, 2, 2, 2, 1, 1, 1, 1,
  1, 1, 1,
]
const CONTACT_SHADOW = [71, 29, 6]

/** Signed distance from a point to a rounded rectangle: negative inside. */
function roundedRectDistance(
  x: number,
  y: number,
  rect: { left: number; top: number; right: number; bottom: number },
  radius: number
) {
  const dx =
    Math.abs(x - (rect.left + rect.right) / 2) -
    (rect.right - rect.left) / 2 +
    radius
  const dy =
    Math.abs(y - (rect.top + rect.bottom) / 2) -
    (rect.bottom - rect.top) / 2 +
    radius
  return (
    Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) +
    Math.min(Math.max(dx, dy), 0) -
    radius
  )
}

// The mat a cropped shot sits on, measured at 2x. Window shots have a shadow,
// so the mat sets the two apart. Its colours are translucent, to suit whatever
// background the page has: a darkening in light, a lightening in dark.
const MAT_WIDTH = 28
const MAT_RADIUS = 36
const CROP_RADIUS = 16
const LINE_WIDTH = 2
const MAT: Record<Theme, { grey: number; fill: number; line: number }> = {
  light: { grey: 16, fill: 0.055, line: 0.1 },
  dark: { grey: 255, fill: 0.09, line: 0.17 },
}

/** How much of the pixel at a signed distance from a shape's edge is inside it */
const coverageAt = (distance: number) =>
  Math.min(Math.max(0.5 - distance, 0), 1)

/**
 * Mounts a cropped shot on a rounded, translucent mat for its theme, with a
 * hairline round the mat and the shot. Returns a PNG with transparent corners.
 */
export function frameCrop(crop: Buffer, theme: Theme): Buffer {
  const source = PNG.sync.read(crop)
  const width = source.width + MAT_WIDTH * 2
  const height = source.height + MAT_WIDTH * 2
  const out = new PNG({ width, height })
  const mat = { left: 0, top: 0, right: width, bottom: height }
  const shot = {
    left: MAT_WIDTH,
    top: MAT_WIDTH,
    right: width - MAT_WIDTH,
    bottom: height - MAT_WIDTH,
  }
  const { grey, fill, line } = MAT[theme]

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const toMat = roundedRectDistance(x + 0.5, y + 0.5, mat, MAT_RADIUS)
      const toShot = roundedRectDistance(x + 0.5, y + 0.5, shot, CROP_RADIUS)
      const inShot = coverageAt(toShot)
      // Along the mat's inner edge, and just outside the shot
      const onLine =
        coverageAt(-toMat - LINE_WIDTH) +
        (coverageAt(toShot - LINE_WIDTH) - inShot)
      const lineAlpha = line * Math.min(onLine, 1)
      const matAlpha = (lineAlpha + fill * (1 - lineAlpha)) * coverageAt(toMat)

      const from = ((y - MAT_WIDTH) * source.width + (x - MAT_WIDTH)) * 4
      const shotAlpha = inShot && (source.data[from + 3]! / 255) * inShot
      const alpha = shotAlpha + matAlpha * (1 - shotAlpha)
      if (!alpha) continue

      const to = (y * width + x) * 4
      for (let channel = 0; channel < 3; channel++) {
        const shotColour = shotAlpha ? source.data[from + channel]! : 0
        out.data[to + channel] = Math.round(
          (shotColour * shotAlpha + grey * matAlpha * (1 - shotAlpha)) / alpha
        )
      }
      out.data[to + 3] = Math.round(alpha * 255)
    }
  }
  return PNG.sync.write(out)
}

/** Cuts a logical-pixel rectangle out of a 2x snapshot. */
export function cropSnapshot(
  snapshot: Buffer,
  [x, y, width, height]: NonNullable<Shot['crop']>
): Buffer {
  const source = PNG.sync.read(snapshot)
  const out = new PNG({ width: width * 2, height: height * 2 })
  PNG.bitblt(source, out, x * 2, y * 2, width * 2, height * 2, 0, 0)
  return PNG.sync.write(out)
}

/**
 * Gives a window snapshot the rounded corners and shadow of a native capture,
 * since the webview snapshot has neither. Returns a PNG with transparent margins.
 */
export function frameWindow(snapshot: Buffer): Buffer {
  const source = PNG.sync.read(snapshot)
  const width = source.width + MARGIN.left + MARGIN.right
  const height = source.height + MARGIN.top + MARGIN.bottom
  const out = new PNG({ width, height })
  const window = {
    left: MARGIN.left,
    top: MARGIN.top,
    right: MARGIN.left + source.width,
    bottom: MARGIN.top + source.height,
  }
  const shadowRect = {
    left: window.left + 8,
    top: window.top + 16,
    right: window.right - 8,
    bottom: window.bottom,
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const toWindow = roundedRectDistance(
        x + 0.5,
        y + 0.5,
        window,
        CORNER_RADIUS
      )
      const toShadow = roundedRectDistance(
        x + 0.5,
        y + 0.5,
        shadowRect,
        CORNER_RADIUS - 8
      )
      const coverage = Math.min(Math.max(0.5 - toWindow, 0), 1)
      const soft = (SOFT_SHADOW[Math.max(0, Math.floor(toShadow))] ?? 0) / 255
      const contact =
        toWindow > 0 ? (CONTACT_SHADOW[Math.floor(toWindow)] ?? 0) / 255 : 0
      const shadow = 1 - (1 - soft) * (1 - contact)
      const alpha = coverage + shadow * (1 - coverage)

      const to = (y * width + x) * 4
      if (coverage > 0) {
        const from = ((y - MARGIN.top) * source.width + (x - MARGIN.left)) * 4
        // The shadow under an edge pixel is black, so only the window adds colour
        for (let channel = 0; channel < 3; channel++) {
          out.data[to + channel] = Math.round(
            (source.data[from + channel]! * coverage) / alpha
          )
        }
      }
      out.data[to + 3] = Math.round(alpha * 255)
    }
  }
  return PNG.sync.write(out)
}

// A 5×7 bitmap font for the contact sheet's labels: each character's seven
// rows, top to bottom, five bits each. Letters are capitals only.
const FONT: Record<string, number[]> = {
  A: [14, 17, 17, 17, 31, 17, 17],
  B: [30, 17, 17, 30, 17, 17, 30],
  C: [14, 17, 16, 16, 16, 17, 14],
  D: [28, 18, 17, 17, 17, 18, 28],
  E: [31, 16, 16, 30, 16, 16, 31],
  F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 15],
  H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14],
  J: [7, 2, 2, 2, 2, 18, 12],
  K: [17, 18, 20, 24, 20, 18, 17],
  L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17],
  N: [17, 17, 25, 21, 19, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13],
  R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30],
  T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4],
  W: [17, 17, 17, 21, 21, 21, 10],
  X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 17, 10, 4, 4, 4],
  Z: [31, 1, 2, 4, 8, 16, 31],
  '0': [14, 17, 19, 21, 25, 17, 14],
  '1': [4, 12, 4, 4, 4, 4, 14],
  '2': [14, 17, 1, 2, 4, 8, 31],
  '3': [31, 2, 4, 2, 1, 17, 14],
  '4': [2, 6, 10, 18, 31, 2, 2],
  '5': [31, 16, 30, 1, 1, 17, 14],
  '6': [6, 8, 16, 30, 17, 17, 14],
  '7': [31, 1, 2, 4, 8, 8, 8],
  '8': [14, 17, 17, 14, 17, 17, 14],
  '9': [14, 17, 17, 15, 1, 2, 12],
  '-': [0, 0, 0, 31, 0, 0, 0],
  '.': [0, 0, 0, 0, 0, 12, 12],
}
const LABEL_SCALE = 4
const LABEL_HEIGHT = 7 * LABEL_SCALE
const SHEET_BACKGROUND = [212, 212, 212] as const
const SHEET_PADDING = 40
const SHEET_GAP = 24

/** Writes `text` in dark grey with its top-left corner at (x, y). */
function drawLabel(png: PNG, text: string, x: number, y: number) {
  let left = x
  for (const char of text.toUpperCase()) {
    const rows = FONT[char]
    if (rows) {
      rows.forEach((bits, row) => {
        for (let col = 0; col < 5; col++) {
          if (!(bits & (16 >> col))) continue
          for (let dy = 0; dy < LABEL_SCALE; dy++) {
            for (let dx = 0; dx < LABEL_SCALE; dx++) {
              const px = left + col * LABEL_SCALE + dx
              const py = y + row * LABEL_SCALE + dy
              const i = (py * png.width + px) * 4
              png.data[i] = png.data[i + 1] = png.data[i + 2] = 40
            }
          }
        }
      })
    }
    left += 6 * LABEL_SCALE
  }
}

/**
 * Shrinks an image by a whole number, averaging each square of pixels, and
 * lays it on the sheet's background so transparent edges (a frame's shadow)
 * come out as they'd look on a page.
 */
export function shrinkOntoSheet(source: PNG, factor: number): PNG {
  const width = Math.floor(source.width / factor)
  const height = Math.floor(source.height / factor)
  const out = new PNG({ width, height })
  const area = factor * factor
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let dy = 0; dy < factor; dy++) {
        let i = ((y * factor + dy) * source.width + x * factor) * 4
        for (let dx = 0; dx < factor; dx++, i += 4) {
          const alpha = source.data[i + 3]! / 255
          r += source.data[i]! * alpha
          g += source.data[i + 1]! * alpha
          b += source.data[i + 2]! * alpha
          a += alpha
        }
      }
      const cover = a / area
      const o = (y * width + x) * 4
      out.data[o] = Math.round(r / area + SHEET_BACKGROUND[0] * (1 - cover))
      out.data[o + 1] = Math.round(g / area + SHEET_BACKGROUND[1] * (1 - cover))
      out.data[o + 2] = Math.round(b / area + SHEET_BACKGROUND[2] * (1 - cover))
      out.data[o + 3] = 255
    }
  }
  return out
}

export interface ContactSheetRow {
  label: string
  /** PNGs, laid side by side */
  images: Buffer[]
}

/**
 * Lays shots out for checking a run at a glance: a row for each shot, its name
 * above its images (light, then dark), each shrunk by `factor`. Starts another
 * sheet rather than let one grow past `maxHeight`, which image viewers struggle
 * with. Returns the sheets as PNGs.
 */
export function contactSheets(
  rows: ContactSheetRow[],
  { factor = 3, maxHeight = 16000 } = {}
): Buffer[] {
  const laidOut = rows.map(row => ({
    label: row.label,
    images: row.images.map(image =>
      shrinkOntoSheet(PNG.sync.read(image), factor)
    ),
  }))
  const rowHeight = (row: (typeof laidOut)[number]) =>
    LABEL_HEIGHT + 12 + Math.max(...row.images.map(image => image.height))
  const rowWidth = (row: (typeof laidOut)[number]) =>
    row.images.reduce((sum, image) => sum + image.width, 0) +
    SHEET_GAP * (row.images.length - 1)

  // Group rows into sheets, each as tall as its rows allow
  const sheets: (typeof laidOut)[] = [[]]
  let height = SHEET_PADDING
  for (const row of laidOut) {
    const extra = rowHeight(row) + SHEET_GAP
    if (sheets.at(-1)!.length && height + extra > maxHeight) {
      sheets.push([])
      height = SHEET_PADDING
    }
    sheets.at(-1)!.push(row)
    height += extra
  }

  return sheets.map(sheetRows => {
    const width = Math.max(...sheetRows.map(rowWidth)) + SHEET_PADDING * 2
    const height =
      sheetRows.reduce((sum, row) => sum + rowHeight(row) + SHEET_GAP, 0) +
      SHEET_PADDING * 2 -
      SHEET_GAP
    const sheet = new PNG({ width, height })
    for (let i = 0; i < sheet.data.length; i += 4) {
      sheet.data[i] = SHEET_BACKGROUND[0]
      sheet.data[i + 1] = SHEET_BACKGROUND[1]
      sheet.data[i + 2] = SHEET_BACKGROUND[2]
      sheet.data[i + 3] = 255
    }
    let y = SHEET_PADDING
    for (const row of sheetRows) {
      drawLabel(sheet, row.label, SHEET_PADDING, y)
      let x = SHEET_PADDING
      for (const image of row.images) {
        PNG.bitblt(
          image,
          sheet,
          0,
          0,
          image.width,
          image.height,
          x,
          y + LABEL_HEIGHT + 12
        )
        x += image.width + SHEET_GAP
      }
      y += rowHeight(row) + SHEET_GAP
    }
    return PNG.sync.write(sheet)
  })
}
