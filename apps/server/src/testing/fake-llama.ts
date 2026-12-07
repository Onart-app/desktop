/**
 * A fake llama-server machine for the studio's tests and the test world: an `LlmLauncher` that "starts" a process
 * by listening on the `--port` it is given with a small in-process HTTP server (`/health`, `/v1/models`,
 * `/v1/chat/completions`), a probe, a log reader and a process table that agree with each other. Nothing is spawned, no
 * model is read, the GPU is never touched, and the port is whatever the test gave the runtime (never 9223–9232, 9240–9254 or
 * 9260–9289). Every chat request that reaches a fake process is kept, so a test can read the sampling and the model name a
 * call carried.
 */
import { createServer } from 'node:http';
import { json } from 'node:stream/consumers';

import { sendJson } from '@onart/infra/testing';

import type {
  LlmHealth,
  LlmLaunch,
  LlmLauncher,
  LlmLogReader,
  LlmProbe,
  LlmStarted,
  PortOwner,
  ProcessFacts,
  PortProbe,
  ProcessInfo,
} from '@onart/core';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';

/** How one start of the fake behaves; the scripts are used in order, then every start is ready at once. */
export interface FakeLlamaScript {
  /** The process prints this to the log and exits with code 1 before it listens (`out of memory`, …). */
  readonly failWith?: string;
  /** `/health` answers `loading` this many times, then `ready`. */
  readonly loadingPolls?: number;
}

/** One chat request that reached a fake process. */
export interface FakeChat {
  readonly port: number;
  readonly pid: number;
  /** The parsed JSON body. */
  readonly body: Record<string, unknown>;
  /** The arguments the process was started with. */
  readonly args: readonly string[];
}

/** One fake process. */
export interface FakeProcess {
  readonly pid: number;
  readonly port: number;
  readonly launch: LlmLaunch;
  readonly facts: ProcessFacts;
  /** True once it was ended: crashed, exited or killed. */
  exited: boolean;
}

/** The fake machine and the levers a test pulls. */
export interface FakeLlamaHost {
  readonly launcher: LlmLauncher;
  readonly probe: LlmProbe;
  readonly logs: LlmLogReader;
  readonly info: ProcessInfo;
  /** Listening is what the table's `portOwner` finds. */
  readonly portProbe: PortProbe;
  /** Every process started, in order. */
  readonly processes: FakeProcess[];
  /** Every chat request, in order. */
  readonly chats: FakeChat[];
  /** The ports whose slot erased (`POST /slots/0?action=erase`), in order: as llama-server, only one started with `--slot-save-path`. */
  readonly erased: number[];
  /** Behaviours of the next starts, in order. */
  readonly scripts: FakeLlamaScript[];
  /** Sets what a chat answers as the message text (it can change between calls). */
  setAnswer(text: string): void;
  /** While on, a chat request waits; {@link FakeLlamaHost.releaseChats} answers the waiting ones. */
  holdChats(on: boolean): void;
  /**
   * While on, a chat request answers 500 with the request's text in its error (as a server that echoes what it failed on).
   */
  failChats(on: boolean): void;
  /** Answers the chat requests that wait. */
  releaseChats(): void;
  /** How many chat requests wait. */
  readonly waitingChats: () => number;
  /** Ends the process on `port` as a crash would (exit code 139), closing its server. */
  crash(port: number): Promise<void>;
  /** Adds a process that is not ours, listening on `port` (the user's llama-server): it is never ended. */
  addForeign(facts: ProcessFacts, port: number): void;
  /** Pids a verified `terminate` ended. */
  readonly terminated: number[];
  /** Appends text to the log. */
  writeLog(text: string): void;
  /** Ends every process and closes every server. */
  close(): Promise<void>;
}

/** What a started fake process needs to answer. */
interface Live {
  readonly process: FakeProcess;
  readonly server: Server;
  readonly settle: (code: number | null) => void;
  /** Health polls so far. */
  polls: number;
  readonly loadingPolls: number;
}

const firstPid = 7100;

const portOf = (args: readonly string[]): number => Number(args[args.indexOf('--port') + 1]);

