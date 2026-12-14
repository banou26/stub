import { defineConfig } from 'vite-plus'

/**
 * Measurements against the local corpus run separately from the unit and calibration suites.
 *
 *   ./node_modules/.bin/vitest run --config vitest.probe.config.ts \
 *     scripts/measure-justwatch-nf-seasons.probe.ts --disableConsoleIntercept --reporter=verbose
 *
 * The probe is named `.probe.ts` rather than `.test.ts` because vitest.calibration.config.ts includes
 * `scripts/**\/*.test.ts`, and a file dropped there under that name silently joins `npm run calibrate`.
 *
 * setupFiles is the same one the other two configs use: sacha ships no node entry, so seeding it there
 * is what keeps src/sources/utils.ts importable at all under node.
 */
export default defineConfig({
  test: {
    include: ['scripts/**/*.probe.ts'],
    environment: 'node',
    setupFiles: ['./vitest.setup.ts'],
    testTimeout: 3_600_000,
    hookTimeout: 3_600_000,
  },
})
