import type { RunLauncher } from './launcher-process.ts';
import type { AgentChannel, Job } from '@onart/contracts';
import type { DataFolderReadPort } from '@onart/contracts/light';

/** What `onart` reads from and writes to: injected so tests run it in-process. */
export interface CliEnvironment {
  /** Process environment (`ONART_URL`, `WSL_DISTRO_NAME`). */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** The Windows cwd of the process (from WSL: translated by interop). */
  readonly cwd: string;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  /** Runs the launcher for `onart up` / `onart down`; tests pass a fake. */
  readonly launcher?: RunLauncher;
  /** Starts the app window for `onart window open`; tests pass a fake, so no test opens a real window. */
  readonly shell?: RunLauncher;
  /**
   * The studio's data dir: `run/studio.pid` there names the port of the running server when
   * `ONART_URL` is unset. Unset: the default port.
   */
  readonly dataDir?: string;
  /**
   * The folder an installed `onart` runs from (the Onart app's install folder), and the look at the disk it finds the studio's data
   * folder by when `--data-dir` is absent and `dataDir` unset; both unset in the repo.
   */
  readonly install?: { readonly folder: string; readonly look: DataFolderReadPort };
  /** Reads all of stdin as text (`--prompt-file -`); unset: stdin is unavailable. */
  readonly readStdin?: (() => Promise<string>) | undefined;
  /** This CLI runs from a linked worktree: `window open` never starts the app there, whose window would take the user's slot. */
  readonly worktree?: boolean;
  /** Milliseconds between two looks at the jobs of a `--wait`; default 1000. */
  readonly pollMs?: number;
  /** Milliseconds in the second that `--wait-timeout` counts; default 1000. A test that runs a wait out shrinks it, so it does not stand a real second. */
  readonly secondMs?: number;
  /**
   * No stderr: progress lines and notes go there only on a terminal, and an error is not echoed. `main.ts` sets it when stderr is
   * not a TTY (an agent reads stdout); unset (tests): stderr as before.
   */
  readonly quiet?: boolean;
  /** The channel of the call log's identity: `cli` (default), or `mcp` when the `onart` MCP tool runs a command in process. */
  readonly channel?: AgentChannel;
  /** Ends the command's studio calls and waits at once when aborted (the `onart` MCP tool: the call's cancellation). */
  readonly signal?: AbortSignal;
  /** Called on every poll of a waiting turn (the `onart` MCP tool's progress). */
  readonly onJobs?: (turnId: string, jobs: readonly Job[]) => void;
  /** The author a command signs with when it takes `--author` and none is given (the MCP door's default author). */
  readonly author?: string;
}
