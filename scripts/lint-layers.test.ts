/**
 * The layer bans of eslint.config.ts still fire where they belong. A later config block that sets
 * `no-restricted-imports` replaces an earlier one for the files both match (flat config overrides,
 * it does not merge), so one broad block can silently switch the bans off.
 */
import { describe, expect, it } from 'vitest';

import { createTypelessEslint, ruleIdsOn } from './testing/typeless-eslint.ts';

// The layer rules need no type information: the typed parse is left out (testing/typeless-eslint.ts).
const eslint = createTypelessEslint();
const rulesOn = (filePath: string, source: string): Promise<string[]> =>
  ruleIdsOn(eslint, filePath, source);

describe('the ban on a wait in wall-clock milliseconds', () => {
  it.each([
    ['the SPA', 'apps/web/src/shared/lib/probe.test.ts', 'expect.poll(() => 1)'],
    ['the server', 'apps/server/src/probe.test.ts', 'vi.waitFor(() => undefined)'],
    ['a server scene', 'apps/server/src/testing/probe.ts', 'expect.poll(() => 1)'],
    ['core', 'packages/core/src/probe.test.ts', 'vi.waitFor(() => undefined)'],
    ['an adapter', 'adapters/stub/src/probe.test.ts', 'expect.poll(() => 1)'],
    ['the scripts', 'scripts/probe.test.ts', 'vi.waitFor(() => undefined)'],
  ])('refuses it in %s', async (_name, filePath, wait) => {
    const source = `import { expect, vi } from 'vitest';
void vi;
void expect;
void ${wait};
`;
    expect(await rulesOn(filePath, source)).toContain('no-restricted-properties');
  });
});

describe('the layer bans of the eslint config', () => {
  it.each([
    ['core', 'packages/core/src/index.ts', "import { readFileSync } from 'node:fs';\n"],
    ['an adapter', 'adapters/stub/src/index.ts', "import { readFileSync } from 'node:fs';\n"],
    ['contracts', 'packages/contracts/src/index.ts', "import { join } from 'node:path';\n"],
    [
      'a shell file that is not an entry',
      'apps/shell/src/guards.ts',
      "import { app } from 'electron';\n",
    ],
  ])('refuses the import in %s', async (_name, filePath, source) => {
    expect(await rulesOn(filePath, `${source}export const probe = 1;\n`)).toContain(
      'no-restricted-imports',
    );
  });

  it.each(['electron-ports', 'electron-agent'])(
    'lets the shell’s Electron binding %s import electron',
    async (name) => {
      const rules = await rulesOn(
        `apps/shell/src/${name}.ts`,
        "import { app } from 'electron';\nexport const probe = app;\n",
      );
      expect(rules).not.toContain('no-restricted-imports');
    },
  );
});

describe('the layers of the agent CLI (apps/agent-cli)', () => {
  it('lets it import contracts', async () => {
    const rules = await rulesOn(
      'apps/agent-cli/src/layout.ts',
      "import { PathPairSchema } from '@onart/contracts';\nexport const probe = PathPairSchema;\n",
    );
    expect(rules).not.toContain('boundaries/dependencies');
  });

  it.each([
    ['the server app', "import '../../server/src/launcher/main.ts';\n"],
    ['the shell app', "import '../../shell/src/args.ts';\n"],
    ['infra', "import '../../../packages/infra/src/index.ts';\n"],
  ])('refuses an import of %s', async (_name, source) => {
    const rules = await rulesOn(
      'apps/agent-cli/src/layout.ts',
      `${source}export const probe = 1;\n`,
    );
    expect(rules).toContain('boundaries/dependencies');
  });
});
