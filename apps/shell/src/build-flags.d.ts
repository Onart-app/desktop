/**
 * Constants the bundler replaces (`scripts/build-app/plan.ts` `SHELL_DEFINES`): `true` only in the
 * dev bundle `scripts/shell-dev.ts` writes, `false` in the release bundle. Code that reads it runs
 * from a bundle only; no test imports it.
 */

/** True in the dev bundle: the repo's dev layout and the agent API may exist. */
declare const ONART_AGENT: boolean;
