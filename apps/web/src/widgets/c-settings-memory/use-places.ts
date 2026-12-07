import { w } from '../../shared/i18n/index.ts';
import { loadTypeOfKey, partLoadType, placeIn } from '@onart/contracts';
import { computed, reactive, watch } from 'vue';

import { chipWord, groupsOf, namesOf, unitsOf } from '../../entities/memory/index.ts';
import { usePanelMemory } from '../../features/compose/index.ts';
import {
  MIXED,
  mayUseProcessor,
  placeKeyOf,
  placeRowOf,
  sharedPlace,
  withLayers,
} from './memory-view.ts';

import type { AutoType, HelperLayers, PlaceChip, PlaceRow } from './memory-view.ts';
import type { ComputedRef } from 'vue';
import type { ChipPlace } from '../../entities/memory/index.ts';
import type {
  DevicesSettingsPatch,
  LlmSettingsPatch,
  LoadType,
  MemoryPart,
  MemoryPartKey,
  MemoryPlacement,
  ModelMemory,
  MemorySettings,
  MemorySettingsPatch,
  ModelId,
} from '@onart/contracts';

/** What a chip's press changes: the part's place, and for a text encoder the processor it computes on (`devices.textEncoder`). */
export interface PlacePatch {
  memory?: MemorySettingsPatch;
  devices?: DevicesSettingsPatch;
  /** The assistant's layers on the card (`llm.local.models.<id>.gpuLayers`), written with a place that says «Частково» or takes it back. */
  llm?: LlmSettingsPatch;
}

/** Sends one `settings.set` for a change (a refusal runs `undo`, says so, and the change enters the history under `label`). */
type Send = (patch: PlacePatch, undo: () => void, label?: string) => Promise<void>;

/** Where each model's text encoder computes now (`settings.devices.textEncoder`; no entry is the video card). */
type EncoderDevices = Readonly<Record<string, 'gpu' | 'cpu'>>;

/** The groups the segmented sets, in the window's order. */
const TYPES: readonly AutoType[] = ['diffusion', 'llm', 'aux'];

/** The pressed places not yet confirmed by the settings: a group's by its type, a part's by its key, an encoder's processor by its model. */
interface PlaceDrafts {
  groupWhere: Partial<Record<AutoType, MemoryPlacement>>;
  places: Record<MemoryPartKey, MemoryPlacement>;
  onCpu: Record<ModelId, boolean>;
  /** The pressed layers of the assistant's model, `null` for «Частково» taken back, until the settings hold them. */
  layers: { model: ModelId; value: number | null } | undefined;
}

/** Ends the pressed layers the settings now hold, or that name a model that is no longer the assistant's. */
function dropSettledLayers(drafts: PlaceDrafts, helper: HelperLayers | undefined): void {
  const pressed = drafts.layers;
  if (
    pressed !== undefined &&
    (helper?.model !== pressed.model || helper.set === (pressed.value ?? undefined))
  ) {
    drafts.layers = undefined;
  }
}

/** The load type of a part key: the listing's, else the one its role tells. */
type TypeOfKey = (key: MemoryPartKey) => LoadType;

/** The load type each key of the window's listing has, a part's own key and the key it is computed under on the video card alike. */
function typeOfKeyIn(status: ModelMemory | undefined): TypeOfKey {
  const types = new Map<MemoryPartKey, LoadType>(
    (status?.parts ?? []).flatMap((part) => [
      [part.key, partLoadType(part)] as const,
      ...(part.gpuKey === undefined ? [] : [[part.gpuKey, partLoadType(part)] as const]),
    ]),
  );
  return (key) => types.get(key) ?? loadTypeOfKey(key);
}

/** Ends the pressed places the settings now hold. */
function dropSettled(drafts: PlaceDrafts, next: MemorySettings, typeOfKey: TypeOfKey): void {
  for (const type of Object.keys(next.groupWhere) as AutoType[]) {
    if (drafts.groupWhere[type] === next.groupWhere[type]) {
      Reflect.deleteProperty(drafts.groupWhere, type);
    }
  }
  for (const key of Object.keys(drafts.places)) {
    if (drafts.places[key] === placeIn(next, key, typeOfKey(key))) {
      Reflect.deleteProperty(drafts.places, key);
    }
  }
}

/**
 * The layers a pick of `place` leaves on the card: «Частково» keeps the number held (else half of the model's layers), any other place
 * takes it back (`null`) when one is held; `undefined` when the chip has no layers or they stay as they are.
 */
