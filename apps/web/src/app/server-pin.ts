import { HealthSchema } from '@onart/contracts';

/** Where the page remembers the server start it has reloaded for: one reload per server start, so a mismatch can never loop. */
const RELOADED_KEY = 'onart.reloaded-for';

/** What the check needs from the server's `GET /health`: which server start this is and which interface it serves. */
export interface ServerBuild {
  pid: number;
  /** The id of the interface the server serves; undefined from a server that names none. */
  web: string | undefined;
}

/** What {@link createServerPin} is built from. */
export interface ServerPinOptions {
  /** The stamp this page was built as; undefined (a dev server, a test) makes the check do nothing. */
  own: string | undefined;
  /** The server's answer now; undefined when it cannot be read (offline, a restart, another device without the password). */
  fetchBuild: () => Promise<ServerBuild | undefined>;
  /** The page's memory of the last reload, across the reload itself (`sessionStorage`); undefined when the browser keeps none, which forbids a reload. */
  memory: { read: () => string | null; write: (value: string) => void } | undefined;
  /** Reloads the page. */
  reload: () => void;
}

/** The page's check of the server it runs on. */
export interface ServerPin {
  /** Compares the page's build with the server's now; a mismatch reloads once per server start. */
  check: () => Promise<void>;
}

/**
 * An interface never runs on a server older than itself: the server serves the build it pinned at its start, so when the page's
 * build differs from the one the server names, a reload lands on the matching interface. The reload happens once per server
 * start (`pid` and its build), so a page that still differs after it stays as it is.
 */
export function createServerPin({ own, fetchBuild, memory, reload }: ServerPinOptions): ServerPin {
  return {
    check: async () => {
      if (own === undefined || memory === undefined) {
        return;
      }
      const server = await fetchBuild();
      if (server?.web === undefined || server.web === own) {
        return;
      }
      const start = `${String(server.pid)}:${server.web}`;
      if (memory.read() === start) {
        return;
      }
      memory.write(start);
      reload();
    },
  };
}

/** The server's `GET /health`; undefined for anything unreadable. */
async function fetchServerBuild(): Promise<ServerBuild | undefined> {
  try {
    const response = await fetch('/health', { cache: 'no-store' });
    const health = HealthSchema.safeParse(response.ok ? await response.json() : undefined);
    return health.success ? { pid: health.data.pid, web: health.data.web } : undefined;
  } catch {
    // offline or mid-restart: the check runs again when the stream resumes
    return undefined;
  }
}

/** The page's memory of its reload, in `sessionStorage`; undefined when the browser refuses it. */
function reloadMemory(): ServerPinOptions['memory'] {
  try {
    const storage = window.sessionStorage;
    return {
      read: () => storage.getItem(RELOADED_KEY),
      write: (value) => {
        storage.setItem(RELOADED_KEY, value);
      },
    };
  } catch {
    // storage is blocked: without a memory of the reload there is no telling a loop, so the page never reloads by itself
    return undefined;
  }
}

/** This page's check, on the real stamp, the server's `/health`, `sessionStorage` and `location`. */
export function serverPin(): ServerPin {
  return createServerPin({
    own: typeof __BUILD_STAMP__ === 'undefined' ? undefined : __BUILD_STAMP__,
    fetchBuild: fetchServerBuild,
    memory: reloadMemory(),
    reload: () => {
      location.reload();
    },
  });
}
