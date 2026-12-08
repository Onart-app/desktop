import '../node-guard.ts';

import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import {
  AppError,
  ERROR_CODES,
  EXIT_CODES,
  PRODUCT_NAME,
  exitCodeForError,
} from '@onart/contracts';
import {
  KILL_TIMEOUT_MS,
  makeEngineRecordFile,
  makeLlmRecordFile,
  makeMcpRecordFile,
  makeWindowsProcessInfo,
  runPowerShellWithin,
  systemClock,
} from '@onart/infra';

import { loadConfig } from '../config.ts';
import { dataKeyOf } from '../data-key.ts';
import { runtimeLayout } from '../runtime-layout.ts';
import { parseLauncherArgs } from './args.ts';
import { makeLauncher } from './launcher.ts';
import { explorerBrowser } from './open-browser.ts';
import { pidFileStore } from './pid-file.ts';
import { reportCommand } from './report-command.ts';
import { isProcessAlive } from './process-alive.ts';
import { effectivePort } from './recorded-port.ts';
import { nodeServerSpawner } from './spawn-server.ts';
import { startLockStore } from './start-lock.ts';
import { httpStudioProbe } from './studio-probe.ts';

// `node apps/server/src/launcher/main.ts up [--open] | down [--force] | status | reap | report [--out <f>] [--data-dir <d>] [--port <n>]`:
// one JSON object on stdout, one human line on stderr, exit codes as the CLI's.
const run = async (): Promise<{ result: object; note: string }> => {
  const { command, open, force, out, ...overrides } = parseLauncherArgs(process.argv.slice(2));
  // Dev or packaged is decided here, once; a packaged build refuses to run without --data-dir.
  const layout = runtimeLayout();
  if (command === 'report') {
    // the report needs no studio and no valid config.json: it reads the data folder's files and its database read-only
    const written = await reportCommand(overrides, layout, out);
    return { result: written, note: `${PRODUCT_NAME} support report written: ${written.file.win}` };
  }
  const config = await loadConfig(overrides, layout);
  // `down` makes up to six process queries around its 45 s grace; each gets the short limit so the shell's wait for it fits.
  const processes = makeWindowsProcessInfo(
    command === 'down' || command === 'reap' ? runPowerShellWithin(KILL_TIMEOUT_MS) : undefined,
  );
  const records = pidFileStore(config.dataDir);
  // A pinned `--port` is taken as given; otherwise a live recorded server on an older port wins.
  const port =
    overrides.port === undefined
      ? await effectivePort({
          configured: config.listenPort,
          records,
          processes,
          isAlive: isProcessAlive,
        })
      : config.listenPort;
  const launcher = makeLauncher({
    port,
    dataKey: dataKeyOf(config.dataDir),
    processes,
    isAlive: isProcessAlive,
    spawner: nodeServerSpawner({
      dataDir: config.dataDir,
      // A packaged server has no default data dir: the flag is always passed (it is always set).
      dataDirFlag: overrides.dataDir !== undefined,
      port: overrides.port,
      layout,
    }),
    probe: httpStudioProbe(`http://127.0.0.1:${String(port)}`),
    records,
    lock: startLockStore({
      dataDir: config.dataDir,
      pid: process.pid,
      isAlive: isProcessAlive,
      clock: systemClock,
    }),
    browser: explorerBrowser,
    llm: makeLlmRecordFile(join(config.dataDir, 'run', 'llm.json')),
    engine: makeEngineRecordFile(join(config.dataDir, 'run', 'engine.json')),
    mcp: makeMcpRecordFile(join(config.dataDir, 'run', 'mcp.json')),
    clock: systemClock,
    sleep: (ms) => sleep(ms),
  });
  if (command === 'up') {
    const up = await launcher.up({ open });
    const verb = up.action === 'started' ? 'started' : 'already running';
    return { result: up, note: `${PRODUCT_NAME} ${verb} at ${up.url} (PID ${String(up.pid)})` };
  }
  if (command === 'down') {
    const down = await launcher.down({ force });
    return { result: down, note: `${PRODUCT_NAME} ${down.action} (PID ${String(down.pid)})` };
  }
  if (command === 'reap') {
    const reaped = await launcher.reap();
    return {
      result: reaped,
      note: `${PRODUCT_NAME} reaped: ${reaped.ended.join(', ') || 'nothing running'}`,
    };
  }
  const status = await launcher.status();
  return { result: status, note: `${PRODUCT_NAME} ${status.state} at ${status.url}` };
};

try {
  const { result, note } = await run();
  process.stdout.write(`${JSON.stringify(result)}\n`);
  process.stderr.write(`${note}\n`);
  process.exitCode = EXIT_CODES.ok;
} catch (error) {
  const failure =
    error instanceof AppError
      ? error
      : new AppError(
          ERROR_CODES.INTERNAL,
          `studio failed: ${error instanceof Error ? error.message : String(error)}`,
        );
  process.stdout.write(`${JSON.stringify({ error: failure.toPayload() })}\n`);
  process.stderr.write(`${PRODUCT_NAME}: ${failure.message}\n`);
  process.exitCode = exitCodeForError(failure.code);
}
