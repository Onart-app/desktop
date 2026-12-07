import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { splitCommandLine } from './mcp/command-line.ts';
import { testTool } from './mcp/testing/tool-context.ts';
import { onartTool } from './mcp/tools/onart.ts';
import { runCli } from './program.ts';
import {
  fakeStudio,
  gen,
  inputsOf,
  REFUSING_URL,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';
import { PROFILE_MODEL, PROJECT, SUBMITTED, THREAD } from './testing/fixtures.ts';

import type { CliEnvironment } from './environment.ts';

afterEach(stopFakeStudio);

const STATUS = {
  version: '0.0.0',
  startedAt: '2026-10-16T10:00:00.000Z',
  engine: { kind: 'comfy', state: 'ready', model: null },
  queue: {
    paused: false,
    running: null,
    queued: 0,
    waitingGpu: 0,
    llm: [],
    loaded: [],
    warming: null,
    waitingModel: 0,
    spell: null,
    turns: [],
  },
  gpu: null,
  memory: null,
  disks: [],
};

/** What a run prints as text (help, the guide), and what it wrote to stderr. */
async function text(
  argv: string[],
  env: Record<string, string | undefined>,
  over: Partial<CliEnvironment> = {},
) {
  let stdout = '';
  let stderr = '';
  const exitCode = await runCli(argv, {
    env,
    cwd: 'E:\\MyStudio',
    pollMs: 10,
    ...over,
    stdout: (chunk) => (stdout += chunk),
    stderr: (chunk) => (stderr += chunk),
  });
  return { exitCode, stdout, stderr };
}

describe('layer 0', () => {
  it('says the studio is closed, and what it is, without the studio and without a word on stderr', async () => {
    for (const argv of [[], ['help'], ['--help']]) {
      const { exitCode, stdout, stderr } = await text(argv, { ONART_URL: REFUSING_URL });
      expect(exitCode).toBe(0);
      expect(stdout).toMatch(/^Onart: local image studio\. Closed: onart up\.\n/);
      expect(stdout).toContain('Next: onart <word> --help');
      expect(stderr).toBe('');
    }
  });

  it('reads the state of a running studio and its default model', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/system/status': () => STATUS,
        '/rpc/models/list': () => [PROFILE_MODEL],
      }),
    );
    const { stdout } = await text([], { ONART_URL: url });
    expect(stdout).toContain(
      'Onart: local image studio. Running, engine ready, queue empty, default model qwen-image-2.1.',
    );
  });
});

describe('layers 1 and 2', () => {
  it('print plain text with exit 0: a group word lists its subcommands, a leaf its options', async () => {
    const group = await text(['project'], {});
    expect(group).toMatchObject({ exitCode: 0, stderr: '' });
    expect(group.stdout).toMatch(/^onart project <sub>/);
    expect(group.stdout).toContain('add <slug>');
    const leaf = await text(['project', 'add', '--help'], {});
    expect(leaf.stdout).toMatch(/^onart project add <slug> \[options\]/);
    expect(leaf.stdout).toContain('--root <path>');
    const run = (await text(['help', 'run'], {})).stdout;
    expect(run).toMatch(/^onart run \[prompt\]/);
    expect(run).toContain('project (default sandbox)');
  });

  it('answer a refused input with the usage, and a closed studio with the command that opens it', async () => {
    const refused = await gen(['run', '--project', 'demo'], { ONART_URL: REFUSING_URL });
    expect(refused.exitCode).toBe(1);
    expect(refused.json).toMatchObject({
      error: { code: 'INVALID_INPUT', usage: 'onart run [prompt] [options]' },
    });
    const closed = await gen(['status'], { ONART_URL: REFUSING_URL });
    expect(closed.exitCode).toBe(4);
    expect(closed.json).toMatchObject({ error: { code: 'STUDIO_UNREACHABLE', next: 'onart up' } });
    const unknown = await gen(['bogus'], {});
    expect(unknown.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
  });

  it('keep stderr silent off a terminal and speak on one', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/system/status': () => STATUS }));
    const piped = await text(['status'], { ONART_URL: url }, { quiet: true });
    expect(piped.stderr).toBe('');
    expect(JSON.parse(piped.stdout)).toMatchObject({ running: true, engine: 'ready' });
    expect((await text(['status'], { ONART_URL: url })).stderr).toMatch(/engine ready/);
  });
});

