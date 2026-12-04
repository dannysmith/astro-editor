// `bun run deps`: what's outdated across the repo, and updating the Astro sites.
//
//   bun run deps                          # what's outdated: the app (JS and Rust), the website and the Astro sites
//   bun run deps update-sites             # update the Astro sites within their ranges
//   bun run deps update-sites --latest    # and past them, short of a new Astro major
//
// The Astro sites are the test projects that aren't frozen (FROZEN_PROJECTS)
// and test-data/project-scan. Deciding what to update is the deps-update
// skill's job; this shows what there is and does the mechanical part.
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { print, runCommands } from './lib/cli'
import { git } from './lib/dev-slot'
import { portInUse, root, run } from './lib/files'
import {
  FROZEN_PROJECTS,
  PROJECTS_DIR,
  projectNames,
} from './lib/test-projects'

const USAGE = `Usage: bun run deps [command] [flags]

  outdated (the default)  What's outdated in the app (JS and Rust), the website
                          and the Astro sites (the test projects that aren't
                          frozen, and test-data/project-scan), whether the sites'
                          versions differ, and duplicate CodeMirror or Lezer
                          packages in the app's lockfile
  update-sites            Update every Astro site's dependencies within their
                          ranges, then astro sync and build each, and briefly run
                          astro dev where .astro/data-store.json is committed and
                          the update changed something, so every generated file
                          is current. Lists what changed
                          --latest (past the ranges too; stops if a new Astro
                          major is out, since the last version-astro project
                          has to be frozen first)`

interface Site {
  name: string
  dir: string
}

// The root bunfig.toml, for its minimum release age. bun reads it only in the
// root, so every bun command here passes it. Only an absolute path works
const BUNFIG = `--config=${path.join(root, 'bunfig.toml')}`

/** The Astro sites whose dependencies are kept current */
async function astroSites(): Promise<Site[]> {
  const projects = (await projectNames())
    .filter(name => !FROZEN_PROJECTS.includes(name))
    .map(name => ({ name, dir: path.join(PROJECTS_DIR, name) }))
  return [
    ...projects,
    { name: 'project-scan', dir: path.join(root, 'test-data/project-scan') },
  ]
}

// --- bun outdated ---------------------------------------------------------------

export interface Outdated {
  /** With bun's ` (dev)`, ` (peer)` or ` (optional)` */
  name: string
  current: string
  /** The newest version the range allows */
  update: string
  latest: string
}

/** Reads the rows of `bun outdated`'s table. */
export function parseBunOutdated(output: string): Outdated[] {
  return output
    .split('\n')
    .filter(line => line.startsWith('| '))
    .map(line => line.split('|').map(cell => cell.trim()))
    .filter(cells => cells[1] !== 'Package')
    .map(([, name = '', current = '', update = '', latest = '']) => ({
      name,
      current,
      update,
      latest,
    }))
}

/** Whether going from one version to another is a breaking change in semver */
export function isMajor(from: string, to: string): boolean {
  const [fromMajor, fromMinor] = from.split('.').map(part => parseInt(part))
  const [toMajor, toMinor] = to.split('.').map(part => parseInt(part))
  return fromMajor !== toMajor || (fromMajor === 0 && fromMinor !== toMinor)
}

/** Runs a command and returns what it printed, throwing if it fails */
async function capture(cmd: string[], cwd: string): Promise<string> {
  const proc = Bun.spawn(cmd, { cwd, stdout: 'pipe', stderr: 'pipe' })
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ])
  if ((await proc.exited) !== 0) {
    throw new Error(`${cmd.join(' ')} failed in ${cwd}:\n${stderr}`)
  }
  return stdout + stderr
}

// --- cargo ------------------------------------------------------------------------

export interface CrateUpdates {
  /** Crates the lockfile can move to a newer version within Cargo.toml's ranges */
  inRange: Map<string, { current: string; update: string }>
  /** Crates with a newer version outside the ranges */
  beyondRange: Map<string, { current: string; latest: string }>
}