function layersAfter(chip: PlaceChip, place: ChipPlace): number | null | undefined {
  const { layers } = chip;
  if (layers === undefined) {
    return undefined;
  }
  if (place === 'partial') {
    return layers.set ?? Math.floor(layers.count / 2);
  }
  return layers.set === undefined ? undefined : null;
}

/**
 * The settings a press on a chip changes. «Процесор» only sets `devices.textEncoder`: the part's place stays as it is, for its return.
 * «Авто», VRAM and RAM write the place under the key the video card computes it with, and take an encoder off the processor.
 * «Частково» is the card with a number: the place VRAM and the model's `gpuLayers`; every other place forgets that number.
 */
function chipPatch(chip: PlaceChip, place: ChipPlace): PlacePatch {
  const { encoderOf, layers } = chip;
  if (place === 'cpu') {
    return encoderOf === undefined ? {} : { devices: { textEncoder: { [encoderOf]: 'cpu' } } };
  }
  const stored: MemoryPlacement = place === 'partial' ? 'vram' : place;
  const gpuLayers = layersAfter(chip, place);
  return {
    memory: { places: Object.fromEntries(chip.placeKeys.map((key) => [key, stored])) },
    ...(encoderOf !== undefined && chip.place === 'cpu'
      ? { devices: { textEncoder: { [encoderOf]: 'gpu' } } }
      : {}),
    ...(layers === undefined || gpuLayers === undefined
      ? {}
      : { llm: { local: { models: { [layers.model]: { gpuLayers } } } } }),
  };
}

/** Shows a chip's pressed place until the settings hold it; the function it returns takes it back after a refusal. */
function holdPressed(drafts: PlaceDrafts, chip: PlaceChip, place: ChipPlace): () => void {
  const { encoderOf, placeKeys, layers } = chip;
  const gpuLayers = layersAfter(chip, place);
  if (place !== 'cpu') {
    for (const key of placeKeys) {
      drafts.places[key] = place === 'partial' ? 'vram' : place;
    }
  }
  if (encoderOf !== undefined) {
    drafts.onCpu[encoderOf] = place === 'cpu';
  }
  if (layers !== undefined && gpuLayers !== undefined) {
    drafts.layers = { model: layers.model, value: gpuLayers };
  }
  return () => {
    for (const key of placeKeys) {
      Reflect.deleteProperty(drafts.places, key);
    }
    if (encoderOf !== undefined) {
      Reflect.deleteProperty(drafts.onCpu, encoderOf);
    }
    drafts.layers = undefined;
  };
}

/**
 * The settings a pick of one place for every group changes: each group's place, the groups' own parts' places cleared (`own`), and the
 * encoders taken off the processor (`freed`); the assistant's «Частково» is taken back, as no segment says it.
 */
function allPatch(
  place: MemoryPlacement,
  own: readonly string[],
  freed: readonly ModelId[],
  layers: HelperLayers | undefined,
): PlacePatch {
  return {
    memory: {
      groupWhere: { diffusion: place, llm: place, aux: place },
      ...(own.length === 0 ? {} : { places: Object.fromEntries(own.map((key) => [key, null])) }),
    },
    ...(freed.length === 0
      ? {}
      : { devices: { textEncoder: Object.fromEntries(freed.map((model) => [model, 'gpu'])) } }),
    ...(layers?.set === undefined
      ? {}
      : { llm: { local: { models: { [layers.model]: { gpuLayers: null } } } } }),
  };
}

/** Ends the pressed encoders the settings now hold. */
function dropSettledEncoders(drafts: PlaceDrafts, next: EncoderDevices | undefined): void {
  for (const model of Object.keys(drafts.onCpu)) {
    if (drafts.onCpu[model] === (next?.[model] === 'cpu')) {
      Reflect.deleteProperty(drafts.onCpu, model);
    }
  }
}

/** The encoders on the processor that a pick of `place` for everything takes off it: «Авто» and VRAM do; RAM leaves them, since they sit in RAM too. */
const freedBy = (place: MemoryPlacement, chips: readonly PlaceChip[]): ModelId[] =>
  place === 'ram'
    ? []
    : chips.flatMap((chip) =>
        chip.place === 'cpu' && chip.encoderOf !== undefined ? [chip.encoderOf] : [],
      );

