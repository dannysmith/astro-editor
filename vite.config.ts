import { defineConfig } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'
import { visualizer } from 'rollup-plugin-visualizer'
import path from 'path'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset({ target: '19' })] }),
    tailwindcss(),
    // Writes a treemap of the bundle to bundle-stats.html on every build
    visualizer({
      template: 'treemap',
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
    format: 'es',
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

  // Keeps Rust's errors on screen in `tauri dev`
  clearScreen: false,
  server: {
    // Tauri expects a fixed port, so fail if it's taken. `tauri:dev` sets it
    // per dev slot (scripts/lib/dev-slot.ts), so each worktree gets its own
    port: Number(process.env.ASTRO_EDITOR_DEV_PORT ?? 1420),
    strictPort: true,
    watch: {
      // Rust, the website and the test sites have their own tooling
      ignored: [
        '**/src-tauri/**',
        '**/test-data/**',
        '**/test-projects/**',
        '**/temp-test-projects/**',
        '**/website/**',
      ],
    },
  },
})