describe('onart run <prompt>', () => {
  const studio = () =>
    fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [PROJECT],
        '/rpc/threads/ensure': () => THREAD,
        '/rpc/generate/submit': () => SUBMITTED,
      }),
    );

  it('takes the prompt as the first argument, and refuses it given twice', async () => {
    const url = await studio();
    const { exitCode } = await gen(['run', 'a red fox', '--project', 'demo'], { ONART_URL: url });
    expect(exitCode).toBe(0);
    expect(inputsOf('/rpc/generate/submit')[0]).toMatchObject({ prompt: 'a red fox' });
    const twice = await gen(['run', 'a fox', '--prompt', 'a cat', '--project', 'demo'], {
      ONART_URL: url,
    });
    expect(twice.exitCode).toBe(1);
  });
});

describe('onart api', () => {
  it('lists the groups, a group and a procedure without the studio', async () => {
    const groups = await text(['api'], { ONART_URL: REFUSING_URL });
    expect(groups.stdout).toMatch(/Groups: .*frames \d+/);
    const group = await text(['api', 'frames'], { ONART_URL: REFUSING_URL });
    expect(group.stdout).toMatch(/^frames\.get {2}read {2}\{ id: string \}/m);
    const procedure = await text(['api', 'frames.get', '--help'], { ONART_URL: REFUSING_URL });
    expect(procedure.stdout).toContain("Call: onart api frames.get '<json>'");
  });

  it('takes the input as the second argument, as --input does', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/jobs/list': () => [] }));
    const { exitCode, json } = await gen(['api', 'jobs.list', '{"limit":2}'], { ONART_URL: url });
    expect(exitCode).toBe(0);
    expect(json).toEqual({ result: [] });
    expect(inputsOf('/rpc/jobs/list')).toEqual([{ limit: 2 }]);
    const twice = await gen(['api', 'jobs.list', '{}', '--input', '{}'], { ONART_URL: url });
    expect(twice.exitCode).toBe(1);
  });
});

describe('onart skill', () => {
  it('prints the guide with the studio closed, its reference on request, and installs it over an old copy', async () => {
    const guide = await text(['skill'], { ONART_URL: REFUSING_URL });
    expect(guide).toMatchObject({ exitCode: 0, stderr: '' });
    expect(guide.stdout).toMatch(/^---\nname: onart/);
    expect(Buffer.byteLength(guide.stdout, 'utf8')).toBeLessThanOrEqual(6 * 1024);
    const reference = await text(['skill', '--reference'], { ONART_URL: REFUSING_URL });
    expect(reference.stdout).toContain('## Commands');
    expect(reference.stdout).toContain('## Studio API');

    const folder = mkdtempSync(join(tmpdir(), 'onart-skill-'));
    try {
      const target = join(folder, '.claude/skills/onart/SKILL.md');
      for (let round = 0; round < 2; round += 1) {
        const installed = await gen(['skill', '--install', folder], {});
        expect(installed.json).toEqual({ installed: target });
      }
      expect(readFileSync(target, 'utf8')).toBe(guide.stdout);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe('the onart MCP tool', () => {
  it('splits a command like a shell would, without one', () => {
    expect(
      splitCommandLine(`onart run "a red \\"fox\\" & co" --project 'my p' --path E:\\out\\x`),
    ).toEqual(['run', 'a red "fox" & co', '--project', 'my p', '--path', 'E:\\out\\x']);
    expect(() => splitCommandLine('run "open')).toThrow(RangeError);
  });

  it('runs the same commands in process: JSON for an answer, plain text for help, a refusal for itself', async () => {
    const raised = { turnId: 'trn_0123456789', jobIds: [], cached: [], warnings: [] };
    const url = await fakeStudio(
      studioRoutes({ '/rpc/system/status': () => STATUS, '/rpc/generate/more': () => raised }),
    );
    const { tool } = testTool(url);
    const status = await onartTool.run({ command: 'status' }, tool);
    expect(status).toMatchObject({ exitCode: 0, result: { running: true, engine: 'ready' } });
    expect(await onartTool.run({ command: 'more trn_0123456789 2' }, tool)).toMatchObject({
      exitCode: 0,
    });
    expect(inputsOf('/rpc/generate/more')).toEqual([{ turnId: 'trn_0123456789', count: 2 }]);
    const help = await onartTool.run({ command: 'run --help' }, tool);
    expect(help).toMatchObject({
      exitCode: 0,
      result: { text: expect.stringMatching(/^onart run/) as unknown },
    });
    const nested = await onartTool.run({ command: 'mcp' }, tool);
    expect(nested).toMatchObject({ exitCode: 1, error: { code: 'INVALID_INPUT' } });
    const closed = await onartTool.run({ command: 'status' }, testTool(REFUSING_URL).tool);
    expect(closed).toMatchObject({ exitCode: 4, error: { next: 'onart up' } });
  });
});
