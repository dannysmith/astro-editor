// @ts-check
import { satteri } from '@astrojs/markdown-satteri'
import { defineConfig } from 'astro/config'
import starlight from '@astrojs/starlight'
import starlightThemeFlexoki from 'starlight-theme-flexoki'
import starlightLlmsTxt from 'starlight-llms-txt'
import starlightKbd from 'starlight-kbd'
import AutoImport from 'astro-auto-import'
import starlightPageActions from 'starlight-page-actions'
import { BLUESKY_URL } from './src/consts.ts'
import { screenshotImages } from './src/plugins/screenshot-images.ts'

const OG_IMAGE = 'https://astroeditor.danny.is/og-image.png'

// https://astro.build/config
export default defineConfig({
  site: 'https://astroeditor.danny.is',
  // Astro 7's default ('jsx') drops whitespace between inline elements on
  // separate lines, which runs words together in our components and plugins.
  compressHTML: true,
  markdown: {
    processor: satteri({ mdastPlugins: [screenshotImages] }),
  },
  redirects: {
    '/reference/overrides': '/reference/settings/',
    '/editor/copyedit-modes': '/editor/copyediting/',
  },
  integrations: [
    starlight({
      plugins: [
        starlightThemeFlexoki({ accentColor: 'blue' }),
        starlightLlmsTxt({
          // Screenshots appear once: not the zoomed copy or the dark one
          customSelectors: { all: ['dialog', '.screenshot-dark'] },
        }),
        starlightKbd({
          types: [
            { id: 'mac', label: 'macOS', detector: 'apple', default: true },
            { id: 'windows', label: 'Windows', detector: 'windows' },
            { id: 'linux', label: 'Linux', detector: 'linux' },
          ],
        }),
        starlightPageActions({
          baseUrl: 'https://astroeditor.danny.is/',
          actions: {
            chatgpt: false,
          },
        }),
      ],
      title: 'Astro Editor',
      description: 'Schema-aware markdown editor for Astro content collections',
      customCss: ['./src/styles/custom.css'],
      components: {
        Footer: './src/components/Footer.astro',
      },
      logo: {
        src: './src/assets/icon.png',
        alt: 'Astro Editor Logo',
      },
      favicon: '/favicon.png',
      social: [
        {
          icon: 'github',
          label: 'GitHub',
          href: 'https://github.com/dannysmith/astro-editor',
        },
        {
          icon: 'blueSky',
          label: 'Bluesky',
          href: BLUESKY_URL,
        },
      ],
      head: [
        { tag: 'meta', attrs: { property: 'og:type', content: 'website' } },
        {
          tag: 'meta',
          attrs: { property: 'og:site_name', content: 'Astro Editor' },
        },
        {
          tag: 'meta',
          attrs: { property: 'og:image', content: OG_IMAGE },
        },
        {
          tag: 'meta',
          attrs: { name: 'twitter:card', content: 'summary_large_image' },
        },
        {
          tag: 'meta',
          attrs: { name: 'twitter:image', content: OG_IMAGE },
        },
        {
          tag: 'script',
          attrs: {
            async: true,
            src: 'https://scripts.simpleanalyticscdn.com/latest.js',
          },
        },
      ],
      sidebar: [
        {
          label: 'Getting Started',
          items: [
            { slug: 'getting-started' },
            { slug: 'getting-started/installation' },
            { slug: 'getting-started/philosophy' },
            { slug: 'getting-started/introduction' },
          ],
        },
        {
          label: 'The Editor',
          items: [
            { slug: 'editor/overview' },
            { slug: 'editor/markdown-formatting' },
            { slug: 'editor/links' },
            { slug: 'editor/images-and-files' },
            { slug: 'editor/mdx-components' },
            { slug: 'editor/focus-and-typewriter' },
            { slug: 'editor/copyediting' },
          ],
        },
        {
          label: 'File Management',
          items: [
            { slug: 'file-management/overview' },
            { slug: 'file-management/templates' },
            { slug: 'file-management/drafts-filtering-and-sorting' },
            { slug: 'file-management/ide-integration' },
          ],
        },
        {
          label: 'Frontmatter & Schemas',
          items: [
            { slug: 'frontmatter/overview' },
            { slug: 'frontmatter/field-types' },
            { slug: 'frontmatter/special-fields' },
          ],
        },
        { slug: 'git', badge: { text: 'Experimental', variant: 'caution' } },
        { slug: 'project-settings' },
        { slug: 'preferences' },
        {
          label: 'Reference',
          collapsed: true,
          items: [
            { slug: 'reference/keyboard-shortcuts' },
            { slug: 'reference/commands' },
            { slug: 'reference/settings' },
            { slug: 'reference/project-settings-file' },
            { slug: 'reference/url-scheme' },
            { slug: 'reference/advanced-preferences' },
            { slug: 'reference/yaml' },
            {
              slug: 'reference/git',
              badge: { text: 'Experimental', variant: 'caution' },
            },
            { slug: 'reference/troubleshooting' },
          ],
        },
        {
          label: 'Releases',
          link: '/releases/',
        },
      ],
    }),
    // Auto-import commonly used components into all MDX files so they don't
    // need importing by hand. Keep this list in sync with website/AGENTS.md.
    AutoImport({
      imports: [
        './src/components/AEDemo.astro',
        {
          'starlight-kbd/components': ['Kbd'],
          '@astrojs/starlight/components': [
            'LinkCard',
            'Aside',
            'FileTree',
            'LinkButton',
            'Steps',
            'Tabs',
            'TabItem',
          ],
        },
      ],
    }),
  ],
})
