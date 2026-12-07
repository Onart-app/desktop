import type { TemplateDoor } from './template-catalog.ts';

/**
 * What the catalog of templates holds back once the studio is stopping (its signal is aborted before the database closes): the
 * door whose store takes nothing, and the tell of a change that reaches nobody. `stopped` says whether the stop has begun;
 * `gated` makes a read of what a pass starts from answer nothing once it has, so no pass starts. The same mechanic as the GGUF
 * flag's `stopping`: no start after it, a result under way is dropped.
 */
export const stopGuard = (
  stopping: AbortSignal | undefined,
  door: TemplateDoor | undefined,
  onChanged: (() => void) | undefined,
): {
  readonly stopped: () => boolean;
  readonly gated: <T>(read: () => T | undefined) => () => T | undefined;
  readonly changed: () => void;
  readonly kept: TemplateDoor | undefined;
} => {
  const stopped = (): boolean => stopping?.aborted === true;
  return {
    stopped,
    gated: (read) => () => (stopped() ? undefined : read()),
    changed: () => {
      if (!stopped()) {
        onChanged?.();
      }
    },
    kept:
      door === undefined
        ? undefined
        : {
            ...door,
            store: {
              read: () => door.store.read(),
              commit: (catalog, keep) =>
                stopped() ? Promise.resolve() : door.store.commit(catalog, keep),
            },
          },
  };
};
