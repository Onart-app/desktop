import { studioOrigin } from './guards.ts';

/**
 * Where the studio is now. The port can change while the shell runs (the user sets `network.port`
 * and restarts the backend), so the health probe and the API client read the origin
 * from here at each call instead of keeping the one they were built with.
 */
export interface StudioEndpoint {
  port(): number;
  /** `http://127.0.0.1:<port>` of the current port. */
  origin(): string;
  set(port: number): void;
}

/**
 * The studio's port as the shell knows it now: the endpoint's when `config` has one (the one owner, which every start and every
 * followed move updates), else the config's own.
 */
export const livePort = (config: {
  readonly port: number;
  readonly endpoint?: StudioEndpoint | undefined;
}): number => config.endpoint?.port() ?? config.port;

/** A {@link StudioEndpoint} that starts at `port`. */
export const createStudioEndpoint = (port: number): StudioEndpoint => {
  let current = port;
  return {
    port: () => current,
    origin: () => studioOrigin(current),
    set: (next) => {
      current = next;
    },
  };
};
