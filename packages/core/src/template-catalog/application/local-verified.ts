import type { LocalModel, LocalModels, LocalModelsDeps } from './local-models.ts';

/**
 * Which models that run have never drawn: asked of the frames once per state of the models and of the frames (a frame finishing with
 * one of them moves the state), never stored. Frames that cannot be read leave every model verified: a mark is never put on a guess.
 */
export function verifierOf(
  deps: LocalModelsDeps,
  current: () => readonly LocalModel[],
): Pick<LocalModels, 'unverified' | 'noteFrame'> {
  let frames = 0;
  let memo: { models: readonly LocalModel[]; frames: number; ids: ReadonlySet<string> } | undefined;
  const unverified = (): ReadonlySet<string> => {
    const models = current();
    if (memo?.models !== models || memo.frames !== frames) {
      const running = models.flatMap((model) => (model.entry === undefined ? [] : [model.id]));
      let drawn: ReadonlySet<string> = new Set(running);
      try {
        drawn = deps.drawn?.(running) ?? drawn;
      } catch (error) {
        deps.onError(error);
      }
      memo = { models, frames, ids: new Set(running.filter((id) => !drawn.has(id))) };
    }
    return memo.ids;
  };
  return {
    unverified,
    noteFrame: (model) => {
      if (unverified().has(model)) {
        frames += 1;
        deps.changed();
      }
    },
  };
}
