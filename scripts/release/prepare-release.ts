// `bun run prepare-release [version]`: sets the version for a release, checks
// everything, then offers to make the signed commit and tag and push them,
// which starts release.yml. See docs/developer/releases.md.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { ask, confirm, runScript } from '../lib/cli'
import { git } from '../lib/dev-slot'
import { root, run } from '../lib/files'
import { bumpPatch, latestStableTag, remoteTags, setVersion } from './version'

const USAGE = `Usage: bun run prepare-release [version]

Prepares a release from main, or from a hotfix branch made from the latest
release tag: sets the version (a patch bump unless one is given, as v1.2.3 or
1.2.3), runs check:all and cargo check, then offers to make the signed commit
and tag and push them.`

const VERSION = /^\d+\.\d+\.\d+$/

/** The version to release: the one given, or what Danny picks at the prompt */
async function resolveVersion(given: string | undefined): Promise<string> {
  if (given) {
    const version = given.replace(/^v/, '')
    if (!VERSION.test(version)) {
      throw new Error(`invalid version ${given}. Expected v1.0.0 or 1.0.0`)
    }
    return version
  }

  const pkg = JSON.parse(
    readFileSync(path.join(root, 'package.json'), 'utf8')
  ) as { version: string }
  const proposed = bumpPatch(pkg.version)
  const answer = await ask(
    `📦 Current version: ${pkg.version}\n❓ Release version? (${proposed}): `
  )
  const version = answer || proposed
  if (!VERSION.test(version)) throw new Error(`invalid version ${version}`)
  return version
}

/** Checks the tauri.conf.json settings the updater needs */
function checkUpdaterConfig() {
  const config = JSON.parse(
    readFileSync(path.join(root, 'src-tauri/tauri.conf.json'), 'utf8')
  ) as {
    bundle?: { createUpdaterArtifacts?: boolean }
    plugins?: { updater?: { pubkey?: string } }
  }
  console.log(
    config.bundle?.createUpdaterArtifacts
      ? '✅ Updater artifacts enabled'
      : '⚠️  Warning: createUpdaterArtifacts not enabled in tauri.conf.json'
  )
  console.log(
    config.plugins?.updater?.pubkey
      ? '✅ Updater public key configured'
      : '⚠️  Warning: Updater public key not configured'
  )
}

async function prepareRelease(given: string | undefined) {
  // Releases normally come from main. Anywhere else is a hotfix branch made
  // from the latest release tag, which gets merged back into main afterwards
  const branch = git(root, 'branch', '--show-current')
  if (!branch) {
    throw new Error('not on a branch. Switch to main or a hotfix branch')
  }
  const onMain = branch === 'main'
  if (
    !onMain &&
    !(await confirm(
      `⚠️  You're on ${branch}, not main. Releasing from here is for hotfixes.\n❓ Continue?`
    ))
  ) {
    return
  }

  console.log('🔍 Fetching main and tags...')
  git(root, 'fetch', 'origin', 'main', '--tags')

  // A hotfix must be built on the latest release and nothing else from main.
  // Built from an older release it would drop everything since; built from
  // main after the release it would ship unreleased work
  if (!onMain) {
    const latest = latestStableTag(remoteTags())
    const forkPoint = git(root, 'merge-base', 'HEAD', 'origin/main')
    try {
      git(root, 'merge-base', '--is-ancestor', latest, 'HEAD')
      git(root, 'merge-base', '--is-ancestor', forkPoint, latest)
    } catch {
      throw new Error(
        `${branch} isn't based on ${latest}, the latest release. Branch hotfixes from it: git switch -c hotfix/<version> ${latest}`
      )
    }
  }

  const version = await resolveVersion(given)
  const tag = `v${version}`
  if (git(root, 'tag', '--list', tag)) {
    throw new Error(`tag ${tag} already exists`)
  }

  console.log(`🚀 Preparing release ${tag}...\n`)

  console.log('🔍 Checking git status...')
  const status = git(root, 'status', '--porcelain')
  if (status) {
    throw new Error(
      `the working tree has uncommitted changes. Commit or stash them first:\n${status}`
    )
  }
  console.log('✅ Working directory is clean')

  console.log('\n🔍 Running pre-release checks...')
  run(['bun', 'run', 'check:all'], root)
  console.log('✅ All checks passed\n')

  setVersion(version)

  console.log('\n📦 Updating the lockfile...')
  run(['bun', 'install'], root)

  console.log('\n🔍 Verifying configurations...')
  checkUpdaterConfig()

  console.log('\n🔍 Running final compilation check...')
  run(['cargo', 'check'], path.join(root, 'src-tauri'))
  console.log('✅ Rust compilation check passed')

  const commands = [
    ['git', 'add', '.'],
    ['git', 'commit', '-S', '-m', `chore: release ${tag}`],
    ['git', 'tag', '-m', `Release ${tag}`, tag],
    // Only this branch and the new tag, so stray local tags never start a build
    ['git', 'push', '--atomic', 'origin', 'HEAD', tag],
  ]
  console.log(`\n🎉 Successfully prepared release ${tag}!`)
  console.log('\n📋 Git commands to run:')
  for (const command of commands) console.log(`   ${command.join(' ')}`)
  console.log('\n🚀 After pushing:')
  console.log('   • GitHub Actions builds the release')
  console.log('   • A draft release is created on GitHub')
  console.log('   • Publish the draft by hand')
  console.log('   • Users then get the update')

  if (!(await confirm('\n❓ Would you like me to run these git commands?'))) {
    console.log('\n📝 Run them when you are ready to release.')
    return
  }

  console.log('\n⚡ Running git commands...')
  for (const command of commands) run(command, root)

  console.log(`\n🎊 Release ${tag} is building!`)
  console.log(
    '📱 GitHub Actions: https://github.com/dannysmith/astro-editor/actions'
  )
  console.log(
    '📦 The draft release will appear at: https://github.com/dannysmith/astro-editor/releases'
  )
  console.log('\n⚠️  Remember to publish the draft release on GitHub!')
  if (!onMain) {
    console.log(
      `⚠️  Then open a PR from ${branch} into main so the fix and the version bump land there too.`
    )
  }
}

await runScript('prepare-release', USAGE, {
  async run([version, ...rest]) {
    if (rest.length) throw new Error('takes at most one version')
    await prepareRelease(version)
  },
})
