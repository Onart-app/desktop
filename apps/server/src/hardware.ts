import { localModelFits, makeReadHardware } from '@onart/core';
import { makeDiskProbe, makeHardwareProbe, makeOsMemoryProbe, systemClock } from '@onart/infra';

import { engineHomeOf, installedEngine } from './engine-home.ts';
import { modelRoots } from './model-roots.ts';

import type { StudioConfig } from './config.ts';
import type { TrackedGpu } from './gpu-budget.ts';
import type { RuntimeLayout } from './runtime-layout.ts';
import type { SettingsStore } from './settings.ts';
import type { VariantPick } from './submit-support.ts';
import type { AdapterRegistry, GpuProbe, HardwareProbe, ReadHardware } from '@onart/core';
import type { Logger } from 'pino';

/** The doors of the hardware reader: the probe, and (for a test) how long a read stays fresh for a `refresh`. */
export interface HardwareDoor {
  /**
   * The probe, or how to make it once the studio can say where its engine folder and its models folder are now: the studio hands
   * the function the homes in force, so a probe made so follows a changed `paths.engine` or `paths.models` with no restart.
   */
  readonly probe:
    | HardwareProbe
    | ((engineHome: () => string, modelsHome: () => string | undefined) => HardwareProbe);
  /** In ms; ten seconds when absent. */
  readonly refreshWindowMs?: number | undefined;
}

/** What a studio with no hardware reader gets: every read learns nothing, so the studio assumes today's NVIDIA path. */
const unread: HardwareProbe = { read: () => Promise.resolve(null) };

/**
 * The reader of the PC's hardware for the studio the app runs, started without `--port`: PowerShell for the adapters, nvidia-smi,
 * `node:os` and the engine folder's drive. A process started with `--port` is a test, an agent's or a world's studio and gets
 * none, so it never runs PowerShell for a read of its own and a test never reports the machine it runs on. The engine folder
 * the drive is read for comes from the studio ({@link HardwareDoor.probe}), the config in force, not this start config.
 */
export const productionHardware = (config: StudioConfig): HardwareDoor | undefined =>
  config.portPinned
    ? undefined
    : {
        probe: (engineHome, modelsHome) =>
          makeHardwareProbe({
            engineHome,
            modelsHome,
            memory: makeOsMemoryProbe(),
            disks: makeDiskProbe(),
          }),
      };

/**
 * The budget local models are judged against after a fresh nvidia-smi reading: the reading keeps the last good total, so a
 * failed one changes nothing. What the files' fit marks and the catalog's rows read.
 */
export const freshBudgetMb =
  (gpu: GpuProbe, hardware: Pick<ReadHardware, 'budgetMb'>) => async (): Promise<number | null> => {
    await gpu.read();
    return hardware.budgetMb();
  };

/**
 * `system.hardware` over a fresh nvidia-smi reading, so the budget it reports is the card's now (a status gets the same by
 * reading the GPU before the hardware).
 */
export const freshReport =
  (gpu: GpuProbe, hardware: Pick<ReadHardware, 'report'>): ReadHardware['report'] =>
  async (input) => {
    await gpu.read();
    return hardware.report(input);
  };

/** What {@link buildHardware} is built from. */
export interface HardwareInputs {
  /** The live settings: their config is read at each use, so the engine folder follows `paths.engine` as it changes. */
  settings: Pick<SettingsStore, 'config'>;
  layout: RuntimeLayout;
  /** Reads the PC; absent, nothing is read (the facts stay unknown). */
  door: HardwareDoor | undefined;
  /** The GPU probe the studio reads; its last good total is the studio's one figure for an NVIDIA card. */
  tracked: Pick<TrackedGpu, 'lastGoodMb'>;
  /** The registered models; their manifests, as the adapters wrote them, are judged. */
  registered: AdapterRegistry;
  /** The studio's variant pick: the report names the variant a job loads, the user's choices and the files on disk included. */
  pick: VariantPick;
  log: Logger;
}

/**
 * The studio's ONE reader of the PC's hardware: the status, `system.hardware`, the install's torch build, the variant a model
 * loads and the catalog's marks all read it. It judges against the engine the home holds: the record read once per change, its files looked for at each judgement. The
 * first read starts here, in the background: nothing waits for it, and what is asked before it ends answers without facts.
 */
export const buildHardware = ({
  settings,
  layout,
  door,
  tracked,
  registered,
  pick,
  log,
}: HardwareInputs): ReadHardware => {
  const hardwareLog = log.child({ module: 'hardware' });
  const onError = (error: unknown): void => {
    hardwareLog.warn({ err: error }, 'cannot read the PC hardware');
  };
  const engineHome = (): string => engineHomeOf(settings.config(), layout);
  const modelsHome = (): string | undefined => modelRoots(settings.config())[0];
  const probe =
    typeof door?.probe === 'function' ? door.probe(engineHome, modelsHome) : door?.probe;
  const reader = makeReadHardware({
    probe: probe ?? unread,
    clock: systemClock,
    ...(door?.refreshWindowMs === undefined ? {} : { refreshWindowMs: door.refreshWindowMs }),
    installed: async () => (await installedEngine(engineHome()))?.torch ?? null,
    gpuTotalMb: tracked.lastGoodMb,
    judge: (budget) =>
      localModelFits(
        registered.list().map((adapter) => adapter.manifest),
        budget,
        (manifest, gpuTotalMb) => pick.variantsOf(manifest, manifest.id, gpuTotalMb),
      ),
    judgeKey: pick.key,
    onError,
  });
  pick.readCard(reader.computeCap);
  void reader.report().catch(onError);
  return reader;
};
