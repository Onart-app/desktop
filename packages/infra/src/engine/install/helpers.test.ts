import { describe, expect, it } from 'vitest';

import {
  atLeast,
  chooseUvCache,
  driveOf,
  isInside,
  locationProblem,
  parseRecord,
  parseVersion,
  renderTemplate,
  requirementNames,
  shown,
  withEnv,
} from './helpers.ts';

const RULES = {
  roots: ['C:\\Users\\me\\Documents\\ComfyUI', 'F:\\Shared\\models'],
  systemDrive: 'C:',
};

describe('paths', () => {
  it('reads the drive of absolute Windows paths only', () => {
    expect(driveOf('e:\\MyStudio')).toBe('E:');
    expect(driveOf('F:/uvcache/uv')).toBe('F:');
    expect(driveOf('\\\\server\\share')).toBeUndefined();
    expect(driveOf('engines\\comfy')).toBeUndefined();
  });

  it('compares containment without case and without prefix tricks', () => {
    expect(isInside('F:\\Shared\\models\\loras', 'f:\\shared\\MODELS')).toBe(true);
    expect(isInside('F:\\Shared\\models', 'F:\\Shared\\models\\')).toBe(true);
    expect(isInside('F:\\Shared\\models-copy', 'F:\\Shared\\models')).toBe(false);
  });
});

describe('locationProblem', () => {
  it('accepts the repo engine home and a cache on another drive', () => {
    expect(locationProblem('home', 'E:\\MyStudio\\engines\\comfy', RULES)).toBeUndefined();
    expect(locationProblem('uv cache', 'F:\\uvcache\\uv', RULES)).toBeUndefined();
  });

  it('refuses the system drive, also through a link', () => {
    expect(locationProblem('home', 'c:\\engine', RULES)).toMatch(/on C:/);
    expect(locationProblem('home', 'E:\\link', RULES, 'C:\\Users\\me\\x')).toMatch(/on C:/);
  });

  it('keeps no system drive to refuse when the install does not guard it', () => {
    const open = { ...RULES, systemDrive: undefined };
    expect(locationProblem('home', 'c:\\engine', open)).toBeUndefined();
    expect(locationProblem('home', 'E:\\link', open, 'C:\\Users\\me\\x')).toBeUndefined();
    expect(locationProblem('home', 'F:\\Shared\\models\\x', open)).toMatch(/read-only/);
  });

  it('refuses read-only roots, directly or through a link target', () => {
    expect(locationProblem('home', 'F:\\Shared\\models\\tools', RULES)).toMatch(/read-only/);
    expect(locationProblem('cache', 'E:\\m', RULES, 'F:\\Shared\\models\\x')).toMatch(
      /F:\\Shared\\models/,
    );
  });

  it('refuses UNC and relative paths', () => {
    expect(locationProblem('home', '\\\\nas\\engine', RULES)).toMatch(/local drive/);
  });
});

describe('chooseUvCache', () => {
  const home = 'E:\\MyStudio\\engines\\comfy';

  it('keeps UV_CACHE_DIR when it is off the system drive', () => {
    expect(chooseUvCache('F:\\uvcache\\uv', home, 'C:')).toEqual({
      dir: 'F:\\uvcache\\uv',
      source: 'UV_CACHE_DIR',
    });
  });

  it('keeps UV_CACHE_DIR on any drive when there is no system drive to keep off', () => {
    expect(chooseUvCache('c:\\Users\\me\\uv', home, undefined)).toEqual({
      dir: 'c:\\Users\\me\\uv',
      source: 'UV_CACHE_DIR',
    });
  });

  it('falls back to the engine home when unset, relative or on C:', () => {
    const fallback = { dir: `${home}\\.uv-cache`, source: 'home' };
    expect(chooseUvCache(undefined, home, 'C:')).toEqual(fallback);
    expect(chooseUvCache('  ', home, 'C:')).toEqual(fallback);
    expect(chooseUvCache('c:\\Users\\me\\AppData\\Local\\uv', home, 'C:')).toEqual(fallback);
    expect(chooseUvCache('cache\\uv', home, 'C:')).toEqual(fallback);
  });
});

describe('withEnv', () => {
  it('replaces names without case and drops undefined ones', () => {
    const env = withEnv(
      { Path: 'x', temp: 'C:\\t', VIRTUAL_ENV: 'v' },
      { TEMP: 'E:\\t', VIRTUAL_ENV: undefined },
    );
    expect(env).toEqual({ Path: 'x', TEMP: 'E:\\t' });
  });
});

describe('requirementNames', () => {
  it('normalizes names and skips comments, options and blank lines', () => {
    const text =
      'torch==2.10.0+cu130\r\n# comment\n\nPillow_SIMD>=1  # x\n--index-url u\nfoo.bar\n';
    expect([...requirementNames(text)]).toEqual(['torch', 'pillow-simd', 'foo-bar']);
  });
});

describe('renderTemplate', () => {
  it('fills placeholders and doubles single quotes', () => {
    expect(renderTemplate("base: '{{ROOT}}'", { ROOT: "E:\\it's" })).toBe("base: 'E:\\it''s'");
  });

  it('throws on a placeholder without a value', () => {
    expect(() => renderTemplate('{{MISSING}}', {})).toThrow(/MISSING/);
  });
});

describe('parseRecord', () => {
  it('returns JSON objects only', () => {
    expect(parseRecord('{"a": 1}')).toEqual({ a: 1 });
    expect(parseRecord('[1]')).toBeUndefined();
    expect(parseRecord('not json')).toBeUndefined();
  });
});

describe('tool versions', () => {
  it('reads x.y.z from git and uv banners', () => {
    expect(parseVersion('git version 2.52.0.windows.1')).toEqual([2, 52, 0]);
    expect(parseVersion('uv 0.11.23 (3cdf50e09 2026-06-19 x86_64-pc-windows-msvc)')).toEqual([
      0, 11, 23,
    ]);
    expect(parseVersion('no digits here')).toBeUndefined();
  });

  it('compares against a minimum, part by part', () => {
    expect(atLeast([0, 11, 23], '0.11.0')).toBe(true);
    expect(atLeast([0, 11, 0], '0.11.0')).toBe(true);
    expect(atLeast([0, 10, 99], '0.11.0')).toBe(false);
    expect(atLeast([2, 29, 9], '2.30.0')).toBe(false);
    expect(atLeast([3, 0, 0], '2.30.0')).toBe(true);
  });
});

describe('shown', () => {
  it('quotes arguments with spaces or quotes only', () => {
    expect(shown('git', ['-C', 'E:\\my dir', 'status'])).toBe('git -C "E:\\my dir" status');
  });
});
