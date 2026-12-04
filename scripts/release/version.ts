// Version helpers shared by prepare-release, prerelease and release.yml.
//
// `bun scripts/release/version.ts <version>` sets the app's version in every
// file that holds it. release.yml runs it for prereleases, which are never
// committed.
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { runScript } from '../lib/cli'
import { git } from '../lib/dev-slot'
import { root } from '../lib/files'

/** `1.2.3` → `1.2.4` */
export function bumpPatch(version: string): string {
  const [major, minor, patch] = version.split('.')
  return `${major}.${minor}.${Number(patch) + 1}`
}

/** Whether a version is a prerelease (`1.0.21-test.3`) */
export function isPrerelease(version: string): boolean {
  return version.includes('-')
}

/**
 * The Windows installer version for a prerelease: `1.0.21-test.3` →
 * `1.0.21.3`. WiX only accepts numeric `major.minor.patch.build` versions.
 */
export function wixVersion(version: string): string {
  const match = /^(\d+\.\d+\.\d+)-[a-z]+\.(\d+)$/.exec(version)
  if (!match) {
    throw new Error(`Can't make a Windows installer version from ${version}`)
  }
  return `${match[1]}.${match[2]}`
}

/**
 * The tag names on GitHub. Local tags can include ones that were never pushed,
 * which mustn't count as releases.
 */
export function remoteTags(): string[] {
  return git(root, 'ls-remote', '--tags', '--refs', 'origin')
    .split('\n')
    .map(line => line.split('refs/tags/')[1])
    .filter(tag => tag !== undefined)
}

/** The highest stable release tag (`v1.0.20`) among the repo's tag names */
export function latestStableTag(tags: string[]): string {
  const latest = tags
    .map(tag => /^v(\d+)\.(\d+)\.(\d+)$/.exec(tag))
    .filter(match => match !== null)
    .map(match => match.slice(1).map(Number) as [number, number, number])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])
    .at(-1)
  if (!latest) throw new Error('No stable release tags found')
  return `v${latest.join('.')}`
}

/**
 * The next prerelease version, from the repo's tag names: the patch after the
 * latest stable release, numbered after any prereleases of it already tagged.
 * Basing it on the next patch means the updater moves testers onto the next
 * stable release, since `1.0.21-test.3` sorts below `1.0.21`.
 */
export function nextPrereleaseVersion(tags: string[]): string {
  const base = bumpPatch(latestStableTag(tags).slice(1))
  const prefix = `v${base}-test.`
  const numbers = tags
    .filter(tag => tag.startsWith(prefix))
    .map(tag => Number(tag.slice(prefix.length)))
    .filter(Number.isInteger)

  return `${base}-test.${Math.max(0, ...numbers) + 1}`
}

// The parts of tauri.conf.json this changes
interface TauriConfig {
  version: string
  bundle: { windows?: { wix?: Record<string, unknown> } }
}

/**
 * Sets the version in `package.json`, `Cargo.toml` and `tauri.conf.json`, and
 * the Windows installer version for a prerelease. All three matter: the
 * bundles take theirs from `tauri.conf.json`, `get_app_version` from
 * `Cargo.toml`.
 */
export function setVersion(version: string) {
  const pkgPath = path.join(root, 'package.json')
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version: string }
  console.log(`📝 package.json: ${pkg.version} → ${version}`)
  pkg.version = version
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n')

  // The first `version = ` in Cargo.toml is the package's own
  const cargoPath = path.join(root, 'src-tauri/Cargo.toml')
  const cargoToml = readFileSync(cargoPath, 'utf8')
  const oldCargoVersion = /version = "([^"]*)"/.exec(cargoToml)?.[1]
  console.log(`📝 Cargo.toml: ${oldCargoVersion ?? 'unknown'} → ${version}`)
  writeFileSync(
    cargoPath,
    cargoToml.replace(/version = "[^"]*"/, `version = "${version}"`)
  )

  const tauriConfigPath = path.join(root, 'src-tauri/tauri.conf.json')
  const tauriConfig = JSON.parse(
    readFileSync(tauriConfigPath, 'utf8')
  ) as TauriConfig
  console.log(`📝 tauri.conf.json: ${tauriConfig.version} → ${version}`)
  tauriConfig.version = version
  if (isPrerelease(version)) {
    const wix = wixVersion(version)
    console.log(`📝 tauri.conf.json bundle.windows.wix.version: ${wix}`)
    tauriConfig.bundle.windows = {
      ...tauriConfig.bundle.windows,
      wix: { ...tauriConfig.bundle.windows?.wix, version: wix },
    }
  }
  writeFileSync(tauriConfigPath, JSON.stringify(tauriConfig, null, 2) + '\n')
}

if (import.meta.main) {
  await runScript(
    'release-version',
    'Usage: bun scripts/release/version.ts <version>\n\nSets the version in package.json, Cargo.toml and tauri.conf.json.',
    {
      run([version, ...rest]) {
        if (!version || rest.length) throw new Error('needs one version')
        setVersion(version.replace(/^v/, ''))
      },
    }
  )
}
