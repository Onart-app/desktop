/*
 * The one place that removes git's variables from an environment. Git exports `GIT_DIR`, `GIT_INDEX_FILE` and more
 * to a hook, and they beat any `cwd`: a process that kept them and ran git «in a temp folder» wrote into the real repository.
 * Nothing that runs a gate, a test or a harness command passes one on; only a caller that means one sets it itself.
 */

/**
 * The one `GIT_*` variable that stays: it names no repository, it stops git's climb to a parent folder. The tests' temp
 * folder lies inside the real repository, so `vitest.config.ts` sets it to that folder and a git run in a folder never
 * inited fails instead of finding the real repository above it.
 */
export const GIT_CEILING_VARIABLE = 'GIT_CEILING_DIRECTORIES';

/** Whether `name` is one of git's variables to drop (Windows reads names without regard to case). */
const isGitVariable = (name: string): boolean => {
  const upper = name.toUpperCase();
  return upper.startsWith('GIT_') && upper !== GIT_CEILING_VARIABLE;
};

/**
 * Deletes every `GIT_*` entry of `env` but {@link GIT_CEILING_VARIABLE} in place and returns it: `dropGitEnv(process.env)` cleans this process and the
 * children it starts, `dropGitEnv({ ...process.env })` a copy.
 */
export const dropGitEnv = <T extends Record<string, string | undefined>>(env: T): T => {
  for (const name of Object.keys(env)) {
    if (isGitVariable(name)) Reflect.deleteProperty(env, name);
  }
  return env;
};