/** Reads `cargo update --dry-run --verbose`'s output. */
export function parseCargoDryRun(output: string): CrateUpdates {
  const updates: CrateUpdates = { inRange: new Map(), beyondRange: new Map() }
  for (const line of output.split('\n')) {
    const updating = /^\s*Updating (\S+) v(\S+) -> v(\S+)/.exec(line)
    if (updating) {
      const [, name = '', current = '', update = ''] = updating
      updates.inRange.set(name, { current, update })
    }
    const unchanged = /^\s*Unchanged (\S+) v(\S+) \(available: v(\S+)\)/.exec(
      line
    )
    if (unchanged) {
      const [, name = '', current = '', latest = ''] = unchanged
      updates.beyondRange.set(name, { current, latest })
    }
  }
  return updates
}

type DependencyTable = Record<string, string | { package?: string }>
interface CargoManifest {
  dependencies?: DependencyTable
  'dev-dependencies'?: DependencyTable
  'build-dependencies'?: DependencyTable
  target?: Record<string, CargoManifest>
}

/** The crates Cargo.toml names, under any dependency table */
export function directCrates(manifest: CargoManifest): Set<string> {
  const crates = new Set<string>()
  for (const table of [
    manifest.dependencies,
    manifest['dev-dependencies'],
    manifest['build-dependencies'],
  ]) {
    for (const [key, spec] of Object.entries(table ?? {})) {
      crates.add(typeof spec === 'object' && spec.package ? spec.package : key)
    }
  }
  for (const target of Object.values(manifest.target ?? {})) {
    for (const crate of directCrates(target)) crates.add(crate)
  }
  return crates
}

// --- The report -------------------------------------------------------------------

interface Row {
  name: string
  current: string
  update: string
  latest: string
}

/** A version without bun's minimum-release-age star */
const plain = (version: string) => version.replace(/\s*\*$/, '')

/**
 * Whether a package can move to a newer version. bun lists ones whose only
 * newer release is younger than the minimum release age too.
 */
export const canUpdate = (row: Row) =>
  plain(row.update) !== row.current || plain(row.latest) !== row.current

/**
 * A table of outdated packages: the version the range allows when it's newer,
 * and the latest when that's newer still, marked when it's a major.
 */
export function formatRows(rows: Row[]): string {
  const width = Math.max(7, ...rows.map(row => row.name.length))
  const versionWidth = 12
  const line = (cells: string[], note = '') =>
    `  ${cells[0]!.padEnd(width)}  ${cells
      .slice(1)
      .map(cell => cell.padEnd(versionWidth))
      .join('')}${note}`.trimEnd()
  return [
    line(['package', 'current', 'in range', 'latest']),
    ...rows.map(row => {
      const update = plain(row.update) === row.current ? '' : row.update
      const latest = plain(row.latest) === plain(row.update) ? '' : row.latest
      const major = latest && isMajor(row.current, plain(row.latest))
      return line([row.name, row.current, update, latest], major ? 'major' : '')
    }),
  ].join('\n')
}

/**
 * Packages whose ranges differ between the sites' package.json files, as
 * `astro  ^7.4.14 (version-astro-7)  ^7.4.13 (demo, dummy)`.
 */
export function rangeDifferences(
  sites: { name: string; dependencies: Record<string, string> }[]
): string[] {
  const ranges = new Map<string, Map<string, string[]>>()
  for (const site of sites) {
    for (const [name, range] of Object.entries(site.dependencies)) {
      const byRange = ranges.get(name) ?? new Map<string, string[]>()
      byRange.set(range, [...(byRange.get(range) ?? []), site.name])
      ranges.set(name, byRange)
    }
  }
  return [...ranges]
    .filter(([, byRange]) => byRange.size > 1)
    .map(
      ([name, byRange]) =>
        `${name}  ${[...byRange].map(([range, names]) => `${range} (${names.join(', ')})`).join('  ')}`
    )
}

