import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { HMR_ORIGIN, HMR_PAGE, HMR_PORT, hmrFlagProblem, pageOrigins } from './hmr.ts';

import type { ShellArgs } from './args.ts';

const PLAIN: ShellArgs = {
  dataDir: undefined,
  port: undefined,
  agentPort: undefined,
  instance: undefined,
  hmr: undefined,
};
const HMR: ShellArgs = { ...PLAIN, hmr: true };

describe('the hot reload constants', () => {
  it('name the Vite dev server of apps/web, which the repo’s vite.config.ts binds', () => {
    expect(HMR_ORIGIN).toBe('http://127.0.0.1:9242');
    expect(HMR_PAGE).toBe('http://127.0.0.1:9242/app/');
    const config = readFileSync(
      join(import.meta.dirname, '..', '..', 'web', 'vite.config.ts'),
      'utf8',
    );
    expect(config).toContain(`port: ${String(HMR_PORT)}`);
    expect(config).toContain("base: '/app/'");
  });
});

describe('hmrFlagProblem (the first lock)', () => {
  it('allows --hmr only in the dev shell that is not packaged', () => {
    expect(hmrFlagProblem(HMR, { dev: true, packaged: false })).toBeUndefined();
    for (const kind of [
      { dev: false, packaged: false },
      { dev: false, packaged: true },
      { dev: true, packaged: true },
    ]) {
      expect(hmrFlagProblem(HMR, kind)).toContain('dev shell');
    }
  });

  it('refuses it on an app instance', () => {
    const instance = {
      name: 'a',
      scale: 1,
      width: 1440,
      height: 900,
      browser: false,
      idleMin: 30,
    };
    expect(hmrFlagProblem({ ...HMR, instance }, { dev: true, packaged: false })).toContain(
      'instance',
    );
  });

  it('has nothing to say without the flag', () => {
    expect(hmrFlagProblem(PLAIN, { dev: false, packaged: true })).toBeUndefined();
  });
});

describe('pageOrigins', () => {
  it('is the studio’s origin alone without hmr, and follows its port', () => {
    let studio = 'http://127.0.0.1:9240';
    const origins = pageOrigins(() => studio, false);
    expect(origins()).toBe('http://127.0.0.1:9240');
    studio = 'http://127.0.0.1:9301';
    expect(origins()).toBe('http://127.0.0.1:9301');
  });

  it('adds the Vite server’s origin, and only it, with hmr', () => {
    expect(pageOrigins(() => 'http://127.0.0.1:9240', true)()).toEqual([
      'http://127.0.0.1:9240',
      HMR_ORIGIN,
    ]);
  });
});
