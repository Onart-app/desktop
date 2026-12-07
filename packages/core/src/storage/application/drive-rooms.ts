import type { DriveProbe, DriveRoom } from './ports.ts';
import type { Timers } from '../../system/index.ts';

/**
 * How long a call of `storage.usage` waits for a drive to say its room: a drive that does not answer (a share that went away) must not
 * hold the request, so past this the room last read stands.
 */
export const STORAGE_ROOM_WAIT_MS = 1_500;

/**
 * Reads a drive's room at each call, bounded in time: the answer when it comes within {@link STORAGE_ROOM_WAIT_MS}, the last room read
 * of that drive when it does not (`undefined` when there is none), `undefined` for a drive that says it cannot be read.
 */
export const makeDriveRooms = (
  probe: DriveProbe,
  timers: Timers,
): ((drive: string, path: string) => Promise<DriveRoom | undefined>) => {
  const last = new Map<string, DriveRoom>();
  return async (drive, path) => {
    if (drive === '') {
      return undefined;
    }
    const answer = await new Promise<DriveRoom | undefined | 'late'>((resolve) => {
      const cancel = timers.after(STORAGE_ROOM_WAIT_MS, () => {
        resolve('late');
      });
      probe.read(path).then(
        (room) => {
          cancel();
          resolve(room);
        },
        () => {
          cancel();
          resolve(undefined); // the drive cannot be read: no room is told
        },
      );
    });
    if (answer === 'late') {
      return last.get(drive);
    }
    if (answer === undefined) {
      last.delete(drive);
    } else {
      last.set(drive, answer);
    }
    return answer;
  };
};
