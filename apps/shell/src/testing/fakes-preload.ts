/**
 * The renderer's end of the IPC, for the tests of the preload bridge: it keeps the listeners the preload registered, so a test can
 * push to them as the main process does. Only test files import this file.
 */

/** An IPC end that keeps the listeners the preload registered, so a test can push to them as the main process does. */
export const fakeIpc = () => {
  const listeners = new Map<string, Set<(event: unknown, ...args: unknown[]) => void>>();
  return {
    invoke: () => Promise.resolve({ ok: true }),
    on: (channel: string, listener: (event: unknown, ...args: unknown[]) => void) => {
      listeners.set(channel, (listeners.get(channel) ?? new Set()).add(listener));
    },
    removeListener: (channel: string, listener: (event: unknown, ...args: unknown[]) => void) => {
      listeners.get(channel)?.delete(listener);
    },
    count: (channel: string): number => listeners.get(channel)?.size ?? 0,
    /** Pushes `payload` the way `webContents.send` does: an event object first, then the payload. */
    push: (channel: string, payload: unknown): void => {
      for (const listener of listeners.get(channel) ?? [])
        listener({ sender: 'ipc-event' }, payload);
    },
  };
};
