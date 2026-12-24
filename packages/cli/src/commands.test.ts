import { describe, expect, it, vi } from 'vitest'

import type * as Actions from '@kanbo/workspace'

import { COMMANDS } from './commands.ts'
import { parseFlags } from './flags.ts'

const issuesReconcile = vi.hoisted(() => vi.fn())
const syncNow = vi.hoisted(() => vi.fn())
vi.mock('@kanbo/workspace', async (original) => ({
  ...(await original<typeof Actions>()),
  issuesReconcile,
  syncNow,
}))

/** Run a command with these arguments, and say what it printed. */
async function run(name: string, ...argv: string[]): Promise<string> {
  const lines: string[] = []
  await runInto(lines, name, ...argv)
  return lines.join('\n')
}

async function runInto(lines: string[], name: string, ...argv: string[]): Promise<void> {
  const flags = parseFlags(argv)
  await COMMANDS[name]!.run({
    workspace: {} as Actions.Workspace,
    flags,
    args: flags.rest,
    now: 0,
    json: false,
    out: (line) => lines.push(line),
  })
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

/** The command ends with an error, which is what gives it an exit code of 1. */
describe('a command that did only part of its work', () => {
  it('fails when the forge refused an issue, after saying what was done', async () => {
    issuesReconcile.mockResolvedValue({
      result: {
        imported: 0,
        updated: 0,
        pushed: 1,
        failed: [{ number: 7, reason: 'GitHub refused the request (403).' }],
        plan: { repository: '', toCreate: [], toUpdate: [], toPush: [], unconfirmed: [] },
      },
    })
    const lines: string[] = []
    await expect(runInto(lines, 'issues', '--apply')).rejects.toThrow(/^Could not update #7: /)
    expect(lines).toEqual(['Imported 0, updated 0, pushed 1.'])
  })

  it('fails when a sync could not read every change', async () => {
    const notice = 'Synced, except 1 damaged change that could not be read, left as found in x.'
    syncNow.mockResolvedValue({ result: { added: 2, total: 9, notice } })
    const lines: string[] = []
    await expect(runInto(lines, 'sync')).rejects.toThrow(notice)
    expect(lines).toHaveLength(1)

    syncNow.mockResolvedValue({ result: { added: 0, total: 9, notice: null } })
    expect(await run('sync')).toContain('Already up to date')
  })
})