const bodyOf = (request: IncomingMessage): Promise<Record<string, unknown>> =>
  (json(request) as Promise<Record<string, unknown>>).catch(() => ({}));

const listen = (server: Server, port: number): Promise<void> =>
  new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });

/** The fake machine: the processes, the table that describes them, the log, and the knobs of the chat answer. */
class FakeLlama implements FakeLlamaHost {
  readonly processes: FakeProcess[] = [];
  readonly chats: FakeChat[] = [];
  readonly erased: number[] = [];
  readonly scripts: FakeLlamaScript[] = [];
  readonly terminated: number[] = [];
  readonly launcher: LlmLauncher = { start: (launch) => this.start(launch) };
  readonly probe: LlmProbe = { health: (port) => Promise.resolve(this.healthOf(port)) };
  readonly logs: LlmLogReader = {
    tail: (_file, fromOffset, maxBytes) =>
      Promise.resolve(
        fromOffset > this.log.length ? '' : this.log.slice(fromOffset).slice(-maxBytes),
      ),
  };
  readonly portProbe: PortProbe = {
    listening: (port) => Promise.resolve(this.listeners.has(port)),
  };
  readonly info: ProcessInfo = {
    describe: (pid) => Promise.resolve(this.table.get(pid)),
    portOwner: (port) => Promise.resolve(this.ownerOf(port)),
    tree: (pid) => {
      const facts = this.table.get(pid);
      return Promise.resolve(facts === undefined ? [] : [facts]);
    },
    terminate: (expected) => this.terminate(expected),
  };

  private readonly live = new Map<number, Live>();
  private readonly table = new Map<number, ProcessFacts>();
  private readonly listeners = new Map<number, number>();
  private readonly held = new Set<() => void>();
  private answer: string;
  private holding = false;
  private failing = false;
  private log = '';
  private nextPid = firstPid;

  constructor(answer: string) {
    this.answer = answer;
  }

  setAnswer(text: string): void {
    this.answer = text;
  }

  holdChats(on: boolean): void {
    this.holding = on;
  }

  failChats(on: boolean): void {
    this.failing = on;
  }

  releaseChats(): void {
    for (const release of [...this.held]) {
      release();
    }
  }

  waitingChats(): number {
    return this.held.size;
  }

  async crash(port: number): Promise<void> {
    const entry = [...this.live.values()].find((one) => one.process.port === port);
    if (entry !== undefined) {
      this.log += 'llama-server: segmentation fault\n';
      await this.end(entry, 139);
    }
  }

  addForeign(facts: ProcessFacts, port: number): void {
    this.table.set(facts.pid, facts);
    this.listeners.set(port, facts.pid);
  }

  writeLog(text: string): void {
    this.log += text;
  }

  async close(): Promise<void> {
    this.releaseChats();
    await Promise.all([...this.live.values()].map((entry) => this.end(entry, null)));
  }

  private healthOf(port: number): LlmHealth {
    const entry = [...this.live.values()].find((one) => one.process.port === port);
    if (entry === undefined) {
      return 'down';
    }
    entry.polls += 1;
    return entry.polls > entry.loadingPolls ? 'ready' : 'loading';
  }

  private ownerOf(port: number): PortOwner | undefined {
    const pid = this.listeners.get(port);
    return pid === undefined ? undefined : { pid, facts: this.table.get(pid) };
  }

  private async terminate(expected: ProcessFacts): Promise<'terminated' | 'gone' | 'mismatch'> {
    const current = this.table.get(expected.pid);
    if (current === undefined) {
      return 'gone';
    }
    if (current.startedAt !== expected.startedAt || current.exePath !== expected.exePath) {
      return 'mismatch';
    }
    this.terminated.push(expected.pid);
    const entry = this.live.get(expected.pid);
    if (entry === undefined) {
      this.table.delete(expected.pid);
    } else {
      await this.end(entry, null);
    }
    return 'terminated';
  }

