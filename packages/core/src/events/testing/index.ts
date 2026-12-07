// The events module's fake: an in-memory event bus on a clock.

import { EVENT_RETENTION, toEnvelope } from '../domain/event-envelope.ts';
import { eventWorkspaceOf } from '../domain/event-workspace.ts';

import type { EventPlaces } from '../domain/event-workspace.ts';
import type { EventBus, EventListener } from '../application/ports.ts';
import type { Clock } from '../../system/index.ts';
import type { StudioEvent } from '@onart/contracts';

/** An in-memory `EventBus`; `events` is what it keeps (at most `retain`, the newest). */
interface MemoryEventBus extends EventBus {
  readonly events: StudioEvent[];
}

/** What `bus` has published of one `type`, oldest first. */
export const eventsOfType = (bus: EventBus, type: StudioEvent['type']): StudioEvent[] =>
  bus.readAfter(0).filter((event) => event.type === type);

/** Builds an empty `MemoryEventBus`: ids from 1, times from `clock`; with `places` it stamps `workspaceId` as the stored bus does. */
export const makeMemoryEventBus = (
  clock: Clock,
  retain = EVENT_RETENTION,
  places?: EventPlaces,
): MemoryEventBus => {
  const events: StudioEvent[] = [];
  const listeners = new Set<EventListener>();
  const undelivered: StudioEvent[] = [];
  let delivering = false;
  let lastId = 0;
  return {
    events,
    publish: (draft) => {
      lastId += 1;
      const event = toEnvelope(
        lastId,
        clock.now().toISOString(),
        draft,
        places === undefined ? draft.workspaceId : eventWorkspaceOf(draft, places),
      );
      events.push(event);
      events.splice(0, Math.max(0, events.length - retain));
      undelivered.push(event);
      if (delivering) {
        return event; // published by a subscriber: delivered after the event it is on, so every subscriber hears id order
      }
      delivering = true;
      try {
        for (let next = undelivered.shift(); next !== undefined; next = undelivered.shift()) {
          for (const listener of [...listeners]) {
            try {
              listener(next);
            } catch {
              // A broken subscriber must not stop the others (EventBus contract).
            }
          }
        }
      } finally {
        delivering = false;
      }
      return event;
    },
    readAfter: (afterId) => events.filter((event) => event.id > afterId),
    bounds: () => {
      const oldest = events[0];
      const newest = events.at(-1);
      return oldest === undefined || newest === undefined
        ? undefined
        : { oldest: oldest.id, newest: newest.id };
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    subscriberCount: () => listeners.size,
  };
};
