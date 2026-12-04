// `bun run test-projects`: copies of the test projects to open in the dev app
// and change freely (scripts/lib/test-projects.ts says where they go and how).
//
//   bun run test-projects reset              # replace every copy in temp-test-projects/
//   bun run test-projects reset dummy demo   # replace only these
//   bun run test-projects missing            # copy only projects without a copy
//   bun run test-projects external demo      # an external copy, as a git repo
//   bun run test-projects external dummy --no-git
import { runCommands } from './lib/cli'
import {
  copyExternal,
  copyMissing,
  EXTERNAL_DIR,
  projectNames,
  resetCopy,
} from './lib/test-projects'

const USAGE = `Usage: bun run test-projects <command> [projects] [flags]

  reset [project...]      Replace copies in temp-test-projects/ (all by default)
  missing                 Copy the projects without a copy in temp-test-projects/
  external <project>      Replace the project's external copy, a git repo with
                          history, in ${EXTERNAL_DIR}
                          --no-git (a plain folder, outside any repo)`

/** Checks that each name is a test project */
async function checkNames(names: string[]) {
  const all = await projectNames()
  const unknown = names.filter(name => !all.includes(name))
  if (unknown.length) {
    throw new Error(
      `no such test project: ${unknown.join(', ')}. There are: ${all.join(', ')}`
    )
  }
  return all
}

await runCommands('test-projects', USAGE, {
  reset: {
    async run(names) {
      const all = await checkNames(names)
      for (const name of names.length ? names : all) await resetCopy(name)
    },
  },
  missing: {
    async run(params) {
      if (params.length) throw new Error("missing doesn't take project names")
      await copyMissing()
    },
  },
  external: {
    switches: ['no-git'],
    async run(params, flags) {
      const [name, ...rest] = params
      if (!name || rest.length) {
        throw new Error('external needs one project, e.g. external demo')
      }
      await checkNames([name])
      await copyExternal(name, !flags['no-git'])
    },
  },
})
