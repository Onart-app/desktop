import type { noticePage as ukSibling } from '../../uk/shell/notice-page.ts';
import type { Words } from '../../words.ts';

/** The English words of `shell/notice-page`. */
export const noticePage = {
  unknownProgram: 'an unknown program',
  portBusy: (port: number): string => `Port ${String(port)} is in use`,
  portHeldBy: (product: string, holder: string): string =>
    `It is held by ${holder}, not by ${product}.`,
  closeThatProgram: 'Close that program and try again.',
  portAnswers: (port: number, product: string, status: number | undefined): string =>
    `A program that is not ${product} answers at 127.0.0.1:${String(port)}${
      status === undefined ? '' : ` (HTTP ${String(status)})`
    }.`,
  closeIt: 'Close it and try again.',
  databaseNewerHeading: 'The database is newer than the app',
  databaseNewer: (product: string): string =>
    `A newer version of ${product} wrote it, and this build does not know some of the changes in it.`,
  databaseAdvice: 'Install the current version of the app. Do not change or delete the database.',
  migrationFailedHeading: 'The update could not be finished',
  migrationFailed: (product: string): string =>
    `The new version of ${product} could not carry the data over. The database and the settings were put back as they were before the update.`,
  migrationFailedWayBack: 'You can go back to the previous version or try to start again.',
  migrationFailedNoWayBack:
    'Try to start again. No previous version was kept: install it by hand if you need it.',
  timeoutHeading: (seconds: number): string =>
    `The backend did not answer within ${String(seconds)} s`,
  timeoutStopped: 'The backend started but did not become ready in time, and it was stopped.',
  timeoutLeftRunning:
    'The start took longer than the time allowed. The backend may still have started: try again in a minute.',
  busyHeading: 'The backend is still starting',
  busyBody: (product: string): string =>
    `Another start of ${product} is under way, or the backend is already running but does not answer. Nothing has been stopped.`,
  busyAdvice: 'Wait a minute and try again. If that does not help, restart the backend.',
  otherCopyHeading: (name: string): string => `${name} is running`,
  otherCopyAsk: 'Close it and open this one?',
  otherCopyBusy: (name: string, holds: string): string =>
    `${name} is busy${holds === '' ? '' : `: ${holds}`}. It does not close until it is done. Wait for it to finish, or close it yourself.`,
  otherCopyAnonymous: (name: string): string =>
    `${name} has an anonymous session with frames: closing it would delete them. End the session there, or keep the frames.`,
  otherCopyUnanswered: (name: string): string =>
    `${name} did not answer the request to close. Close it yourself.`,
  otherCopyHolds: {
    job: 'frames in progress',
    queue: 'frames in the queue',
    helper: 'an assistant call',
    download: 'file downloads',
    engine: 'the engine install',
    session: 'an anonymous session with frames',
  },
  buildMismatchHeading: 'A backend of another build is running',
  buildMismatch: (server: string, shell: string): string =>
    `Backend: <b>${server}</b>. This window: <b>${shell}</b>.`,
  buildMismatchAdvice: 'A restart stops this backend and starts it again from this build.',
  legacyBuild: 'an older build',
  failedHeading: (product: string): string => `${product} did not start`,
  stopFailedHeading: 'The backend did not stop',
  stopFailed: 'The stop did not finish in time, so the backend is probably still running.',
  leftoverNames: {
    studio: 'the backend',
    engine: 'ComfyUI',
    assistant: 'the local assistant',
    'agent-server': 'the agent server',
  },
  leftoverHeading: 'Not everything stopped',
  leftoverRunning: (names: readonly string[]): string =>
    `Still running: ${names.map((name) => `<b>${name}</b>`).join(', ')}.`,
  leftoverIfLeft: 'If you quit now, it keeps running and holds memory until it is stopped.',
  startFailed: (product: string): string => `${product} could not be started.`,
} satisfies Words<typeof ukSibling>;