/** A place row whose chips write their place under every key of their model's parts (`keysOf`, by the chip's own key). */
const widened = (row: PlaceRow, keysOf: ReadonlyMap<MemoryPartKey, MemoryPartKey[]>): PlaceRow => ({
  ...row,
  chips: row.chips.map((chip) => ({ ...chip, placeKeys: keysOf.get(chip.key) ?? chip.placeKeys })),
});

/** What the screen shows of the places: the pressed one while it is on its way, else the setting (`drafts` over `stored` and `devices`). */
function placesOnScreen(
  drafts: PlaceDrafts,
  stored: ComputedRef<MemorySettings | undefined>,
  devices: ComputedRef<EncoderDevices | undefined>,
  layersSet: () => number | undefined,
) {
  /** The group's place on the screen. */
  const groupWhereOf = (type: AutoType): MemoryPlacement =>
    drafts.groupWhere[type] ?? stored.value?.groupWhere[type] ?? 'auto';

  /** The place a part is meant to load to on the screen. */
  const memoryPlaceOf = (type: AutoType, key: MemoryPartKey): MemoryPlacement =>
    drafts.places[key] ??
    drafts.groupWhere[type] ??
    stored.value?.places[key] ??
    groupWhereOf(type);

  /** Whether the part is an encoder on the processor on the screen; never for a variant that cannot. */
  const onProcessor = (part: MemoryPart): boolean => {
    const [model] = part.models;
    return (
      mayUseProcessor(part) &&
      model !== undefined &&
      (drafts.onCpu[model] ?? devices.value?.[model] === 'cpu')
    );
  };

  /** The place of a part on the screen. */
  const placeOf = (type: AutoType, part: MemoryPart): ChipPlace => {
    if (onProcessor(part)) {
      return 'cpu';
    }
    const place = memoryPlaceOf(type, placeKeyOf(part));
    // «Частково» is the card with a number: it stands while the assistant is not put on the processor
    return part.role === 'llm' && layersSet() !== undefined && place !== 'ram' ? 'partial' : place;
  };

  return { groupWhereOf, placeOf };
}

/** The place row of each type from the window's listing: the chosen parts of a type, one chip per model and role, the assistant's with «Частково». */
function placeRowsOf(
  status: ModelMemory | undefined,
  placeOf: (type: AutoType, part: MemoryPart) => ChipPlace,
  groupWhereOf: (type: AutoType) => MemoryPlacement,
  layers: HelperLayers | undefined,
): Record<AutoType, PlaceRow> {
  const rowOf = (type: AutoType): PlaceRow => {
    const chosen = (status === undefined ? [] : groupsOf(status))
      .filter((group) => group.type === type)
      .flatMap((group) => group.parts.filter((part) => part.chosen));
    // the parts of one model and role are one chip: a pick writes every key of it
    const units = unitsOf(chosen);
    const parts = units.map((unit) => unit.part);
    const keysOf = new Map(units.map((unit) => [unit.part.key, unit.parts.map(placeKeyOf)]));
    const row = placeRowOf(
      parts,
      namesOf(parts, status?.parts ?? []),
      (part) => placeOf(type, part),
      groupWhereOf(type),
    );
    return widened(type === 'llm' ? withLayers(row, layers) : row, keysOf);
  };
  return { diffusion: rowOf('diffusion'), llm: rowOf('llm'), aux: rowOf('aux') };
}

/**
 * The assistant's layers: `layers` is what the screen shows (the pressed number while it is on its way, else the setting's) and `pickLayers`
 * the slider's pick: the model keeps `count` layers on the card («Частково» only; one `settings.set`, the history names the number).
 */
function useHelperLayers(
  drafts: PlaceDrafts,
  helper: ComputedRef<HelperLayers | undefined>,
  send: Send,
) {
  watch(helper, (next) => {
    dropSettledLayers(drafts, next);
  });

  const layers = computed<HelperLayers | undefined>(() => {
    const now = helper.value;
    const pressed = drafts.layers;
    return now === undefined || pressed?.model !== now.model
      ? now
      : { ...now, set: pressed.value ?? undefined };
  });

  async function pickLayers(count: number): Promise<void> {
    const now = layers.value;
    if (now?.set === undefined || count === now.set) {
      return;
    }
    drafts.layers = { model: now.model, value: count };
    await send(
      { llm: { local: { models: { [now.model]: { gpuLayers: count } } } } },
      () => {
        drafts.layers = undefined;
      },
      w().web.widgets.cSettingsMemory.layersAct(count),
    );
  }

  return { layers, pickLayers };
}

