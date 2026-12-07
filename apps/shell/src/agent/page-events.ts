/**
 * The page's own events (load, navigation, crash, hang) as entries of the `/events` ring
 * `reload` waits on the `load` entry, so the ring is the one place that hears them.
 */
import type { AgentPageEvent, AgentPort } from '../ports.ts';
import type { Ring } from './ring.ts';
import type { ShellEvent } from './runtime.ts';

const eventOf = (event: AgentPageEvent): ShellEvent => {
  if ('url' in event) return { type: event.kind, detail: { url: event.url } };
  if ('reason' in event) return { type: event.kind, detail: { reason: event.reason } };
  return { type: event.kind };
};

/** Makes every event `window` reports an entry of `events`. */
export const recordPageEvents = (window: AgentPort, events: Ring<ShellEvent>): void => {
  window.onPageEvent((event) => {
    events.push(eventOf(event));
  });
};
