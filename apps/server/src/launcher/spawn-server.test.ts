import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { detectRuntimeLayout, LAYOUT_MARKER_FILE } from '../runtime-layout.ts';
import { serverLaunch } from './spawn-server.ts';

let sandbox: string;
beforeEach(() => {
  sandbox = mkdtempSync(join(tmpdir(), '6.2a-'));
});
afterEach(() => {
  rmSync(sandbox, { recursive: true, force: true, maxRetries: 5 });
});

describe('serverLaunch', () => {
  it('runs the pinned node on main.ts from the repo root, scratch under <repo>/.cache (dev)', () => {
    const layout = detectRuntimeLayout();
    const launch = serverLaunch({ dataDir: sandbox, dataDirFlag: false, port: undefined, layout });

    expect(launch.command).toBe(process.execPath);
    expect(launch.args).toEqual([layout.serverMain]);
    expect(launch.cwd).toBe(layout.root);
    const cache = join(layout.root, '.cache');
    expect(launch.env).toEqual({
      NODE_COMPILE_CACHE: join(cache, 'node-compile'),
      TEMP: join(cache, 'tmp'),
      TMP: join(cache, 'tmp'),
    });
    expect(launch.folders).toEqual([join(cache, 'tmp')]);
  });

  it('passes --data-dir and --port only when asked', () => {
    const layout = detectRuntimeLayout();
    const launch = serverLaunch({ dataDir: sandbox, dataDirFlag: true, port: 9300, layout });

    expect(launch.args).toEqual([layout.serverMain, '--data-dir', sandbox, '--port', '9300']);
  });

  it('runs the bundled node on the bundled server in the data dir, scratch under it (packaged)', () => {
    const resources = join(sandbox, 'resources');
    const bundle = join(resources, 'server');
    mkdirSync(bundle, { recursive: true });
    writeFileSync(
      join(bundle, LAYOUT_MARKER_FILE),
      JSON.stringify({ layout: 'packaged', version: '1.0.0', build: '1.0.0+test' }),
    );
    const layout = detectRuntimeLayout(bundle);
    const data = join(sandbox, 'data');
    const launch = serverLaunch({ dataDir: data, dataDirFlag: true, port: undefined, layout });

    expect(launch.command).toBe(join(resources, 'node', 'node.exe'));
    expect(launch.args).toEqual([join(bundle, 'main.mjs'), '--data-dir', data]);
    expect(launch.cwd).toBe(data);
    expect(launch.env).toEqual({
      NODE_COMPILE_CACHE: join(data, 'cache', 'node-compile'),
      TEMP: join(data, 'cache', 'tmp'),
      TMP: join(data, 'cache', 'tmp'),
    });
    expect(launch.folders).toEqual([join(data, 'cache', 'tmp')]);
  });
});