async function siteDependencies(site: Site) {
  const pkg = JSON.parse(
    await readFile(path.join(site.dir, 'package.json'), 'utf8')
  ) as {
    dependencies?: Record<string, string>
    devDependencies?: Record<string, string>
  }
  return {
    name: site.name,
    dependencies: { ...pkg.dependencies, ...pkg.devDependencies },
  }
}

/** Copies of CodeMirror and Lezer packages nested under another package */
async function nestedEditorPackages(): Promise<string[]> {
  const lock = await readFile(path.join(root, 'bun.lock'), 'utf8')
  const nested = lock.match(/"[^"]+\/@(codemirror|lezer)\/[^"]+"/g) ?? []
  return [...new Set(nested)]
}

async function report() {
  const sites = await astroSites()
  const projects = [
    { name: 'App', dir: root },
    { name: 'Website', dir: path.join(root, 'website') },
    ...sites,
  ]
  console.log(`Checking ${projects.length} projects and the app's crates...\n`)

  const cargoDir = path.join(root, 'src-tauri')
  const [outdated, cargoOutput, manifest] = await Promise.all([
    Promise.all(
      projects.map(async project => ({
        ...project,
        rows: parseBunOutdated(
          await capture(['bun', 'outdated', BUNFIG], project.dir)
        ).filter(canUpdate),
      }))
    ),
    capture(['cargo', 'update', '--dry-run', '--verbose'], cargoDir),
    readFile(path.join(cargoDir, 'Cargo.toml'), 'utf8'),
  ])

  const upToDate: string[] = []
  for (const project of outdated) {
    if (!project.rows.length) {
      upToDate.push(project.name)
      continue
    }
    print(`${project.name} (${path.relative(root, project.dir) || '.'})`)
    print(formatRows(project.rows) + '\n')
  }

  const crates = parseCargoDryRun(cargoOutput)
  const direct = directCrates(Bun.TOML.parse(manifest))
  const rows = [...direct].sort().flatMap(name => {
    const inRange = crates.inRange.get(name)
    const beyond = crates.beyondRange.get(name)
    if (!inRange && !beyond) return []
    const current = inRange?.current ?? beyond!.current
    const update = inRange?.update ?? current
    return [{ name, current, update, latest: beyond?.latest ?? update }]
  })
  const indirect = [...crates.inRange.keys()].filter(
    name => !direct.has(name)
  ).length
  if (rows.length || indirect) {
    print('App crates (src-tauri/Cargo.toml)')
    if (rows.length) print(formatRows(rows))
    print(
      `  and ${indirect} other crates in Cargo.lock with updates in range (cargo update --dry-run)\n`
    )
  } else {
    upToDate.push('App crates')
  }

  if (upToDate.length) print(`Up to date: ${upToDate.join(', ')}`)
  print(`Frozen, not checked: ${FROZEN_PROJECTS.join(', ')}`)
  if (outdated.some(p => p.rows.some(row => row.update.endsWith('*')))) {
    print(
      '* Not the newest release: bun leaves releases newer than its minimum release age (bunfig.toml) alone'
    )
  }

  const differences = rangeDifferences(
    await Promise.all(sites.map(siteDependencies))
  )
  print(
    differences.length
      ? `\nRanges that differ between the Astro sites (bun run deps update-sites lines them up):\n${differences.map(d => `  ${d}`).join('\n')}`
      : '\nThe Astro sites ask for the same versions.'
  )

  const nested = await nestedEditorPackages()
  print(
    nested.length
      ? `\nNested CodeMirror or Lezer copies in bun.lock, which break highlighting (see AGENTS.md):\n${nested.map(n => `  ${n}`).join('\n')}`
      : '\nOne copy of each CodeMirror and Lezer package in bun.lock.'
  )
}

// --- update-sites -------------------------------------------------------------------

const ASTRO_DEV_PORT = 4321

/** The major version a range like `^7.4.13` asks for */
const majorOf = (version: string) => parseInt(version.replace(/^\D*/, ''))

/**
 * Runs `astro dev` until it has rewritten .astro/data-store.json, which only the
 * dev server writes there (sync and build write it to node_modules/.astro).
 */
