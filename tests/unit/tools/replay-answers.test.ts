// `npm run corpus:replay`, run the way a person runs it: node on the script, as its own process, on the
// fixture dump the label server reads. A test that imported its modules here would pass through
// vitest's transform and miss the way it stopped starting under node before (an extensionless import
// node cannot find, an enum node's type stripping refuses), so the process is the thing under test.
// Two runs side by side are what "stable" means for the dump: every line sorted, and the two tables
// meant for comparing commits equal byte for byte. The recorded season itself stays out of git.
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const FIXTURE = fileURLToPath(new URL('fixtures/answers.jsonl', import.meta.url))
const FILES = ['all', 'noversion', 'episodes'] as const

type Run = { stdout: string, files: Record<(typeof FILES)[number], string> }

let work: string
let runs: [Run, Run]

const invoke = (...args: string[]) => promisify(execFile)(process.execPath, ['scripts/replay-answers.mjs', '--file', FIXTURE, ...args], { cwd: ROOT })

const replay = async (name: string, ...args: string[]): Promise<Run> => {
  const dir = join(work, name)
  const { stdout } = await invoke('--dump', dir, ...args)
  return { stdout, files: Object.fromEntries(FILES.map(file => [file, readFileSync(join(dir, `${file}.jsonl`), 'utf8')])) as Run['files'] }
}

const linesOf = (text: string) => text.slice(0, -1).split('\n')

beforeAll(async () => {
  work = mkdtempSync(join(tmpdir(), 'stub-replay-'))
  runs = await Promise.all([replay('a'), replay('b')])
})

afterAll(() => {
  if (work) rmSync(work, { recursive: true, force: true })
})

describe('corpus:replay', () => {
  test('a limit of one reads just the origin, with no blank line in the empty episode dump', async () => {
    const { stdout, files } = await replay('one', '--limit', '1')
    expect(stdout).toContain('first pass: 1 rows in')
    expect(files.episodes).toBe('')
  })

  test.each([['--dump'], ['--limit', 'many']])('an invalid %s fails before replaying the season', async (...args) => {
    await expect(invoke(...args)).rejects.toMatchObject({ stderr: expect.stringContaining(args[0]!), stdout: '' })
  })

  test('a second ingest of the same rows writes nothing, and the merge ends on a pass that changes nothing', () => {
    const [{ stdout }] = runs
    expect(stdout).toMatch(/second pass: 6 rows in, \d+ ms\n {2}written: nothing\n/)
    const passes = [...stdout.matchAll(/merge pass (\d+): \d+ iterations, (\d+) changes/g)].map(([, pass, changes]) => [Number(pass), Number(changes)])
    expect(passes.length).toBeGreaterThan(1)
    expect(passes[0]?.[1], 'the first pass merges the fixture').toBeGreaterThan(0)
    expect(passes.at(-1)?.[1]).toBe(0)
  })

  test('every file is sorted, one table row per line', () => {
    for (const { files } of runs) {
      for (const file of FILES) {
        const text = files[file]
        expect(text.endsWith('\n'), file).toBe(true)
        const lines = linesOf(text)
        expect(lines, file).toEqual([...lines].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)))
        for (const line of lines) expect(line, file).toMatch(/^[A-Za-z_.]+ \{.*\}$/)
      }
    }
  })

  test('two runs write the same noversion and episodes bytes', () => {
    const [a, b] = runs
    expect(b.files.noversion).toBe(a.files.noversion)
    expect(b.files.episodes).toBe(a.files.episodes)
    expect(linesOf(b.files.all).length).toBe(linesOf(a.files.all).length)
  })

  test('noversion drops the writer\'s stamp and Answer.at, which all keeps', () => {
    const [{ files }] = runs
    expect(files.all).toContain('"version":')
    expect(files.noversion).not.toContain('"version":')
    expect(linesOf(files.all).filter(line => line.startsWith('Answer ')).every(line => line.includes('"at":'))).toBe(true)
    expect(linesOf(files.noversion).filter(line => line.startsWith('Answer ')).some(line => line.includes('"at":'))).toBe(false)
  })

  test('the dump holds what the merge made: the two members in one cluster, and its episode slot', () => {
    const [{ files }] = runs
    const noversion = linesOf(files.noversion)
    expect(noversion).toContain('MEMBER_OF {"_from":"anilist:1","_to":"cl:anilist:1","by":"plugin:aggregate","via":"same-as"}')
    expect(noversion).toContain('MEMBER_OF {"_from":"kitsu:2","_to":"cl:anilist:1","by":"plugin:aggregate","via":"same-as"}')
    const episodes = linesOf(files.episodes)
    expect(episodes.map(line => line.slice(0, line.indexOf(' ')))).toEqual(['Cluster.episodes', 'Cluster.episodes', 'Cluster.episodes', 'FILLS', 'Slot'])
    expect(episodes.find(line => line.startsWith('Slot '))).toContain('"clusterId":"cl:anilist:1","number":1')
  })
})
