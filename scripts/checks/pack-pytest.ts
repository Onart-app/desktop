import '../node-guard.ts';

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { mainTreeOf } from '../../apps/server/src/main-tree.ts';

/*
 * The gate's run of the engine node pack's own tests (`engines/comfy/custom_nodes/onart_ops/tests`, pytest). They need the main
 * tree's engine: its venv (torch, transformers, pytest) and its ComfyUI checkout, which only a PC with the engine installed has. Where either
 * is missing the run is skipped and says why in one line, so a skip is never silent; any failing test fails the step.
 * Run: `node scripts/checks/pack-pytest.ts`; the pack's code is the tree it is run from, the engine is the main tree's.
 */

/** The pack's tests, relative to `engines/comfy` of the tree under test. */
const TESTS = 'custom_nodes/onart_ops/tests';

/** What the step does: run pytest, or skip for a stated reason. */
export type PackTestPlan =
  | {
      readonly kind: 'run';
      readonly python: string;
      readonly cwd: string;
      readonly args: readonly string[];
      readonly env: Readonly<Record<string, string>>;
    }
  | { readonly kind: 'skip'; readonly reason: string };

/**
 * The step for the tree at `root`: pytest of the venv's python of the main tree's engine, started in this tree's `engines/comfy`
 * (so its pack is the one tested) with the main tree's ComfyUI checkout named for the tests that import the engine.
 * `exists` is the file check; a test replaces it.
 */
export const packTestPlan = (
  root: string,
  mainTree: string,
  exists: (path: string) => boolean = existsSync,
): PackTestPlan => {
  const engine = join(mainTree, 'engines', 'comfy');
  const python = join(engine, '.venv', 'Scripts', 'python.exe');
  const checkout = join(engine, 'ComfyUI');
  if (!exists(python)) {
    return {
      kind: 'skip',
      reason: `no engine venv at ${python}: the pack's tests need its torch and pytest`,
    };
  }
  if (!exists(join(checkout, 'nodes.py'))) {
    return {
      kind: 'skip',
      reason: `no ComfyUI checkout at ${checkout}: the pack's tests import the engine`,
    };
  }
  return {
    kind: 'run',
    python,
    cwd: join(root, 'engines', 'comfy'),
    args: ['-m', 'pytest', TESTS, '-q'],
    env: { ONART_COMFY_ROOT: checkout },
  };
};

/** Runs the step for the tree this script lies in; the exit code is pytest's (0 after a stated skip). */
const main = (): number => {
  const root = resolve(fileURLToPath(import.meta.url), '..', '..', '..');
  const plan = packTestPlan(root, mainTreeOf(root));
  if (plan.kind === 'skip') {
    process.stdout.write(`pack-pytest: skipped, ${plan.reason}\n`);
    return 0;
  }
  const run = spawnSync(plan.python, [...plan.args], {
    cwd: plan.cwd,
    env: { ...process.env, ...plan.env },
    stdio: 'inherit',
  });
  return run.status ?? 1;
};

if (import.meta.main) {
  process.exit(main());
}
