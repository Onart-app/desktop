import { fakeMemory, fakeMemoryPart, STUB_PART } from './fake-memory.ts';
import { fakeSettingsStudio } from './settings-studio.ts';

import type {
  DevicesSettingsPatch,
  LlmSettingsPatch,
  MemoryPlacement,
  MemorySettings,
  MemorySettingsPatch,
} from '@onart/contracts';

/** The key of the fake studio's text encoder part. */
export const ENCODER = 'TextEnc:1111111111111111';
/** The same encoder on the processor: a part's key follows its loader's inputs, the device among them. */
export const ENCODER_ON_CPU = 'TextEnc:cccccccccccccccc';
/** The key of the fake studio's VAE part. */
export const VAE = 'Vae:2222222222222222';

/** The memory settings the fake studio starts with. */
export const MEMORY: MemorySettings = {
  autoLoad: { diffusion: false, llm: false, aux: false },
  groupWhere: { diffusion: 'auto', llm: 'auto', aux: 'auto' },
  places: {},
  idleToRamMinutes: 10,
  idleOutMinutes: 30,
  ramCapMb: null,
  vramCapMb: null,
};

/** A record of the three types with a patch laid over it. */
function overlay<T>(
  current: Record<'diffusion' | 'llm' | 'aux', T>,
  patch: Partial<Record<'diffusion' | 'llm' | 'aux', T | undefined>> | undefined,
): Record<'diffusion' | 'llm' | 'aux', T> {
  return {
    diffusion: patch?.diffusion ?? current.diffusion,
    llm: patch?.llm ?? current.llm,
    aux: patch?.aux ?? current.aux,
  };
}

/** The stored places after a patch, as the studio keeps them: a group's pick clears its entries, a key set to `null` or to its group's place leaves. */
function placesAfter(
  current: MemorySettings,
  patch: MemorySettingsPatch,
): MemorySettings['places'] {
  const groups = overlay<MemoryPlacement>(current.groupWhere, patch.groupWhere);
  const typeOf = (key: string): keyof MemorySettings['groupWhere'] =>
    key.startsWith('TextEnc') || key.startsWith('Vae') ? 'aux' : 'diffusion';
  const kept = Object.entries(current.places).filter(
    ([key]) => patch.groupWhere?.[typeOf(key)] === undefined,
  );
  const merged = new Map<string, MemoryPlacement>(kept);
  for (const [key, place] of Object.entries(patch.places ?? {})) {
    if (place === null || place === groups[typeOf(key)]) {
      merged.delete(key);
    } else {
      merged.set(key, place);
    }
  }
  return Object.fromEntries(merged);
}

/** The memory settings after a patch, as the studio keeps them. */
function memoryAfter(current: MemorySettings, patch: MemorySettingsPatch): MemorySettings {
  return {
    autoLoad: overlay<boolean>(current.autoLoad, patch.autoLoad),
    groupWhere: overlay<MemoryPlacement>(current.groupWhere, patch.groupWhere),
    places: placesAfter(current, patch),
    idleToRamMinutes:
      patch.idleToRamMinutes === undefined ? current.idleToRamMinutes : patch.idleToRamMinutes,
    idleOutMinutes:
      patch.idleOutMinutes === undefined ? current.idleOutMinutes : patch.idleOutMinutes,
    ramCapMb: patch.ramCapMb === undefined ? current.ramCapMb : patch.ramCapMb,
    vramCapMb: patch.vramCapMb === undefined ? current.vramCapMb : patch.vramCapMb,
  };
}

/** The encoders on the processor after a `devices` patch, as the studio keeps them: only the `cpu` entries. */
const onCpuAfter = (
  current: Record<string, 'gpu' | 'cpu'>,
  patch: DevicesSettingsPatch,
): Record<string, 'gpu' | 'cpu'> =>
  Object.fromEntries(
    Object.entries({ ...current, ...patch.textEncoder }).filter(([, device]) => device === 'cpu'),
  );

