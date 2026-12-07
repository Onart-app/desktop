/** One answer of the fake's skip route: honoured with these steps, or refused with the engine's reason. */
export type FakeSkip =
  | { readonly stepsDone: number; readonly stepsTotal: number }
  | { readonly refuse: 'not_running' | 'not_sampling' | 'too_early' | 'last_step' };

/** Honoured at 2 of 4. */
const DEFAULT_SKIP: FakeSkip = { stepsDone: 2, stepsTotal: 4 };

/** `GET /object_info/OnartSkippable`: the node's spec when the engine has the pack's node, else `{}` (what ComfyUI answers for a class it lacks). */
export const skipNodeInfo = (has: boolean | undefined): Record<string, unknown> =>
  has === true
    ? { OnartSkippable: { input: { required: { model: ['MODEL', {}] } }, output: ['MODEL'] } }
    : {};

/** What the skip route reads and changes of the fake's one prompt. */
export interface SkipTarget {
  /** True while the prompt waits for the engine (running, its tail held). */
  active: boolean;
  readonly promptId: string | undefined;
  /** The held tail of the recorded run. */
  pending: { type: string; data: Record<string, unknown> }[];
}

/**
 * `POST /onart/skip`: a prompt that is not the waiting one is `not_running`; otherwise the answer is the one the test scripted. An honoured
 * skip lets the held tail flow (the sampler stopped and the graph goes on to the save) after the engine's `onart.skipped`
 * message, which `send` delivers.
 */
export const answerSkip = (
  target: SkipTarget,
  body: unknown,
  send: (messages: SkipTarget['pending']) => void,
  plan: FakeSkip = DEFAULT_SKIP,
): { status: number; body: unknown } => {
  const promptId = (body as { prompt_id?: unknown } | undefined)?.prompt_id;
  if (typeof promptId !== 'string') {
    return { status: 400, body: { ok: false, reason: 'bad_request' } };
  }
  const refused = (reason: string) => ({
    status: 409,
    body: { ok: false, reason, steps_done: 0, steps_total: 0 },
  });
  if (!target.active || promptId !== target.promptId) {
    return refused('not_running');
  }
  if ('refuse' in plan) {
    return refused(plan.refuse);
  }
  const rest = target.pending;
  target.pending = [];
  target.active = false;
  const note = {
    type: 'onart.skipped',
    data: { prompt_id: promptId, steps_done: plan.stepsDone, steps_total: plan.stepsTotal },
  };
  setImmediate(() => {
    send([note, ...rest]);
  });
  return {
    status: 200,
    body: { ok: true, steps_done: plan.stepsDone, steps_total: plan.stepsTotal, already: false },
  };
};
