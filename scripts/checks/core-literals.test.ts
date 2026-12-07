import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { coreOffences, forbiddenNames, offences } from './core-literals.ts';

const REPO = join(import.meta.dirname, '..', '..');

describe('core holds no adapter id or engine kind literal', () => {
  it('finds the names of every adapter', () => {
    const names = forbiddenNames(REPO);
    expect(names.contained).toEqual(expect.arrayContaining(['qwen-image-2.1', 'stub']));
    expect(names.exact).toEqual(expect.arrayContaining(['comfy', 'stub']));
  });

  it('catches a literal, a template part and an import, but not a comment', () => {
    const names = { contained: ['qwen-image-2.1', '@onart/stub', 'stub'], exact: ['comfy'] };
    const text = [
      '// the comfy engine and qwen-image-2.1 may be named here',
      "const kind = 'comfy';",
      'const id = `model ${kind} qwen-image-2.1`;',
      "import { x } from '@onart/stub';",
      "const fine = 'comfyish, stubborn';",
    ].join('\n');
    expect(offences('sample.ts', text, names)).toEqual([
      'sample.ts: "comfy"',
      'sample.ts: " qwen-image-2.1"',
      'sample.ts: "@onart/stub"',
    ]);
  });

  it('passes on packages/core/src', () => {
    expect(coreOffences(REPO)).toEqual([]);
  });
});
