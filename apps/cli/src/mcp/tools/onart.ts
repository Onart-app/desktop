import { EXIT_CODES, isRecord } from '@onart/contracts';
import { z } from 'zod';

import { invalidInput } from '../../failure.ts';
import { runCli } from '../../program.ts';
import { splitCommandLine } from '../command-line.ts';
import { defineTool } from '../tool-context.ts';

import type { CliFailure } from '../../failure.ts';
import type { CliOutcome } from '../../studio-call.ts';
import type { ToolContext } from '../tool-context.ts';
import type { ExitCode } from '@onart/contracts';

/**
 * Runs the text of one `onart` command in this process, as `onart` itself would: the same `runCli`, the same answers, no shell. A JSON
 * answer is the outcome; help and the guide, which are plain text, come back as `{ text }` (`toToolResult` sends them as they are).
 * The call is signed with the MCP channel and the tool's author, and ends when the client cancels.
 */
async function runOnart(command: string, tool: ToolContext): Promise<CliOutcome> {
  let argv: string[];
  try {
    argv = splitCommandLine(command);
  } catch (error) {
    return invalidInput(error instanceof RangeError ? error.message : String(error), { command });
  }
  if (argv[0] === 'mcp') {
    return invalidInput('This tool is the MCP server; run other commands', { command });
  }
  let stdout = '';
  const exitCode: ExitCode = await runCli(argv, {
    ...tool.io,
    // stdin is the MCP session's (or the studio's leash): a `--prompt-file -` must not read it, so the command has none
    readStdin: undefined,
    stdout: (text) => {
      stdout += text;
    },
    quiet: true,
    channel: 'mcp',
    author: tool.author,
    signal: tool.signal,
    ...(tool.progress && { onJobs: tool.progress.onJobs }),
  });
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    // not JSON: help and the guide are plain text, the answer as it is
    return { exitCode, result: { text: stdout }, note: '' } as CliOutcome;
  }
  if (isRecord(parsed) && isRecord(parsed.error)) {
    return { exitCode, error: parsed.error } as unknown as CliFailure;
  }
  return exitCode === EXIT_CODES.ok
    ? { exitCode, result: isRecord(parsed) ? parsed : { value: parsed }, note: '' }
    : invalidInput('onart ended with a non-zero exit and no error object', { exitCode });
}

/**
 * The one tool of `onart mcp`: the text of any `onart` command. The description is the whole instruction; `help` shows what the
 * app can do and each help shows the next step.
 */
export const onartTool = defineTool({
  name: 'onart',
  title: 'Onart',
  description:
    'Run an Onart command, the text after `onart`: `help` shows what the app can do; `run "a red fox" --project demo --wait` makes images.',
  input: z.strictObject({
    command: z.string().describe('the command line after `onart`, e.g. help, status, models'),
  }),
  annotations: {
    title: 'Onart',
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  callAction: () => 'onart',
  run: (input, tool) => runOnart(input.command, tool),
});
