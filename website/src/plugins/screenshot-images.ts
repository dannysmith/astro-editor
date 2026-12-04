/**
 * Sätteri plugin: a Markdown image alone on its line, whose file is named
 * `*.screenshot.png` (or `.jpg`, `.jpeg`), becomes the `Screenshot` component.
 *
 *     ![Alt text](../../assets/git-tab.screenshot.png 'Optional caption')
 *
 * If `git-tab.screenshot.dark.png` is beside it, it's passed as the dark
 * version. Only relative paths in MDX are rewritten; inline and linked images
 * are left alone. The images are imported, so Astro optimises them as it would
 * any other.
 */
import { existsSync } from 'node:fs'
import { defineMdastPlugin } from 'satteri'

const SCREENSHOT = /\.screenshot\.(png|jpe?g)$/i
const COMPONENT = '__Screenshot'

const attribute = (name: string, value: string) => ({
  type: 'mdxJsxAttribute' as const,
  name,
  value,
})
/** An attribute whose value is a JavaScript name, as in `src={name}` */
const reference = (name: string, value: string) => ({
  type: 'mdxJsxAttribute' as const,
  name,
  value: { type: 'mdxJsxAttributeValueExpression' as const, value },
})

/** The import specifier for an image URL, or undefined if it isn't a relative path */
function relativePath(url: string) {
  if (URL.canParse(url) || /^[/@~#]/.test(url)) return undefined
  const path = decodeURI(url)
  return path.startsWith('.') ? path : `./${path}`
}

/** A factory, so each document counts its own imports */
export function screenshotImages() {
  let count = 0
  return defineMdastPlugin({
    name: 'screenshot-images',
    paragraph(node, ctx) {
      if (ctx.sourceFormat !== 'mdx' || !ctx.fileURL) return
      const [image, ...others] = node.children
      if (others.length || image?.type !== 'image') return
      const light = relativePath(image.url)
      if (!light || !SCREENSHOT.test(light)) return

      const name = `__screenshot${count}`
      const imports = [
        // Once per document, however many screenshots it has
        ...(count === 0
          ? [`import ${COMPONENT} from '@components/Screenshot.astro'`]
          : []),
        `import ${name} from ${JSON.stringify(light)}`,
      ]
      const attributes = [
        reference('src', name),
        attribute('alt', image.alt ?? ''),
      ]
      const dark = light.replace(SCREENSHOT, '.screenshot.dark.$1')
      if (existsSync(new URL(dark, ctx.fileURL))) {
        imports.push(`import ${name}Dark from ${JSON.stringify(dark)}`)
        attributes.push(reference('darkSrc', `${name}Dark`))
      }
      if (image.title) attributes.push(attribute('caption', image.title))
      count++

      ctx.insertBefore(node, { type: 'mdxjsEsm', value: imports.join('\n') })
      return {
        type: 'mdxJsxFlowElement',
        name: COMPONENT,
        attributes,
        children: [],
      }
    },
  })
}
