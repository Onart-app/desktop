import { watchRunningLog } from '@onart/infra';

/** The variable through which the launcher tells the server it started which file its stdout and stderr go to. */
export const CONSOLE_LOG_ENV = 'ONART_CONSOLE_LOG';

/**
 * Keeps the file the launcher pointed this process's console at within its size bound for as long as the process lives: the
 * launcher itself is gone by then, so the server watches its own log (`logged-child`'s watch, the same bound and one older
 * generation). Nothing is watched when the process was started another way (a terminal, a test). The variable is taken out of
 * `env` once read, so no child of the server inherits it and watches a file that is not its own.
 */
export const keepConsoleLog = (env: Record<string, string | undefined> = process.env): void => {
  const file = env[CONSOLE_LOG_ENV];
  Reflect.deleteProperty(env, CONSOLE_LOG_ENV);
  if (file !== undefined && file !== '') {
    watchRunningLog({}, file, () => false);
  }
};
