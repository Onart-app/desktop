import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  DEV_BUILD,
  DEV_LAYOUT_FILE,
  bundleResources,
  devResources,
  readBuildId,
  readTextIfThere,
  shellResources,
} from './resources.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'shell-res-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('bundleResources', () => {
  // node, the launcher, the marker and the icons are held in step with the build plan by scripts/build-app/plan.test.ts
  it('puts the install folder above the resources and the boot folder beside the shell', () => {
    const resources = bundleResources(join(dir, 'shell'));
    expect([resources.installDir, resources.bootDir]).toEqual([dirname(dir), join(dir, 'boot')]);
  });
});

describe('readBuildId', () => {
  const marker = (text: string): string => {
    mkdirSync(join(dir, 'server'), { recursive: true });
    const file = join(dir, 'server', 'runtime-layout.json');
    writeFileSync(file, text);
    return file;
  };

  it('reads the build id the bundle script stamped', () => {
    const file = marker(JSON.stringify({ layout: 'packaged', version: '1.0.0', build: '1.0.0+x' }));
    expect(readBuildId(file)).toBe('1.0.0+x');
  });

  it('names the file when it is missing, broken or has no build id', () => {
    expect(() => readBuildId(join(dir, 'missing.json'))).toThrow(/missing\.json/);
    expect(() => readBuildId(marker('{ nope'))).toThrow(/runtime-layout\.json/);
    expect(() => readBuildId(marker(JSON.stringify({ version: '1' })))).toThrow(/no build id/);
    expect(() => readBuildId(marker(JSON.stringify({ build: '' })))).toThrow(/no build id/);
  });
});

describe('the dev layout', () => {
  const REPO = 'E:\\MyStudio';
  const SHELL = join(REPO, '.cache', 'shell-dev', 'abc123def456', 'shell');
  const MARKER = join(REPO, '.cache', 'shell-dev', 'abc123def456', DEV_LAYOUT_FILE);
  const marker = (repo = REPO): string => JSON.stringify({ layout: 'dev', repo, build: DEV_BUILD });
  const reads = (files: Record<string, string>) => (file: string) => files[file];
  const input = (over: Partial<Parameters<typeof shellResources>[1]> = {}) => ({
    packaged: false,
    readText: reads({ [MARKER]: marker() }),
    exists: () => false,
    ...over,
  });

  it('devResources points at the repo’s own node, launcher, the dev icon set and the committed drag badge when the SPA is not built', () => {
    expect(devResources(REPO, MARKER, () => false)).toEqual({
      installDir: REPO,
      bootDir: join(REPO, '.cache', 'shell-dev', 'boot'),
      nodeExe: join(REPO, 'node_modules', '.bin', 'node.exe'),
      launcherMain: join(REPO, 'apps', 'server', 'src', 'launcher', 'main.ts'),
      markerFile: MARKER,
      appIcon: join(REPO, 'apps', 'web', 'public', 'icons', 'dev', 'app.ico'),
      trayIcons: {
        dark: join(REPO, 'apps', 'web', 'public', 'icons', 'dev', 'tray-dark.png'),
        light: join(REPO, 'apps', 'web', 'public', 'icons', 'dev', 'tray-light.png'),
      },
      dragIcon: join(REPO, 'apps', 'web', 'public', 'icons', 'drag-badge@2x.png'),
    });
  });

  it('devResources takes the drag badge of the SPA build when it exists, and keeps the dev icons', () => {
    const built = join(REPO, 'apps', 'web', 'dist', 'icons', 'app.ico');
    const resources = devResources(REPO, MARKER, (path) => path === built);
    expect(resources.appIcon).toBe(join(REPO, 'apps', 'web', 'public', 'icons', 'dev', 'app.ico'));
    expect(resources.dragIcon).toBe(
      join(REPO, 'apps', 'web', 'dist', 'icons', 'drag-badge@2x.png'),
    );
  });

  it('is chosen by the marker beside the shell folder', () => {
    const chosen = shellResources(SHELL, input());
    expect(chosen.dev).toBe(true);
    expect(chosen.resources).toEqual(devResources(REPO, MARKER, () => false));
  });

  it('is never chosen when the app is packaged, and the marker is not even read', () => {
    let reads = 0;
    const chosen = shellResources(SHELL, {
      ...input({ packaged: true }),
      readText: () => {
        reads += 1;
        return marker();
      },
    });
    expect(chosen).toEqual({ resources: bundleResources(SHELL), dev: false });
    expect(reads).toBe(0);
  });

  it('keeps the release layout when there is no marker', () => {
    expect(shellResources(SHELL, input({ readText: () => undefined }))).toEqual({
      resources: bundleResources(SHELL),
      dev: false,
    });
  });

  it('refuses a marker that is broken, says another layout, has a relative repo or lies about where it is', () => {
    const refuse = (text: string, pattern: RegExp, shell = SHELL): void => {
      expect(() => shellResources(shell, input({ readText: () => text }))).toThrow(pattern);
    };
    refuse('{ nope', /not JSON/);
    refuse(JSON.stringify({ layout: 'packaged', repo: REPO }), /layout "dev"/);
    refuse(JSON.stringify({ layout: 'dev' }), /absolute "repo"/);
    refuse(JSON.stringify({ layout: 'dev', repo: 'relative\\repo' }), /absolute "repo"/);
    // a marker copied to a shell that does not sit in <repo>/.cache/shell-dev
    refuse(marker(), /does not run from/, join('D:\\other', 'abc', 'shell'));
  });

  it('readTextIfThere answers undefined for a missing file and throws for the rest', () => {
    expect(readTextIfThere(join(dir, 'missing.json'))).toBeUndefined();
    writeFileSync(join(dir, 'there.json'), 'x');
    expect(readTextIfThere(join(dir, 'there.json'))).toBe('x');
    expect(() => readTextIfThere(dir)).toThrow();
  });
});
