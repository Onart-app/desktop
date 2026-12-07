import './node-guard.ts';

import { PRODUCT_NAME } from '@onart/contracts';
import { makeWindowsRecycler } from '@onart/infra';

import { createApp } from './create-app.ts';
import { productionHardware } from './hardware.ts';
import { productionNetwork } from './lan-control.ts';
import { keepConsoleLog } from './launcher/console-log.ts';
import { movingRunRecord, pidFileStore, updateRecordedPort } from './launcher/pid-file.ts';
import { productionLlm } from './llm-runtime.ts';
import { openMdnsSocket } from './mdns-socket.ts';
import { productionProcesses } from './memory-processes.ts';
import { productionTemplates } from './production-templates.ts';
import { productionMcp } from './mcp-runtime.ts';
import { loadProductionConfig } from './production-config.ts';
import { runtimeLayout } from './runtime-layout.ts';
import { serve } from './serve.ts';
import { serverExitCodeFor } from './server-exit.ts';
import { productionStorage } from './storage.ts';
import { productionUpdate } from './update.ts';

// The studio process: `node apps/server/src/main.ts [--data-dir <dir>] [--port <n>]`.
try {
  // Dev or packaged is decided here, once; a packaged build refuses to start without --data-dir.
  const layout = runtimeLayout();
  keepConsoleLog(); // its console file stays within the bound over a run of days
  const config = await loadProductionConfig(process.argv.slice(2), layout);
  // `system.shutdown` (studio down) has stopped the app: the process exits 0. Only a studio started without `--port` (the
  // user's own) gets the launcher that can start llama-server and `onart mcp --http`; tests, agents and worlds pin a port and get none.
  // The process table of the RAM figures only reads, so every studio this process starts gets the real one.
  const records = movingRunRecord();
  const app = createApp(config, {
    layout,
    onShutdown: () => process.exit(0),
    // an installed engine behind the app's pin updates by itself, in the user's studio only
    followEnginePin: !config.portPinned,
    // everything that reads or writes the data folder is built again for each folder the studio switches to
    bound: (folder) => ({
      hardware: productionHardware(folder),
      templates: productionTemplates(folder),
      llm: productionLlm(folder),
      mcp: productionMcp(folder),
      processes: productionProcesses(folder),
      storage: productionStorage(folder),
      update: productionUpdate(folder, layout),
      network: productionNetwork(folder),
      onPort: (port) => updateRecordedPort(pidFileStore(folder.dataDir), process.pid, port),
    }),
    loadConfig: (dataDir) =>
      loadProductionConfig(
        [
          '--data-dir',
          dataDir,
          ...(config.portPinned ? ['--port', String(config.listenPort)] : []),
        ],
        layout,
      ),
    runRecord: {
      release: records.release,
      claim: async (dataDir, port) => {
        await records.claim(dataDir, port);
        // the process stands in the folder it serves (a packaged server's working folder is its data folder), so the one it left can be moved
        process.chdir(layout.serverCwd(dataDir));
      },
    },
    // the Recycle Bin a file he placed by hand ends in; every test world brings a fake one
    deletion: { recycler: makeWindowsRecycler() },
    mdns: openMdnsSocket,
  });
  const running = await serve(app);
  process.stdout.write(
    `${PRODUCT_NAME} ${layout.version} listening on ${running.url} (data: ${config.dataDir})\n`,
  );
} catch (error) {
  process.stderr.write(
    `${PRODUCT_NAME} server: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  // 1, or the code of a failure the launcher reports by name (a database of a newer version).
  process.exitCode = serverExitCodeFor(error);
}
