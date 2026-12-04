// @ts-check
import { defineConfig } from 'astro/config'
import starlight from '@astrojs/starlight'

export default defineConfig({
  site: 'https://tideline.example.com',
  integrations: [
    starlight({
      title: 'Tideline',
      description: 'Tide times for UK harbours, in your terminal.',
      social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/example/tideline' }],
      // English at the site's root, French under /fr/. Pages without a French
      // version fall back to the English one
      defaultLocale: 'root',
      locales: {
        root: { label: 'English', lang: 'en' },
        fr: { label: 'Français', lang: 'fr' },
      },
      sidebar: [
        {
          label: 'Getting started',
          translations: { fr: 'Pour commencer' },
          items: [{ autogenerate: { directory: 'getting-started' } }],
        },
        {
          label: 'Guides',
          translations: { fr: 'Guides' },
          items: [{ autogenerate: { directory: 'guides' } }],
        },
        {
          label: 'Reference',
          translations: { fr: 'Référence' },
          items: [{ autogenerate: { directory: 'reference' } }],
        },
        { label: 'Blog', link: '/blog/', translations: { fr: 'Blog' } },
      ],
    }),
  ],
})
