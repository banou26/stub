#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const TSC = join(ROOT, 'node_modules', '.bin', 'tsc')
const entries = { 'plugin-sdk': 'plugin', 'plugin-utils': 'plugin-utils' }

/** Compile the public entries without the app's tsconfig, dependencies or generated types. */
export const buildPluginSdk = out => {
  const temp = mkdtempSync(join(tmpdir(), 'stub-sdk-'))
  try {
    execFileSync(TSC, [
      ...Object.keys(entries).map(name => `src/${name}.ts`),
      '--ignoreConfig', '--declaration', '--outDir', temp, '--strict', '--noResolve',
      '--target', 'ESNext', '--module', 'ESNext', '--moduleResolution', 'Bundler', '--skipLibCheck',
    ], { cwd: ROOT, stdio: 'inherit' })
    mkdirSync(out, { recursive: true })
    for (const [source, name] of Object.entries(entries)) {
      for (const ext of ['js', 'd.ts']) {
        const file = `${name}.${ext}`
        const code = readFileSync(join(temp, `${source}.${ext}`), 'utf8')
        if (!code.trim() || /^\s*import\b|^\s*export\b.*\bfrom\s*['"]|\b(?:require|import)\s*\(/m.test(code)) {
          throw new Error(`${file} must be a nonempty, self-contained module`)
        }
        writeFileSync(join(out, file), code)
      }
    }
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

if (import.meta.main) buildPluginSdk(join(ROOT, 'build'))