  /** Ends a process (once): out of the tables, its exit settled, its server closed. */
  private async end(entry: Live, code: number | null): Promise<void> {
    const { process } = entry;
    if (process.exited) {
      return;
    }
    process.exited = true;
    this.table.delete(process.pid);
    this.live.delete(process.pid);
    if (this.listeners.get(process.port) === process.pid) {
      this.listeners.delete(process.port);
    }
    entry.settle(code);
    entry.server.closeAllConnections();
    await new Promise<void>((done) => {
      entry.server.close(() => {
        done();
      });
    });
  }

  private async start(launch: LlmLaunch): Promise<LlmStarted> {
    const script = this.scripts.shift() ?? {};
    this.nextPid += 1;
    const pid = this.nextPid;
    const port = portOf(launch.args);
    const facts: ProcessFacts = {
      pid,
      parentPid: 1,
      exePath: launch.exe,
      commandLine: [launch.exe, ...launch.args].join(' '),
      startedAt: new Date(Date.UTC(2026, 9, 19, 10, 0, 0, pid)).toISOString(),
    };
    const process: FakeProcess = { pid, port, launch, facts, exited: false };
    this.processes.push(process);
    const logOffset = this.log.length;
    let settle: (code: number | null) => void = () => undefined;
    const exited = new Promise<{ code: number | null }>((resolve) => {
      settle = (code) => {
        resolve({ code });
      };
    });
    const started = { handle: { pid, exited: () => exited }, facts, logOffset };
    if (script.failWith !== undefined) {
      this.log += `${script.failWith}\n`;
      process.exited = true;
      settle(1);
      return started;
    }
    const server = createServer((request, response) => {
      const entry = this.live.get(pid);
      if (entry === undefined) {
        response.writeHead(503).end();
      } else {
        this.serve(entry, request, response);
      }
    });
    await listen(server, port);
    this.live.set(pid, {
      process,
      server,
      settle,
      polls: 0,
      loadingPolls: script.loadingPolls ?? 0,
    });
    this.table.set(pid, facts);
    this.listeners.set(port, pid);
    return started;
  }

  private serve(entry: Live, request: IncomingMessage, response: ServerResponse): void {
    if (request.method === 'GET' && request.url === '/v1/models') {
      sendJson(response, 200, { object: 'list', data: [{ id: 'onart-llm', object: 'model' }] });
    } else if (request.method === 'POST' && request.url === '/v1/chat/completions') {
      void bodyOf(request).then((body) => {
        this.chat(entry.process, body, response);
      });
    } else if (request.method === 'POST' && request.url === '/slots/0?action=erase') {
      if (entry.process.launch.args.includes('--slot-save-path')) {
        this.erased.push(entry.process.port);
        sendJson(response, 200, { id_slot: 0, n_erased: 1 });
      } else {
        sendJson(response, 501, {
          error: { message: 'This server does not support slots action.' },
        });
      }
    } else {
      sendJson(response, 404, { error: { message: `no route ${request.url ?? ''}` } });
    }
  }

  /** Answers a chat request now, or when {@link releaseChats} runs while chats are held. */
  private chat(
    process: FakeProcess,
    body: Record<string, unknown>,
    response: ServerResponse,
  ): void {
    this.chats.push({ port: process.port, pid: process.pid, body, args: process.launch.args });
    if (this.failing) {
      const asked = JSON.stringify(body.messages ?? []);
      sendJson(response, 500, { error: { code: 500, message: `failed on ${asked}` } });
      return;
    }
    const answer = (): void => {
      sendJson(response, 200, {
        choices: [
          { index: 0, finish_reason: 'stop', message: { role: 'assistant', content: this.answer } },
        ],
      });
    };
    if (!this.holding) {
      answer();
      return;
    }
    const release = (): void => {
      this.held.delete(release);
      answer();
    };
    this.held.add(release);
    response.on('close', () => this.held.delete(release));
  }
}

/** Builds a fake llama-server machine with an empty log and no process. */
export const makeFakeLlamaHost = (init: { answer?: string } = {}): FakeLlamaHost =>
  new FakeLlama(init.answer ?? '<positive>A red fox in fresh snow at dawn.</positive>');
