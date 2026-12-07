import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { bundleShell } from './bundle.ts';
import { SHELL_DEFINES, buildPlan } from './plan.ts';

const REPO = resolve(import.meta.dirname, '..', '..');
const scratch = mkdtempSync(join(tmpdir(), 'build-bundle-'));
afterAll(() => {
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5 });
});

/**
 * Names that must exist only in a dev bundle: the dev marker, its reader, the Electron binding of the agent
 * API (`electron-agent.ts`, a dynamic chunk of the dev bundle) and the server's own header name.
 */
const AGENT_NAMES = ['electron-agent', 'startAgentServer', 'x-onart-agent-token'];
const DEV_ONLY = ['dev-layout.json', 'onart-agent-api', 'shell-dev', ...AGENT_NAMES];

// two rolldown builds of the shell: about a second each, longer under the gate's load
describe('the shell bundle', { timeout: 120_000 }, () => {
  const bundle = async (kind: 'release' | 'dev', define?: Readonly<Record<string, string>>) => {
    const out = join(scratch, kind);
    mkdirSync(out, { recursive: true });
    const plan = buildPlan(REPO, out, '0.0.0', '0.0.0+test');
    const files = await (define === undefined ? bundleShell(plan) : bundleShell(plan, define));
    // main.mjs and every chunk beside it: a dynamic import lands in a chunk, not in the entry.
    return files
      .filter((name) => name.endsWith('.mjs'))
      .map((name) => readFileSync(join(out, 'shell', name), 'utf8'))
      .join('\n');
  };

  it('the release build (the default) carries no dev marker name, no dev reader and no agent module', async () => {
    const main = await bundle('release');
    for (const name of DEV_ONLY) expect(main).not.toContain(name);
    expect(main).not.toContain('ONART_AGENT');
  });

  it('the release build with the constant spelled out is the same', async () => {
    const main = await bundle('release', SHELL_DEFINES.release);
    for (const name of DEV_ONLY) expect(main).not.toContain(name);
  });

  it('the dev build carries the marker’s reader and the agent API, behind the constant set to true', async () => {
    const main = await bundle('dev', SHELL_DEFINES.dev);
    for (const name of ['dev-layout.json', ...AGENT_NAMES]) expect(main).toContain(name);
  });
});
