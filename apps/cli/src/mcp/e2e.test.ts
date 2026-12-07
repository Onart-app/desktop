import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { SPA_CLIENT_NAME } from '@onart/contracts';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { createStudioClient } from '../studio-client.ts';
import { spawnTestStudio } from '../testing/test-studio.ts';

import type { TestStudio } from '../testing/test-studio.ts';

/**
 * `onart mcp` end to end without a GPU: the real server process (`main-no-gpu.ts`, stub engine) as
 * `e2e.test.ts` starts it, driven by the SDK's client over stdio. A project, a generate with wait
 * (frame files on disk), a look at the frame, `postprocess` 2048 into a child frame.
 */
const MAIN = fileURLToPath(new URL('../main.ts', import.meta.url));

const PNG_SIGNATURE = '89504e470d0a1a0a';

let testStudio: TestStudio;
let scratch: string;
let url: string;
let client: Client;
/** What the `onart mcp` child wrote on stderr (job lines, warnings): shown when a call fails, never inherited into the run's log. */
let mcpStderr = '';
/** True once a test failed: `afterAll` then prints the child's stderr, which is the reason the failure has no other place for. */
let testFailed = false;

beforeAll(async () => {
  testStudio = spawnTestStudio('mcp-e2e-');
  ({ scratch } = testStudio);
  url = await testStudio.listening;
  // The switch in Settings → Agent is off by default and governs the stdio door too.
  await createStudioClient(url, SPA_CLIENT_NAME).settings.set({
    agent: { mcp: { enabled: true } },
  });
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
  client = new Client({ name: 'e2e', version: '0.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [MAIN, 'mcp', '--tools'],
    env: { ...env, ONART_URL: url, CLAUDE_PROJECT_DIR: '/mnt/e/Other Project' },
    stderr: 'pipe',
  });
  transport.stderr?.on('data', (chunk: Buffer) => {
    mcpStderr += chunk.toString();
  });
  try {
    await client.connect(transport);
  } catch (error) {
    throw new Error(
      `onart mcp did not connect: ${String(error)}
${mcpStderr}`,
      { cause: error },
    );
  }
}, 60_000);

afterEach(({ task }) => {
  testFailed ||= task.result?.state === 'fail';
});

afterAll(async () => {
  if (testFailed && mcpStderr !== '') {
    process.stderr.write(`onart mcp stderr:
${mcpStderr}
`);
  }
  await client.close();
  await testStudio.stop(url);
});

interface Frame {
  id: string;
  parentId: string | null;
  path: { win: string; wsl: string };
  /** The card a version belongs to. */
  cardId?: string;
  /** `false` on a version the gallery does not show. */
  main?: false;
}

const call = async (name: string, args: Record<string, unknown>) => {
  const result = await client.callTool({ name, arguments: args });
  expect(result.isError, `${JSON.stringify(result.content)}\n${mcpStderr}`).toBeFalsy();
  return result as typeof result & { structuredContent: Record<string, unknown> };
};