async function writeDataStore(site: Site) {
  const store = path.join(site.dir, '.astro/data-store.json')
  const before = (await stat(store)).mtimeMs
  console.log(`$ astro dev, until it writes the data store  (in ${site.dir})`)
  // Started directly rather than through `bun run`, so killing it stops Astro.
  // Astro runs the server in the background, and writes JSON logging into the
  // config it stores, when it thinks an agent started it; 0 opts out
  const server = Bun.spawn(
    [path.join(site.dir, 'node_modules/.bin/astro'), 'dev'],
    {
      cwd: site.dir,
      env: { ...process.env, ASTRO_DEV_BACKGROUND: '0' },
      stdout: 'inherit',
      stderr: 'inherit',
    }
  )
  try {
    const deadline = Date.now() + 60_000
    while ((await stat(store)).mtimeMs === before) {
      if (server.exitCode !== null) {
        throw new Error(`astro dev exited before writing ${store}`)
      }
      if (Date.now() > deadline) {
        throw new Error(`astro dev didn't write ${store} within a minute`)
      }
      await Bun.sleep(250)
    }
    // Long enough for the write to finish
    await Bun.sleep(1000)
  } finally {
    server.kill()
    await server.exited
  }
}

async function updateSites(latest: boolean) {
  const sites = await astroSites()
  const dependencies = await Promise.all(sites.map(siteDependencies))
  const tracked = Math.max(
    ...dependencies.map(site => majorOf(site.dependencies.astro ?? '0'))
  )
  const newest = (await capture(['bun', 'info', 'astro', 'version'], root))
    .trim()
    .split('\n')
    .at(-1)!
  if (majorOf(newest) > tracked) {
    const message = `Astro ${newest} is out. Freeze version-astro-${tracked} before moving the sites to Astro ${majorOf(newest)} (its README says how)`
    if (latest) throw new Error(message)
    console.log(`⚠️  ${message}\n`)
  }

  const withStore = sites.filter(site =>
    git(root, 'ls-files', path.join(site.dir, '.astro/data-store.json'))
  )
  // Astro writes the dev server's port into the data store
  if (withStore.length && (await portInUse(ASTRO_DEV_PORT))) {
    throw new Error(
      `something is using port ${ASTRO_DEV_PORT}, which astro dev needs, since the port goes into ${withStore.map(s => s.name).join(', ')}'s data store. Stop it first`
    )
  }

  for (const site of sites) {
    console.log(`\n── ${site.name}`)
    const lockfile = path.join(site.dir, 'bun.lock')
    const before = await readFile(lockfile, 'utf8')
    run(['bun', 'update', BUNFIG, ...(latest ? ['--latest'] : [])], site.dir)
    run(['bun', 'run', 'astro', 'sync'], site.dir)
    run(['bun', 'run', 'astro', 'build'], site.dir)
    // Astro only rewrites the data store when something changed, so a site
    // with nothing to update would never write it
    if (
      withStore.includes(site) &&
      (await readFile(lockfile, 'utf8')) !== before
    ) {
      await writeDataStore(site)
    }
  }

  const changed = git(
    root,
    'ls-files',
    '--modified',
    '--others',
    '--exclude-standard',
    '--',
    ...sites.map(site => path.relative(root, site.dir))
  )
  const files = changed ? changed.split('\n') : ['nothing']
  print(`\nChanged:\n${files.map(file => `  ${file}`).join('\n')}`)
  const differences = rangeDifferences(
    await Promise.all(sites.map(siteDependencies))
  )
  if (differences.length) {
    print(
      `\nRanges that still differ:\n${differences.map(d => `  ${d}`).join('\n')}`
    )
  }
  print(
    '\nNext: review the changes, then the deps-update skill covers the project-scan snapshot and `bun run test-projects reset`'
  )
}

if (import.meta.main) {
  await runCommands(
    'deps',
    USAGE,
    {
      outdated: { run: report },
      'update-sites': {
        switches: ['latest'],
        async run(_params, flags) {
          await updateSites(Boolean(flags.latest))
        },
      },
    },
    'outdated'
  )
}
