import { readFileSync, writeFileSync } from 'node:fs'

import { compareVersions, packageIndexText, packageIndexWith, parsePackageIndex } from '@fkn/sign'

import { r2 } from './source-store.mjs'

const INDEX = 'public/stub/fkn-package.json'

/** An uncommitted website build sorts above the current npm package and below its next patch. */
export const siteVersion = (version, run) => {
  const match = /^(\d+\.\d+)\.(\d+)$/.exec(version)
  if (!match || !/^[1-9]\d*$/.test(run)) throw new Error('Expected an npm version and a workflow run number')
  return `${match[1]}.${Number(match[2]) + 1}-site.${run}`
}

/** For the serialized website job only. Read the signed bytes back before making them discoverable. */
export const publishSite = async (store, version, archive) => {
  if (!/^\d+\.\d+\.\d+-site\.\d+$/.test(version)) throw new Error('Expected a website version')
  const held = await store.get(INDEX)
  const previous = held === null ? null : parsePackageIndex(held.toString('utf8'))
  const latest = previous?.packages.stub?.latest
  if (latest && compareVersions(version, latest) <= 0) throw new Error(`Already serving ${latest}`)
  const filename = `stub-${version}.zip`
  const key = `public/stub/${filename}`
  const next = packageIndexWith(previous, {
    slot: 'stub', version, url: `/packages/${filename}`, size: archive.length, makeDefault: true,
  })
  const index = Buffer.from(packageIndexText(next))
  // A stopped run may have uploaded the archive before it could update the index.
  const existing = await store.get(key)
  if (existing === null) await store.put(key, archive)
  if (!(await store.get(key))?.equals(archive)) throw new Error(`Archive mismatch for ${version}`)
  await store.put(INDEX, index)
  if (!(await store.get(INDEX))?.equals(index)) throw new Error('Package index mismatch')
}

if (import.meta.main) {
  const manifest = JSON.parse(readFileSync('package.json', 'utf8'))
  const action = process.argv[2]
  if (action === 'prepare') {
    manifest.version = siteVersion(manifest.version, process.env.GITHUB_RUN_NUMBER)
    manifest.gitHead = process.env.GITHUB_SHA
    writeFileSync('package.json', JSON.stringify(manifest, null, 2) + '\n')
    console.log(`Building website package ${manifest.version}`)
  } else if (action === 'publish') {
    const store = r2(process.env)
    if (!store) throw new Error('Missing website storage configuration')
    await publishSite(store, manifest.version, readFileSync(process.argv[3]))
    console.log(`Published website package ${manifest.version}`)
  } else throw new Error('Expected prepare or publish')
}
