/**
 * The two locks on the agent flags: the flags
 * (`--agent-port`, `--instance` and its companions) work only in the repo's dev shell, which is the
 * dev bundle on the dev layout and not packaged. A release or installed shell given one stops with a
 * message. Pure; `main.ts` calls it with what it knows. No dev-only name appears here: this file ships.
 */
import type { ShellArgs } from './args.ts';

/** What `main.ts` knows about the shell it runs as. */
export interface ShellKind {
  /** True on the repo's dev layout (`shellResources` chose it, behind the dev bundle's constant). */
  readonly dev: boolean;
  /** `app.isPackaged`. */
  readonly packaged: boolean;
}

/** Whether the shell may serve the agent API and run as an instance: dev layout, and never packaged. */
export const agentAllowed = (kind: ShellKind): boolean => kind.dev && !kind.packaged;

/** The message for agent flags given to a shell that may not have them, or undefined when all is well. */
export const agentFlagsProblem = (args: ShellArgs, kind: ShellKind): string | undefined => {
  const asked = args.agentPort !== undefined || args.instance !== undefined;
  return asked && !agentAllowed(kind)
    ? 'the agent flags work only in the repo’s dev shell, not in an installed or release build'
    : undefined;
};
