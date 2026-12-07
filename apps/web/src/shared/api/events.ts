import { watch } from 'vue';

import type { WatchSource } from 'vue';

import { shownSide } from '../lib/index.ts';
import { isUnauthorized } from './access.ts';

import type { StudioClient } from './client.ts';
import type { StudioEvent } from '@onart/contracts';

/** What `startEventStream` needs: the client and where events and state changes go. */
export interface EventStreamOptions {
  client: StudioClient;
  /** Called for every event, in order. */
  onEvent: (event: StudioEvent) => void;
  /** Called when the stream is open again after a drop: events may have been missed. */
  onResumed: () => void;
  /** Called on every state change. */
  onState: (state: 'live' | 'reconnecting' | 'stopped') => void;
  /** Called with the id of every event received. */
  onLastEventId: (id: number) => void;
  /** Milliseconds to wait before reconnect attempt `n` (0-based). Default: 0.5 s doubling to 10 s. */
  retryDelay?: (attempt: number) => number;
  /**
   * Called when the studio answers the stream `UNAUTHORIZED` (this device must enter the password). The stream keeps
   * retrying with its backoff, so it is live again once the device has been let in.
   */
  onUnauthorized?: () => void;
  /**
   * A reading that changes when a call outside the stream found the backend gone: the open connection is dropped and opened again at once,
   * so a stream that looks live while its socket is dead says `reconnecting` (a connection that is fine resumes by id, unnoticed).
   */
  recheckOn?: WatchSource<unknown>;
}

/** Tells `onUnauthorized` when `error` is the studio's "enter the password first" (an abort is not). */
const tellRefused = (error: unknown, onUnauthorized: (() => void) | undefined): void => {
  if (isUnauthorized(error)) {
    onUnauthorized?.();
  }
};

const defaultRetryDelay = (attempt: number): number => Math.min(10_000, 500 * 2 ** attempt);

/** Resolves after `ms`, or at once when `signal` aborts. */
const sleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done(): void {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done);
  });

/**
 * Follows the studio's `events` stream through the oRPC client until the
 * returned function is called. After a drop it reconnects with backoff, resuming from the
 * last event id it saw (the `Last-Event-ID` header), and calls `onResumed` so the caller can
 * refetch what an event gap may have hidden.
 *
 * @returns A function that stops the stream.
 */
export function startEventStream(options: EventStreamOptions): () => void {
  const { client, onEvent, onResumed, onState, onLastEventId } = options;
  const retryDelay = options.retryDelay ?? defaultRetryDelay;
  const controller = new AbortController();
  const { signal } = controller;
  // A function, not `signal.aborted`: TypeScript would take the flag as unchanged across awaits.
  const stopped = (): boolean => signal.aborted;
  /** The open connection: the window's side is part of its request, so a change of side ends it and the next one carries the new side. */
  let connection = new AbortController();
  const stopSide = watch(
    shownSide,
    () => {
      connection.abort();
    },
    { flush: 'sync' },
  );
  const stopRecheck =
    options.recheckOn === undefined
      ? undefined
      : watch(
          options.recheckOn,
          () => {
            connection.abort();
          },
          { flush: 'sync' },
        );

  const follow = async (): Promise<void> => {
    let lastEventId: string | undefined;
    let attempt = 0;
    let dropped = false;
    while (!stopped()) {
      connection = new AbortController();
      const own = connection;
      const link = AbortSignal.any([signal, own.signal]);
      try {
        const events = await client.events(
          undefined,
          lastEventId === undefined ? { signal: link } : { signal: link, lastEventId },
        );
        attempt = 0;
        onState('live');
        if (dropped) {
          onResumed();
        }
        for await (const event of events) {
          lastEventId = String(event.id);
          onLastEventId(event.id);
          onEvent(event);
        }
      } catch (error) {
        // A refused or broken stream is retried below; an abort ends the loop.
        tellRefused(error, options.onUnauthorized);
      }
      if (stopped()) {
        break;
      }
      if (own.signal.aborted) {
        // a change of side, not a drop: connect again at once and resume by id; the window re-reads what the side changed
        attempt = 0;
        continue;
      }
      dropped = true;
      onState('reconnecting');
      await sleep(retryDelay(attempt), signal);
      attempt += 1;
    }
    onState('stopped');
  };
  void follow();

  return () => {
    stopSide();
    stopRecheck?.();
    controller.abort();
  };
}