/** The stderr and exit code of one `onart mcp` over stdio that ends on its own (a refusal). */
const refusedRun = (): Promise<{ code: number | null; stderr: string; stdout: string }> =>
  new Promise((resolve, reject) => {
    const refused = spawn(process.execPath, [MAIN, 'mcp', '--tools'], {
      env: { ...process.env, ONART_URL: url },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stderr = '';
    let stdout = '';
    refused.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
    refused.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
    refused.once('error', reject);
    refused.once('exit', (code) => {
      resolve({ code, stderr, stdout });
    });
    setTimeout(() => {
      refused.kill();
    }, 20_000).unref();
  });

// One scenario on one server: a test uses the project and frames the ones before it made, so a shuffled run keeps their order.
describe(
  'onart mcp against the real server and the stub engine',
  { timeout: 60_000, shuffle: false },
  () => {
    it('makes a frame through generate and post-processes it into a child frame', async () => {
      const added = await call('projects', {
        action: 'add',
        slug: 'mcp-e2e',
        root: join(scratch, 'out'),
        model: 'stub',
      });
      expect(added.structuredContent).toMatchObject({ slug: 'mcp-e2e' });

      const models = await call('models', { model: 'stub' });
      expect(models.structuredContent).toMatchObject({ models: [{ id: 'stub' }] });

      const made = await call('generate', {
        prompt: 'a coin',
        project: 'mcp-e2e',
        model: 'stub',
        mode: 'pattern',
        profile: 'tiny',
        seeds: [1],
      });
      expect(made.structuredContent).toMatchObject({ status: 'done' });
      const frames = made.structuredContent.frames as Frame[];
      expect(frames).toHaveLength(1);
      for (const frame of frames) {
        expect(existsSync(frame.path.win)).toBe(true);
        expect(readFileSync(frame.path.win).subarray(0, 8).toString('hex')).toBe(PNG_SIGNATURE);
      }

      const looked = await call('frames', { action: 'get', id: frames[0]?.id, preview: true });
      expect(looked.content.some((block) => block.type === 'image')).toBe(true);

      const upscaled = await call('postprocess', { frame: frames[0]?.id, kind: 'upscale-2048' });
      const [childFrame] = upscaled.structuredContent.frames as Frame[];
      expect(childFrame?.parentId).toBe(frames[0]?.id);
      expect(existsSync(childFrame?.path.win ?? '')).toBe(true);

      // one tile per card: the child (an agent's version of an agent's card) took its source's place
      const listed = await call('frames', { project: 'mcp-e2e', limit: 10 });
      expect(
        (listed.structuredContent.frames as Frame[]).map((frame) => frame.id).toSorted(),
      ).toEqual([childFrame?.id]);
      const everything = await call('frames', { project: 'mcp-e2e', limit: 10, versions: 'all' });
      expect((everything.structuredContent.frames as Frame[]).length).toBe(2);
    });

    it('reads the history of a card and picks the version the gallery shows', async () => {
      const all = await call('frames', { project: 'mcp-e2e', limit: 10, versions: 'all' });
      const version = (all.structuredContent.frames as Frame[]).find(
        (frame) => frame.cardId !== undefined,
      );
      const base = version?.cardId;

      const history = await call('frames', { action: 'versions', id: version?.id });
      expect(history.structuredContent).toMatchObject({ cardId: base });
      expect(
        (history.structuredContent.frames as Frame[]).map((frame) => [frame.id, frame.main]),
      ).toEqual([
        [base, false],
        [version?.id, undefined],
      ]);
      const shown = await call('frames', { action: 'main', id: base });
      expect(shown.structuredContent).toMatchObject({ id: base, versionCount: 2 });
    });

    it('logs its tool calls as mcp and an onart command as cli, one row per call', async () => {
      await call('studio', {});
      const rows = (await createStudioClient(url).agent.calls({ limit: 50 })).calls;
      const studio = rows.find((row) => row.channel === 'mcp' && row.action === 'studio');
      expect(studio).toMatchObject({ agent: 'agent:other-project', procedures: 1, outcome: 'ok' });
      const generate = rows.filter((row) => row.action === 'generate');
      expect(generate).toHaveLength(1);
      expect(generate[0]).toMatchObject({ channel: 'mcp', outcome: 'ok' });
      expect(generate[0]?.turnId).not.toBeNull();
    });

    it('refuses a stdio session while the switch is off, and serves again once it is on', async () => {
      const studioClient = createStudioClient(url, SPA_CLIENT_NAME);
      await studioClient.settings.set({ agent: { mcp: { enabled: false } } });
      const refused = await refusedRun();
      expect(refused.code).toBe(1);
      expect(refused.stdout).toBe('');
      expect(refused.stderr).toMatch(/MCP is off in Onart.*Settings → Agent/);
      await studioClient.settings.set({ agent: { mcp: { enabled: true } } });
      await call('studio', {});
    });
  },
);
