import { configDefaults, defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'path'

// Tests run west of UTC, where `new Date('YYYY-MM-DD')` lands on the day
// before, and in US English, so dates mean the same on every machine and in CI.
// The test workers inherit these
process.env.TZ = 'America/New_York'
process.env.LC_ALL = 'en_US.UTF-8'

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    // Each test starts with its mocks' calls cleared and their implementations
    // back to the ones they were made with
    mockReset: true,
    // The website is a separate project with its own tests
    exclude: [...configDefaults.exclude, 'website/**'],
    coverage: {
      exclude: [
        'test-data/**',
        'test-projects/**',
        'temp-test-projects/**',
        'node_modules/**',
        'dist/**',
        'src-tauri/**',
        '**/*.config.{js,ts}',
        '**/test/**',
        '**/*.test.{js,ts,jsx,tsx}',
      ],
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
})
