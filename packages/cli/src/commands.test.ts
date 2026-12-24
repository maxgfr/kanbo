import { describe, expect, it, vi } from 'vitest'

import type * as Actions from '@kanbo/workspace'

import { COMMANDS } from './commands.ts'
import { parseFlags } from './flags.ts'

const issuesReconcile = vi.hoisted(() => vi.fn())
vi.mock('@kanbo/workspace', async (original) => ({
  ...(await original<typeof Actions>()),
  issuesReconcile,
}))

/** Run a command with these arguments, and say what it printed. */
async function run(name: string, ...argv: string[]): Promise<string> {
  const flags = parseFlags(argv)
  const lines: string[] = []
  await COMMANDS[name]!.run({
    workspace: {} as Actions.Workspace,
    flags,
    args: flags.rest,
    now: 0,
    json: false,
    out: (line) => lines.push(line),
  })
  return lines.join('\n')
}

describe('kanbo issues', () => {
  it.each([
    [[], false],
    [['--apply'], true],
    [['--apply=true'], true],
    // It writes to somebody's repository: "no" has to mean no.
    [['--apply=false'], false],
    [['--apply', 'no'], false],
  ])('%j writes only when asked to', async (argv, apply) => {
    issuesReconcile.mockResolvedValue({
      result: {
        imported: 0,
        updated: 0,
        pushed: 0,
        failed: [],
        plan: { repository: '', toCreate: [], toUpdate: [], toPush: [], unconfirmed: [] },
      },
    })
    const printed = await run('issues', ...argv)
    expect(issuesReconcile).toHaveBeenLastCalledWith(expect.anything(), apply)
    expect(printed.includes('Nothing was written.')).toBe(!apply)
  })
})