/**
 * The places of the parts: where each is meant to load, independent of the groups' switches. The row's data comes from the
 * settings and the model memory the window lists (the model chosen in the panel, the helper, the procedures; places stored for other
 * models stay unseen): `chips` of all three groups in the window's order, `shared` the place they all share («Різне» while they differ),
 * and the two picks. The pressed place shows at once, until the settings read again hold it; a refusal puts it back (`send`). A text encoder
 * whose variant may compute on the processor has a fourth place: «Процесор» is `devices.textEncoder` set to `cpu` (the studio keeps the
 * encoder in RAM then), the other places set it back to the video card with their place; `devices` is where the settings hold each
 * encoder now.
 */
export function usePlaces(
  stored: ComputedRef<MemorySettings | undefined>,
  devices: ComputedRef<EncoderDevices | undefined>,
  helper: ComputedRef<HelperLayers | undefined>,
  send: Send,
) {
  const panel = usePanelMemory(computed(() => false));
  const drafts = reactive<PlaceDrafts>({
    groupWhere: {},
    places: {},
    onCpu: {},
    layers: undefined,
  });

  const typeOfKey: TypeOfKey = (key) => typeOfKeyIn(panel.data.value)(key);

  watch(stored, (next) => {
    if (next !== undefined) {
      dropSettled(drafts, next, typeOfKey);
    }
  });
  watch(devices, (next) => {
    dropSettledEncoders(drafts, next);
  });
  const { layers, pickLayers } = useHelperLayers(drafts, helper, send);

  const { groupWhereOf, placeOf } = placesOnScreen(
    drafts,
    stored,
    devices,
    () => layers.value?.set,
  );

  /** The place row of each type. */
  const rows = computed(() => placeRowsOf(panel.data.value, placeOf, groupWhereOf, layers.value));

  /** The chips of all three groups, in the window's order. */
  const chips = computed(() => TYPES.flatMap((type) => rows.value[type].chips));

  /** The place every chip shares; {@link MIXED} while they differ (no chip, no row). */
  const shared = computed(() => sharedPlace(chips.value) ?? MIXED);

  /** A chip's pick: the part's place (and, for an encoder, whether the processor computes), one `settings.set`; the history names the part and the place. */
  async function pickPlace(chip: PlaceChip, place: ChipPlace): Promise<void> {
    if (place === chip.place) {
      return;
    }
    await send(
      chipPatch(chip, place),
      holdPressed(drafts, chip, place),
      `${chip.name}: ${chipWord(place, chip.saying)}`,
    );
  }

  /**
   * The segmented's pick: the place of every group, in one `settings.set`. The studio clears the groups' own places by itself; the
   * patch names them too, so the history's undo (`inversePatch` reads only the paths a patch names) brings them back. «Авто» and VRAM also
   * take an encoder off the processor; RAM leaves it there, since it sits in RAM too.
   */
  async function pickAll(place: MemoryPlacement): Promise<void> {
    // the parts with a place of their own: the stored ones and the ones pressed but not yet confirmed
    const own = [
      ...new Set([...Object.keys(stored.value?.places ?? {}), ...Object.keys(drafts.places)]),
    ].filter((key) => TYPES.includes(typeOfKey(key)));
    for (const type of TYPES) {
      drafts.groupWhere[type] = place;
    }
    for (const chip of chips.value) {
      for (const key of chip.placeKeys) {
        Reflect.deleteProperty(drafts.places, key);
      }
    }
    const freed = freedBy(place, chips.value);
    for (const model of freed) {
      drafts.onCpu[model] = false;
    }
    if (layers.value?.set !== undefined) {
      drafts.layers = { model: layers.value.model, value: null };
    }
    await send(
      allPatch(place, own, freed, layers.value),
      () => {
        drafts.layers = undefined;
        for (const type of TYPES) {
          Reflect.deleteProperty(drafts.groupWhere, type);
        }
        for (const model of freed) {
          Reflect.deleteProperty(drafts.onCpu, model);
        }
      },
      w().web.widgets.cSettingsMemory.placeAct(chipWord(place, 'memory')),
    );
  }

  return { chips, shared, layers, pickPlace, pickAll, pickLayers };
}
