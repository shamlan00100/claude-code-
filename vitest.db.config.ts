import { defineConfig } from 'vitest/config'

// Database tests: migrations, RLS and integrity rules against local Postgres.
// `npm run test:db` resets the database (scripts/db.sh reset) before running.
export default defineConfig({
  test: {
    include: ['tests/db/**/*.test.ts'],
    environment: 'node',
    globals: true,
    globalSetup: ['tests/db/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 20000,
  },
})
