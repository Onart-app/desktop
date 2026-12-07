import { comfyDownloadBytes, llamaDownloadBytes, readEnginePins } from '@onart/infra';

import type { EventBus, ManageEnvironment } from '@onart/core';
import type { EngineDownloads, EnvironmentStatus, LlamaEngine, TorchBuild } from '@onart/contracts';

/** What the status carries besides the engine's own state: its folder, llama-server's last reading and what each download weighs. */
interface Facts {
  readonly home: string;
  readonly llama: LlamaEngine | undefined;
  readonly download: EngineDownloads | undefined;
}

/** `status` with the engine's folder in it and, once read, llama-server's state and the downloads' sizes. */
const withFacts = (status: EnvironmentStatus, facts: Facts): EnvironmentStatus => ({
  ...status,
  home: facts.home,
  ...(facts.llama === undefined ? {} : { llama: facts.llama }),
  ...(facts.download === undefined ? {} : { download: facts.download }),
});

/**
 * What each engine's download weighs, from the pins in `resources` (read at each call: a land may have changed them) and, for ComfyUI,
 * the torch build this PC gets (`build`). A size the pins do not hold is left out.
 */
export const downloadsOf = async (
  resources: string,
  build: () => Promise<TorchBuild>,
): Promise<EngineDownloads | undefined> => {
  const pins = await readEnginePins(resources).catch(() => undefined);
  if (pins === undefined) return undefined;
  const torch = await build().catch(() => undefined);
  const comfy = torch === undefined ? undefined : comfyDownloadBytes(pins, torch);
  const llama = llamaDownloadBytes(pins.llama);
  return comfy === undefined && llama === undefined
    ? undefined
    : {
        ...(comfy === undefined ? {} : { comfy }),
        ...(llama === undefined ? {} : { llama }),
      };
};

/**
 * The bus whose `environment.status` events carry the engine's folder, llama-server's last reading and what each download weighs, and the
 * wrapper that adds them to every status the procedures answer (each answer reads both afresh): the SPA caches them, so a status without
 * them would wipe them. The core knows none of them.
 */
export const withHome = (
  bus: EventBus,
  home: () => string,
  reads: {
    readonly llama: (() => Promise<LlamaEngine>) | undefined;
    readonly download: () => Promise<EngineDownloads | undefined>;
  },
): {
  bus: EventBus;
  answered: (use: ManageEnvironment) => ManageEnvironment;
  /** Keeps llama-server's latest state for the events of ComfyUI's own that come before the next reading. */
  remember: (state: LlamaEngine) => void;
} => {
  let llama: LlamaEngine | undefined;
  let download: EngineDownloads | undefined;
  const facts = (): Facts => ({ home: home(), llama, download });
  const answer = async (status: Promise<EnvironmentStatus>): Promise<EnvironmentStatus> => {
    const [now, read, sizes] = await Promise.all([status, reads.llama?.(), reads.download()]);
    llama = read ?? llama;
    download = sizes;
    return withFacts(now, facts());
  };
  return {
    remember: (state) => {
      llama = state;
    },
    bus: {
      ...bus,
      publish: (draft) =>
        bus.publish(
          draft.type === 'environment.status'
            ? { ...draft, data: withFacts(draft.data, facts()) }
            : draft,
        ),
    },
    answered: (use) => ({
      ...use,
      status: () => answer(use.status()),
      install: () => answer(use.install()),
      sync: () => answer(use.sync()),
      cancel: () => answer(use.cancel()),
    }),
  };
};
