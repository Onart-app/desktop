import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { packTestPlan } from './pack-pytest.ts';

import type { PackTestPlan } from './pack-pytest.ts';

const skipReason = (plan: PackTestPlan): string => (plan.kind === 'skip' ? plan.reason : '');

/** A main tree of the test's own, laid out as an installed engine is; the real engine is never touched. */
let box: string;
let main: string;
let python: string;
let checkout: string;
beforeEach(() => {
  box = mkdtempSync(join(tmpdir(), 'pack-pytest-'));
  main = join(box, 'main');
  python = join(main, 'engines', 'comfy', '.venv', 'Scripts', 'python.exe');
  checkout = join(main, 'engines', 'comfy', 'ComfyUI');
  mkdirSync(join(main, 'engines', 'comfy', '.venv', 'Scripts'), { recursive: true });
  mkdirSync(checkout, { recursive: true });
});
afterEach(() => {
  rmSync(box, { recursive: true, force: true });
});

describe('the pack pytest step', () => {
  it('runs the lane’s pack tests with the main tree’s venv and ComfyUI checkout', () => {
    writeFileSync(python, '');
    writeFileSync(join(checkout, 'nodes.py'), '');
    expect(packTestPlan(join(box, 'lane'), main)).toEqual({
      kind: 'run',
      python,
      cwd: join(box, 'lane', 'engines', 'comfy'),
      args: ['-m', 'pytest', 'custom_nodes/onart_ops/tests', '-q'],
      env: { ONART_COMFY_ROOT: checkout },
    });
  });

  it('skips with a stated reason where the venv or the ComfyUI checkout is absent', () => {
    expect(skipReason(packTestPlan(join(box, 'lane'), main))).toContain('venv');
    writeFileSync(python, '');
    expect(skipReason(packTestPlan(join(box, 'lane'), main))).toContain('ComfyUI');
  });
});
