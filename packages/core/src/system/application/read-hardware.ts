import { localBudgetMb, localTier, pickTorchBuild } from '../domain/local-diffusion.ts';

import type { InstalledTorch, TorchPick } from '../domain/local-diffusion.ts';
import type { Clock, HardwareProbe } from './ports.ts';
import type {
  HardwareFacts,
  HardwareInput,
  HardwareReport,
  HardwareSummary,
  ModelFit,
} from '@onart/contracts';

/** How long a read stays fresh for a `refresh`: a second ask inside the window answers the first read, in ms. */
export const HARDWARE_REFRESH_WINDOW_MS = 10_000;

/** What {@link makeReadHardware} stands on. */
export interface ReadHardwareDeps {
  readonly probe: HardwareProbe;
  readonly clock: Clock;
  /** The engine's record of the torch it runs on; null while no engine is installed. */
  readonly installed: () => Promise<InstalledTorch | null>;
  /** The diffusion card's last good total memory in MiB (nvidia-smi, or on AMD and Intel the running engine's device list); null until a reading has one. */
  readonly gpuTotalMb: () => number | null;
  /** How each local diffusion model fits a budget: the memory a GPU offers and the PC's RAM, both in MiB. */
  readonly judge: (budget: {
    gpuTotalMb: number | null;
    ramTotalMb: number | null;
  }) => readonly ModelFit[];
  /**
   * What `judge` reads besides the budget (the user's variant choices, the files on disk), as a string that changes with it: the
   * models are judged again when it does. Absent, they are judged only when the PC, the engine record or the NVIDIA figure changes.
   */
  readonly judgeKey?: () => string;
  /** How long a read stays fresh for a `refresh`, in ms; {@link HARDWARE_REFRESH_WINDOW_MS} when absent. */
  readonly refreshWindowMs?: number;
  /** Hears why a read or the engine record failed; the answer is then built from what is known. */
  readonly onError?: (error: unknown) => void;
}

/** The hardware as the studio reads it. */
export interface ReadHardware {
  /**
   * The whole read: the facts, the torch build, the tier, the warnings and how each model fits. It answers the last read; with
   * `refresh` it reads the PC again unless that was done in the last {@link HARDWARE_REFRESH_WINDOW_MS}.
   */
  readonly report: (input?: HardwareInput) => Promise<HardwareReport>;
  /** The short read for `system.status`, from the last read; undefined until a read has learned the facts (a failed read says nothing). */
  readonly summary: () => Promise<HardwareSummary | undefined>;
  /** The GPU memory local models are judged against now, from what was last read; null when there is none. Synchronous. */
  readonly budgetMb: () => number | null;
  /**
   * The NVIDIA compute capability (8.6) of the card the studio would use, the last one any read learned (a read with nvidia-smi down lists the card
   * without it, and what the card runs must not flip for that); null until one did, or not NVIDIA. Synchronous.
   */
  readonly computeCap: () => number | null;
  /** The torch build an install would use, from a fresh read (within the window); never a refusal. */
  readonly pick: () => Promise<TorchPick>;
}

/** What a judgement is: the summary and how each model fits. */
interface Judgement {
  readonly summary: HardwareSummary;
  readonly models: readonly ModelFit[];
}

/** Judges the PC against the engine's record; the same facts, record and NVIDIA figure are judged once. */
const makeJudge = (deps: Pick<ReadHardwareDeps, 'judge' | 'judgeKey' | 'gpuTotalMb'>) => {
  let kept: { facts: HardwareFacts | null; key: string; value: Judgement } | undefined;

  const judgeOn = (facts: HardwareFacts | null, record: InstalledTorch | null): Judgement => {
    const pick = pickTorchBuild(facts);
    const build = record?.build ?? pick.build;
    const budgetMb = localBudgetMb({
      pick,
      installed: record,
      gpuTotalMb: deps.gpuTotalMb(),
    });
    const models = deps.judge({ gpuTotalMb: budgetMb, ramTotalMb: facts?.ramMb ?? null });
    const tier = localTier({
      facts,
      build,
      installed: record,
      budgetMb,
      fits: models.map((model) => model.fit),
    });
    const summary: HardwareSummary = {
      build,
      tier,
      budgetMb,
      device: pick.gpu === null ? null : { vendor: pick.gpu.vendor, name: pick.gpu.name },
      warnings: [...pick.warnings],
    };
    return { summary, models };
  };

  return (facts: HardwareFacts | null, record: InstalledTorch | null): Judgement => {
    const key = JSON.stringify([record, deps.gpuTotalMb(), deps.judgeKey?.()]);
    if (kept?.facts !== facts || kept.key !== key) {
      kept = { facts, key, value: judgeOn(facts, record) };
    }
    return kept.value;
  };
};

/**
 * Builds the hardware reader. The PC is read once in the background by the first call, afresh by `refresh` and by `pick`
 * (before every install), and never otherwise: a read costs a second or two. A read that fails keeps the last good facts,
 * so one failed query never turns a known GPU into none.
 */
export const makeReadHardware = (deps: ReadHardwareDeps): ReadHardware => {
  let last: { facts: HardwareFacts | null; at: number } | undefined;
  let reading: Promise<void> | undefined;
  let installed: InstalledTorch | null = null;
  let computeCap: number | null = null;
  const windowMs = deps.refreshWindowMs ?? HARDWARE_REFRESH_WINDOW_MS;

  const readOnce = async (): Promise<void> => {
    let facts: HardwareFacts | null = null;
    try {
      facts = await deps.probe.read();
    } catch (error) {
      deps.onError?.(error);
    }
    last = { facts: facts ?? last?.facts ?? null, at: deps.clock.now().getTime() };
    computeCap = pickTorchBuild(last.facts).gpu?.computeCap ?? computeCap;
  };

  const factsOf = async (refresh: boolean): Promise<HardwareFacts | null> => {
    const stale =
      last === undefined || (refresh && deps.clock.now().getTime() - last.at >= windowMs);
    if (stale) {
      reading ??= readOnce().finally(() => {
        reading = undefined;
      });
      await reading;
    }
    return last?.facts ?? null;
  };

  const installedNow = async (): Promise<InstalledTorch | null> => {
    try {
      installed = await deps.installed();
    } catch (error) {
      deps.onError?.(error);
      installed = null;
    }
    return installed;
  };

  const judge = makeJudge(deps);
  const judged = async (facts: HardwareFacts | null) => judge(facts, await installedNow());

  return {
    report: async (input) => {
      const facts = await factsOf(input?.refresh === true);
      const { summary, models } = await judged(facts);
      return { ...summary, facts, models: [...models] };
    },
    summary: async () => {
      const facts = last?.facts ?? null;
      return facts === null ? undefined : (await judged(facts)).summary;
    },
    // not through the judgement: the judge may ask for this budget (the variants a model loads depend on it)
    budgetMb: () =>
      localBudgetMb({
        pick: pickTorchBuild(last?.facts ?? null),
        installed,
        gpuTotalMb: deps.gpuTotalMb(),
      }),
    computeCap: () => computeCap,
    pick: async () => pickTorchBuild(await factsOf(true)),
  };
};
