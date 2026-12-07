import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import pino from 'pino';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { defaultEngineSetup } from './engines.ts';
import { runtimeLayout } from './runtime-layout.ts';

let dataDir = '';
beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'engines-'));
});
afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

/** The engine kinds a studio of `mode` registers, with no engine installed. */
const kindsOf = async (mode: 'dev' | 'packaged'): Promise<string[]> => {
  const layout = { ...runtimeLayout(), mode, engineHome: () => join(dataDir, 'no-engine') };
  const setup = await defaultEngineSetup({
    dataDir,
    firstPort: 0,
    onState: () => undefined,
    log: pino({ level: 'silent' }),
    config: await loadConfig({ dataDir, port: 0 }, layout),
    layout,
  });
  return setup.registry.all().map((entry) => entry.engine.kind);
};

describe('the studio’s engines', () => {
  it('leave the no-GPU stub out of an installed app, as its adapter, and keep ComfyUI', async () => {
    expect(await kindsOf('dev')).toContain('stub');
    const packaged = await kindsOf('packaged');
    expect(packaged).not.toContain('stub');
    expect(packaged).toContain('comfy');
  });
});
