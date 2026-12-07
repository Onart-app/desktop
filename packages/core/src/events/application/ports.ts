import type { EventDraft } from '../domain/event-envelope.ts';
import type { StudioEvent } from '@onart/contracts';

/** Gets every event the bus publishes after it subscribed. */
export type EventListener = (event: StudioEvent) => void;

/** The ids the store keeps: the stored events are `oldest..newest`, with no gap. */
export interface EventBounds {
  oldest: number;
  newest: number;
}

/**
 * The studio's event bus: one stream of envelopes with a monotonic
 * id. Infra persists the last `EVENT_RETENTION` events in SQLite so a client resumes after a
 * reconnect; tests use `makeMemoryEventBus`.
 */
export interface EventBus {
  /**
   * Stamps the next id and the time and stores the event before it returns, so a subscriber never
   * misses an event that `readAfter` cannot see. A top-level publish hands the event to every
   * subscriber before it returns. One published from inside a listener is delivered after the
   * current fan-out, still within the outer `publish`, so every subscriber hears ids in order;
   * such a listener must not expect its own nested publish to have been heard when `publish` returns.
   */
  publish(draft: EventDraft): StudioEvent;
  /** The kept events with an id greater than `afterId`, oldest first. */
  readAfter(afterId: number): StudioEvent[];
  /** The oldest and the newest kept id, or `undefined` while the store holds no event. */
  bounds(): EventBounds | undefined;
  /** Adds a listener; the returned function removes it. A throwing listener harms no other. */
  subscribe(listener: EventListener): () => void;
  /** How many listeners are subscribed now (a stream that ended must have left). */
  subscriberCount(): number;
}