/** What the fake studio heard of `settings.set`, by the key it carried, and whether the next call is refused. */
interface Heard {
  sets: MemorySettingsPatch[];
  deviceSets: DevicesSettingsPatch[];
  llmSets: LlmSettingsPatch[];
  refuse: boolean;
}

/** `settings.set` of the fake studio: it keeps the patch, applies it and sends `settings.changed`. */
function answerSet(base: ReturnType<typeof fakeSettingsStudio>, heard: Heard) {
  const feed = base.gallery.studio;
  return ({
    memory,
    devices,
    llm,
  }: {
    memory?: MemorySettingsPatch;
    devices?: DevicesSettingsPatch;
    llm?: LlmSettingsPatch;
  }) => {
    if (llm !== undefined) {
      heard.llmSets.push(structuredClone(llm));
    }
    if (memory !== undefined) {
      heard.sets.push(structuredClone(memory));
    }
    if (devices !== undefined) {
      heard.deviceSets.push(structuredClone(devices));
    }
    if (heard.refuse) {
      heard.refuse = false;
      return Promise.reject(Object.assign(new Error('refused'), { code: 'INVALID_INPUT' }));
    }
    const current = base.settings.memory ?? MEMORY;
    base.settings = {
      ...base.settings,
      memory: memory === undefined ? current : memoryAfter(current, memory),
      ...(devices?.textEncoder === undefined
        ? {}
        : { devices: { textEncoder: onCpuAfter(base.settings.devices.textEncoder, devices) } }),
    };
    feed.emit({
      id: 1300 + heard.sets.length + heard.deviceSets.length,
      type: 'settings.changed',
      at: '2026-10-24T10:00:00.000Z',
      data: structuredClone(base.settings),
    });
    return Promise.resolve(structuredClone(base.settings));
  };
}

/** A fake studio that answers `settings.set` for `memory`: it keeps the patch, applies it and sends `settings.changed`. */
export function memoryStudio(
  extraParts: ReturnType<typeof fakeMemoryPart>[] = [],
  encoder: Partial<ReturnType<typeof fakeMemoryPart>> = {},
) {
  const base = fakeSettingsStudio();
  base.settings = { ...base.settings, memory: MEMORY };
  const feed = base.gallery.studio;
  const heard: Heard = { sets: [], deviceSets: [], llmSets: [], refuse: false };
  const client = feed.client as unknown as Record<string, Record<string, unknown>>;
  /** The encoder as the studio lists it: an encoder that may use the processor has another key there, and names the one on the video card. */
  const encoderPart = () => {
    const [model] = encoder.models ?? [];
    const onCpu =
      encoder.cpuAllowed === true &&
      model !== undefined &&
      base.settings.devices.textEncoder[model] === 'cpu';
    return fakeMemoryPart({
      key: onCpu ? ENCODER_ON_CPU : ENCODER,
      role: 'textEncoder',
      name: 'Кодувальник тексту',
      device: onCpu ? 'cpu' : 'gpu',
      ...(encoder.cpuAllowed === true ? { gpuKey: ENCODER } : {}),
      ...encoder,
    });
  };
  feed.client = {
    ...client,
    // the chosen set the window lists: the diffusion model, and two procedures (the encoder, the VAE)
    memory: {
      ...client.memory,
      status: () =>
        Promise.resolve(
          fakeMemory({
            parts: [
              fakeMemoryPart({ key: STUB_PART, role: 'diffusion', name: 'Stub' }),
              encoderPart(),
              fakeMemoryPart({ key: VAE, role: 'vae', name: 'VAE' }),
              ...extraParts,
            ],
          }),
        ),
    },
    settings: { ...client.settings, set: answerSet(base, heard) },
  } as unknown as typeof feed.client;
  return {
    base,
    sets: heard.sets,
    deviceSets: heard.deviceSets,
    llmSets: heard.llmSets,
    refuseNextSet: () => {
      heard.refuse = true;
    },
  };
}
