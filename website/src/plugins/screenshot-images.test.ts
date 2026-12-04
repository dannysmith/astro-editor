import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { pathToFileURL } from 'node:url'
import { mdxToJs } from 'satteri'
import { screenshotImages } from './screenshot-images.ts'

// A page beside one screenshot with a dark version, and one without
const folder = mkdtempSync(path.join(tmpdir(), 'screenshot-images-'))
for (const file of [
  'pair.screenshot.png',
  'pair.screenshot.dark.png',
  'one.screenshot.jpg',
]) {
  writeFileSync(path.join(folder, file), '')
}

const compile = (source: string) =>
  mdxToJs(source, {
    mdastPlugins: [screenshotImages],
    fileURL: pathToFileURL(path.join(folder, 'page.mdx')),
  }).code

const count = (text: string, part: string) => text.split(part).length - 1

describe('screenshotImages', () => {
  it('passes the dark version and the caption when there are some', () => {
    const code = compile("![Alt](pair.screenshot.png 'Under it')")
    assert.match(code, /pair\.screenshot\.dark\.png/)
    assert.match(code, /darkSrc: __screenshot0Dark/)
    assert.match(code, /caption: "Under it"/)
  })

  it('leaves out what there is none of', () => {
    const code = compile('![Alt](./one.screenshot.jpg)')
    assert.match(code, /__Screenshot/)
    assert.doesNotMatch(code, /darkSrc|caption/)
  })

  it('imports the component once, including for one inside a list', () => {
    const code = compile(
      '![A](pair.screenshot.png)\n\n- Step\n\n  ![B](one.screenshot.jpg)'
    )
    assert.equal(count(code, 'import __Screenshot from'), 1)
    assert.match(code, /__screenshot1/)
  })

  for (const [what, source] of [
    ['an ordinary image', '![Alt](photo.png)'],
    ['an image inside a sentence', 'See ![Alt](pair.screenshot.png) here.'],
    ['a linked image', '[![Alt](pair.screenshot.png)](https://example.com)'],
    ['a remote image', '![Alt](https://example.com/a.screenshot.png)'],
    ['a public image', '![Alt](/a.screenshot.png)'],
  ]) {
    it(`leaves ${what} alone`, () => {
      assert.doesNotMatch(compile(source!), /__Screenshot/)
    })
  }
})
