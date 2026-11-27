import { defineConfig } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'
import { visualizer } from 'rollup-plugin-visualizer'
import path from 'path'

const host = process.env.TAURI_DEV_HOST

// https://vitejs.dev/config/
export default defineConfig(async () => ({
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset({ target: '19' })] }),
    tailwindcss(),
    visualizer({
      template: 'treemap', // or 'sunburst'
      open: true,
      filename: 'bundle-stats.html',
      gzipSize: true,
      brotliSize: true,
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },

  // harper.js finds its WebAssembly with `new URL(…, import.meta.url)`, which
  // breaks if Vite pre-bundles it into `.vite/deps`
  optimizeDeps: {
    exclude: ['harper.js'],
  },
  // Harper's worker imports harper.js, which needs `import.meta.url`, so it's
  // built as a module
  worker: {
    format: 'es' as const,
  },

  // Build optimizations
  build: {
    sourcemap: false, // Disable source maps in production
    minify: 'terser', // Needs `terser` as a direct devDependency: it's optional in Vite
    terserOptions: {
      compress: {
        drop_console: true, // Remove console logs in production
        drop_debugger: true, // Remove debugger statements
      },
    },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available. `tauri:dev`
  // sets it per dev slot (scripts/dev-slot.ts), so each worktree gets its own
  server: {
    port: Number(process.env.ASTRO_EDITOR_DEV_PORT ?? 1420),
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: 'ws',
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell vite to ignore watching `src-tauri`, the website and test data
      ignored: [
        '**/src-tauri/**',
        '**/test/**',
        '**/test-data/**',
        '**/test-projects/**',
        '**/temp-dummy-astro-project/**',
        '**/temp-test-projects/**',
        '**/website/**',
      ],
    },
  },
}))
