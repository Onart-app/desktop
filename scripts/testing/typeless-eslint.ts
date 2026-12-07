import { join } from 'node:path';

import { ESLint } from 'eslint';

import { withoutTypeInformation } from '../../eslint.config.ts';

/** The repo root: where `eslint.config.ts` lives. */
export const ROOT = join(import.meta.dirname, '..', '..');

/**
 * An ESLint over the repo's real `eslint.config.ts` that skips the typed parse. The typed blocks load the whole
 * TypeScript project for the first file (a minute under load); a test that asserts a rule needing no type
 * information gains nothing from it. The real config still decides every rule: this only appends
 * `withoutTypeInformation` (eslint.config.ts: typescript-eslint's `disableTypeChecked`, a parser without a project
 * and off only the rules whose meta says `requiresTypeChecking`). A test that asserts a type-aware rule builds a
 * plain `ESLint` instead.
 */
export function createTypelessEslint(): ESLint {
  return new ESLint({
    cwd: ROOT,
    overrideConfigFile: join(ROOT, 'eslint.config.ts'),
    overrideConfig: withoutTypeInformation,
    flags: ['unstable_native_nodejs_ts_config'],
  });
}

/** The ids of the rules that fire on `source` linted as the repo file `filePath` (only the text is linted). */
export async function ruleIdsOn(
  eslint: ESLint,
  filePath: string,
  source: string,
): Promise<string[]> {
  const [result] = await eslint.lintText(source, { filePath: join(ROOT, filePath) });
  return (result?.messages ?? []).flatMap((message) =>
    message.ruleId === null ? [] : [message.ruleId],
  );
}
