/** How a test or a scene waits for something that happens in the background (downloads, the filler, a supervisor's stop). */
export interface PollOptions {
  /** How long to keep looking before giving up; a wait that includes a supervisor's own 5 s grace periods needs more. */
  readonly limitMs?: number;
  /** The pause between two looks. */
  readonly stepMs?: number;
}

/**
 * Polls until `check` holds. The default limit is 20 s, under the 30 s test timeout (`HANG_DETECTORS` in the root `vitest.config.ts`): a wait that
 * fails names what it waited for, instead of the test timing out unnamed. A wait that must outlast it (a supervisor's own
 * grace periods) passes a larger `limitMs` and a test timeout to match.
 * @throws {Error} `timed out waiting for <what>` when the limit passes.
 */
export const waitFor = async (
  check: () => boolean | Promise<boolean>,
  what: string,
  { limitMs = 20_000, stepMs = 25 }: PollOptions = {},
): Promise<void> => {
  const deadline = Date.now() + limitMs;
  while (!(await check())) {
    if (Date.now() > deadline) {
      throw new Error(`timed out waiting for ${what}`);
    }
    await new Promise((resolve) => setTimeout(resolve, stepMs));
  }
};
