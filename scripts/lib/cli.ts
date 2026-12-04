// How the dev CLIs (`bun run app`, `linux`, `test-projects`, `setup` and the
// release scripts) read their arguments and report errors, so they all behave
// the same way:
//   - `help` or `--help` prints the usage, as does no command at all
//   - flags are `--name=value`, or `--name` for switches, and a command takes
//     only the flags it lists (unless it passes its arguments to another CLI)
//   - errors print as `<cli>: <message>` and exit with 1
import { createInterface } from 'node:readline/promises'

export type Flags = Record<string, string | true>

export interface Command {
  run: (params: string[], flags: Flags) => Promise<void> | void
  /** Flags that take a value: `--out=<dir>` */
  options?: string[]
  /** Flags that don't: `--list` */
  switches?: string[]
  /** Gets every argument after its name as given, flags too, unchecked: for a command that hands them to another CLI */
  passArgs?: boolean
}

/** Splits arguments into params and `--` flags. */
function parseArgs(args: string[]): {
  params: string[]
  flags: Flags
} {
  const params: string[] = []
  const flags: Flags = {}
  for (const arg of args) {
    if (!arg.startsWith('--')) {
      params.push(arg)
      continue
    }
    const [name = '', ...value] = arg.slice(2).split('=')
    flags[name] = value.length ? value.join('=') : true
  }
  return { params, flags }
}

/** Prints a string as it is, and anything else as JSON. */
export function print(value: unknown) {
  console.log(
    typeof value === 'string' ? value : JSON.stringify(value, null, 2)
  )
}

/** Asks a question on the terminal and returns the answer, trimmed. */
export async function ask(question: string): Promise<string> {
  const readline = createInterface({
    input: process.stdin,
    output: process.stdout,
  })
  const answer = await readline.question(question)
  readline.close()
  return answer.trim()
}

/** Asks a yes or no question, where only `y` or `yes` is a yes. */
export async function confirm(question: string): Promise<boolean> {
  const answer = await ask(`${question} (y/N): `)
  return ['y', 'yes'].includes(answer.toLowerCase())
}

/** A flag's value, if it was given one. */
export function option(flags: Flags, name: string): string | undefined {
  const value = flags[name]
  return typeof value === 'string' ? value : undefined
}

function fail(cli: string, message: string): never {
  console.error(`${cli}: ${message}`)
  process.exit(1)
}

/** Checks the flags against the command's, then runs it. */
async function runCommand(
  cli: string,
  name: string | null,
  command: Command,
  params: string[],
  flags: Flags
) {
  const { options = [], switches = [] } = command
  const subject = name ? `${name} ` : ''
  const unknown = Object.keys(flags).filter(
    flag => !options.includes(flag) && !switches.includes(flag)
  )
  if (unknown.length) {
    const allowed = [...options, ...switches].map(f => `--${f}`).join(', ')
    fail(
      cli,
      `${subject}doesn't take ${unknown.map(f => `--${f}`).join(', ')}` +
        (allowed ? `. It takes ${allowed}` : '')
    )
  }
  // `--grep=` counts as missing too
  const bare = options.filter(
    flag => flags[flag] === true || flags[flag] === ''
  )
  if (bare.length) {
    fail(
      cli,
      `${bare.map(f => `--${f}`).join(', ')} needs a value, e.g. --${bare[0]}=…`
    )
  }
  try {
    await command.run(params, flags)
  } catch (error) {
    fail(cli, error instanceof Error ? error.message : String(error))
  }
}

/**
 * Runs a CLI with several commands, named by the first argument. Without one,
 * it runs `defaultCommand` if there is one, and prints the usage if not.
 */
export async function runCommands(
  cli: string,
  usage: string,
  commands: Record<string, Command>,
  defaultCommand?: string
) {
  const [first = '', ...after] = process.argv.slice(2)
  const passing = commands[first]
  if (passing?.passArgs) {
    await runCommand(cli, first, passing, after, {})
    return
  }
  const { params, flags } = parseArgs(process.argv.slice(2))
  const [given, ...rest] = params
  const name = given ?? defaultCommand
  if (name === undefined || name === 'help' || flags.help) {
    console.log(usage)
    return
  }
  const command = commands[name]
  if (!command) {
    console.error(`${cli}: unknown command "${name}"\n`)
    console.log(usage)
    process.exit(1)
  }
  await runCommand(cli, name, command, rest, flags)
}

/** Runs a CLI that does one thing. */
export async function runScript(cli: string, usage: string, command: Command) {
  const { params, flags } = parseArgs(process.argv.slice(2))
  if (params[0] === 'help' || flags.help) {
    console.log(usage)
    return
  }
  await runCommand(cli, null, command, params, flags)
}
