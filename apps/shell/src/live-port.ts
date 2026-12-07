/**
 * A studio that moves its port while it runs (the port setting takes effect live): the old port stops answering, and the shell's
 * guards, health probe, API client and window must follow. The studio rewrites its run record with the new port, so the record is
 * the one place the shell asks; a navigation to another port of the studio's own host and a watch that gets no answer both go
 * through {@link PortFollow.moved}. Everything goes through ports.
 */
import type { RunRecordPort } from './ports.ts';
import type { ShellLog } from './shell-log.ts';

/** Asks whether the studio moved. */
export interface PortFollow {
  /**
   * The port the studio listens on when it is not the one the shell uses: the shell has taken it by the time this resolves.
   * Undefined when the studio did not move, or when there is no live record to say.
   */
  moved(): Promise<number | undefined>;
}

/** What following a port is made from. */
export interface PortFollowDeps {
  /** The studio's run record; a shell without one never follows. */
  readonly record: RunRecordPort | undefined;
  /** The port the shell uses now. */
  readonly current: () => number;
  /** Takes `port` as the studio's: the guards, the probe and the API client read it from now on. */
  readonly take: (port: number) => void;
  readonly log: ShellLog;
}

/** Makes the follow over the run record. */
export const createPortFollow = ({ record, current, take, log }: PortFollowDeps): PortFollow => ({
  moved: async () => {
    // A record that cannot be read now says nothing: the studio is taken to be where it was.
    const live = await record?.livePort().catch(() => undefined);
    if (live === undefined || live === current()) return undefined;
    take(live);
    log.info('port-followed', { port: live });
    return live;
  },
});
