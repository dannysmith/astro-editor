// `bun run prerelease`: tags the current commit as a prerelease, e.g.
// v1.0.21-test.3, and pushes the tag. release.yml builds it like a real
// release, sets the version inside the runner and publishes it as a GitHub
// prerelease. Nothing is committed, so no version change ends up on any
// branch. See docs/developer/releases.md.
//
//   bun run prerelease ["what to test"]
//   bun run prerelease --no-sign ["what to test"]
import { confirm, runScript } from '../lib/cli'
import { git } from '../lib/dev-slot'
import { root, run } from '../lib/files'
import { nextPrereleaseVersion, remoteTags } from './version'

const REPO_URL = 'https://github.com/dannysmith/astro-editor'

const USAGE = `Usage: bun run prerelease [what to test] [--no-sign]

Tags this commit as the next prerelease (v1.0.21-test.3) and pushes the tag, so
release.yml builds it and publishes it as a GitHub prerelease. The note goes in
its release notes. --no-sign skips signing the tag.`

async function prerelease(note: string, sign: boolean) {
  if (git(root, 'status', '--porcelain')) {
    throw new Error(
      'the working tree has uncommitted changes. Commit or stash them first, so the build matches what you think you are testing'
    )
  }

  // A tag runs the release.yml from its own commit, and older ones would
  // build a plain release instead
  try {
    git(
      root,
      'grep',
      '--quiet',
      'publish-prerelease',
      'HEAD',
      '--',
      '.github/workflows/release.yml'
    )
  } catch {
    throw new Error(
      "this commit's release.yml can't make prereleases. Merge or rebase onto main first"
    )
  }

  const branch = git(root, 'branch', '--show-current') || 'detached HEAD'
  const commit = git(root, 'rev-parse', '--short', 'HEAD')

  // The remote's tags, so prereleases made elsewhere or deleted since are counted correctly
  console.log('🔍 Reading tags from GitHub...')
  const version = nextPrereleaseVersion(remoteTags())
  const tag = `v${version}`

  console.log(`\n🧪 Prerelease ${tag} from ${branch} at ${commit}`)
  if (note) console.log(`   ${note}`)

  console.log('\n🔍 Running pre-release checks...')
  run(['bun', 'run', 'check:all'], root)
  console.log('✅ All checks passed')

  if (!(await confirm(`\n❓ Tag and push ${tag}?`))) {
    console.log('Nothing tagged.')
    return
  }

  // release.yml uses the subject as the release's name and the body as its notes
  const subject = `Prerelease ${version} (${branch})`
  const body = [
    `A prerelease of \`${branch}\` at ${commit}. It's built and signed like a real release, but isn't one.`,
    note,
    "Installing it replaces your copy of Astro Editor and uses your normal settings. When the next stable release comes out, it'll offer to update you to it.",
  ]
    .filter(Boolean)
    .join('\n\n')

  console.log('\n🏷️  Creating tag...')
  run(
    [
      'git',
      'tag',
      ...(sign ? [] : ['--no-sign']),
      '-m',
      subject,
      '-m',
      body,
      tag,
    ],
    root
  )

  console.log('📤 Pushing tag...')
  run(['git', 'push', 'origin', `refs/tags/${tag}`], root)

  console.log(`\n🎊 Prerelease ${tag} is building.`)
  console.log(`📱 Actions: ${REPO_URL}/actions`)
  console.log(
    `📦 Once every platform has built, it's published here: ${REPO_URL}/releases/tag/${tag}`
  )
  console.log(
    `🧹 Delete it when you're done: gh release delete ${tag} --cleanup-tag`
  )
}

await runScript('prerelease', USAGE, {
  switches: ['no-sign'],
  async run(params, flags) {
    await prerelease(params.join(' ').trim(), !flags['no-sign'])
  },
})
