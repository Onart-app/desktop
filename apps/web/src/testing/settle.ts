import { vi } from 'vitest';

/** More than the longest settle window of a control that ignores a press right after its state changed (about 400 ms). */
const PAST_SETTLE_MS = 1000;

/**
 * Moves the clock past the window in which a download icon, a status row's button or the like ignores a press (it stands under the
 * pointer of the press that changed it), so the next click of a test counts. Only `Date` is faked, so waiting on the event loop still works;
 * `useSectionHarness` brings the real clock back after the test.
 */
export function pastSettle(): void {
  if (!vi.isFakeTimers()) {
    vi.useFakeTimers({ toFake: ['Date'] });
  }
  vi.setSystemTime(Date.now() + PAST_SETTLE_MS);
}
