import type { ProcessFacts } from '../../processes/index.ts';
import type { AgentCall } from '@onart/contracts';

// The ports of the agent module: the call log's store, and what the supervisor of the MCP server needs
// from the machine. Not declared here: `ProcessInfo` (the machine's process table, from `core/engines`), `Clock` (`core/system`)
// and a sleep function (`(ms) => Promise<void>`).

/** The agents' call log, newest rows last inserted (infra: SQLite `agent_calls`). Synchronous, like the other stores. */
export interface AgentCallRepository {
  /** The row of a call id, or `undefined`. */
  find(id: string): AgentCall | undefined;
  /** Adds a row and gives it the next `seq`. */
  insert(row: Omit<AgentCall, 'seq'>): AgentCall;
  /** Replaces the changing fields of an existing row (not who, what or when it began). */
  update(row: AgentCall): void;
  /** At most `limit` rows with `seq` below `before` (absent = from the newest), newest first. */
  list(query: { readonly before?: number | undefined; readonly limit: number }): AgentCall[];
  /** Deletes the rows older than `notBefore` (by `startedAt`) and all but the newest `rows`. */
  prune(keep: { readonly rows: number; readonly notBefore: string }): void;
}

/** What to start: the program, its arguments and environment, and the file for its output. */
export interface McpLaunch {
  /** Absolute path of the program (the pinned `node.exe`). */
  readonly exe: string;
  /** Its arguments (the CLI entry, `mcp --http --port <p>`). */
  readonly args: readonly string[];
  /** Variables set on top of the studio's own (`ONART_URL`: the studio the child talks to). */
  readonly env: Readonly<Record<string, string>>;
  /** Absolute path of `data/logs/mcp.log`: stdout and stderr are appended to it. */
  readonly logFile: string;
}

/** A running MCP server process we started. */
export interface McpProcessHandle {
  readonly pid: number;
  /** Settles when the process ended; `code` is null when a signal or a kill ended it. Never rejects. */
  exited(): Promise<{ readonly code: number | null }>;
  /** Closes the child's stdin: its watchdog then ends it. Nothing is ever written to that pipe. */
  closeStdin(): void;
}

/** What a start gives back. */
export interface McpStarted {
  readonly handle: McpProcessHandle;
  /** The process as Windows describes it right after the spawn: what `mcp.json` records and a kill re-checks. */
  readonly facts: ProcessFacts;
}

/**
 * Spawns `onart mcp --http` (infra: hidden, stdin piped and held open, stdout and stderr appended to the log). It resolves
 * once the process exists, not when its port answers — `PortProbe` (core/processes) says that.
 * @throws {Error} when the program cannot be spawned.
 */
export interface McpLauncher {
  start(launch: McpLaunch): Promise<McpStarted>;
}

/** `data/run/mcp.json`: the server this data dir started, by the facts that identify it. Ours only if this record says so. */
export interface McpRecord {
  readonly pid: number;
  readonly facts: ProcessFacts;
  readonly port: number;
  /** UTC ISO-8601 with milliseconds. */
  readonly startedAt: string;
}

/** Reads and writes the record. `clear` leaves an empty record; a broken or missing one reads as `undefined`. */
export interface McpRecordStore {
  read(): Promise<McpRecord | undefined>;
  write(record: McpRecord): Promise<void>;
  clear(): Promise<void>;
}

/**
 * The user's PATH in the registry (`HKCU\Environment`; infra: Windows). The text is as stored: `%VARS%` stay unexpanded,
 * so writing it back changes nothing but what the caller changed.
 */
export interface UserPath {
  /** The stored text, or `undefined` when the user has no PATH value. @throws {Error} when the registry cannot be read. */
  read(): Promise<string | undefined>;
  /**
   * Stores `text` as the PATH (an expandable string) and tells running programs, so new terminals see it. `previous` is what
   * {@link UserPath.read} returned: a PATH that changed since is not overwritten.
   * @throws {Error} when it changed or the registry refuses the write.
   */
  write(text: string, previous: string | undefined): Promise<void>;
}

/**
 * The folder the `onart` command was last registered from (infra: `data/run/command.json`), kept between starts so an install that moved
 * can take its old entry off the user's PATH.
 */
export interface RegisteredFolder {
  /** The folder last put on the PATH; `undefined` before the first registration. */
  read(): Promise<string | undefined>;
  write(folder: string): Promise<void>;
}
