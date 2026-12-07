import { namedInputsOf } from '@onart/contracts';

import { useProjectScope, useScopeAnonymous } from '../../entities/project/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { knobWord } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { frameRef, markSession } from './draft-logic.ts';
import { useDraftStore } from './draft-store.ts';
import { pickedFiles, uploadFiles } from './intake.ts';
import { refsFull } from './mode.ts';
import { discardUnheld } from './ref-urls.ts';
import { w } from '../../shared/i18n/index.ts';

import type { Composer } from './composer.ts';
import type { DraftRef } from './draft-logic.ts';
import type { FrameId, ModelModeInfo } from '@onart/contracts';

/** A named input as the panel draws it: its manifest's name, the label it carries (the manifest's own, else the table's word) and how many pictures it takes. */
export interface ImageInputZone {
  name: string;
  label: string;
  min: number;
  max: number;
}

/** The named inputs a model takes in some mode, each with its label: the zones the panel draws and the rows the frame menu offers. */
export function imageInputZones(modes: readonly ModelModeInfo[]): ImageInputZone[] {
  return namedInputsOf(modes).map((input) => ({
    name: input.name,
    label: input.label ?? knobWord(input.name, 'image'),
    min: input.min,
    max: input.max,
  }));
}

/**
 * The zones the panel draws: the model's inputs, then each input the draft holds pictures for that the model takes in no mode, with a `max`
 * of 0 (no add, its circles dim), as the references' zone stays while it holds pictures the model does not take.
 */
export function draftZones(
  modes: readonly ModelModeInfo[],
  images: Readonly<Record<string, readonly unknown[]>>,
): ImageInputZone[] {
  const zones = imageInputZones(modes);
  const held = Object.entries(images).flatMap(([name, list]) =>
    list.length === 0 || zones.some((zone) => zone.name === name)
      ? []
      : [{ name, label: knobWord(name, 'image'), min: 0, max: 0 }],
  );
  return [...zones, ...held];
}

/**
 * How pictures get into a named input of the draft: the frame menu's row, a drop on the input's zone, its file picker and a paste.
 * The input holds as many pictures as the model takes (`max`): a one-picture input is replaced by the next, a fuller one refuses with the
 * references' words. The draft's burst row carries the undo («Параметри: зображення»), so no toast of its own. `composer` is the panel's.
 */
export function useNamedIntake(composer: Composer) {
  const { client } = useStudioApi();
  const draft = useDraftStore();
  const scope = useProjectScope();
  const anonymous = useScopeAnonymous();

  /** The input `name` of the panel's model, or null (a toast says so) when the model takes none by that name. */
  function inputOf(name: string): ImageInputZone | null {
    const info = composer.info.value;
    const found =
      info === undefined ? undefined : imageInputZones(info.modes).find((one) => one.name === name);
    if (found === undefined) {
      showToast({ text: w().web.features.compose.refs.notTaken });
      return null;
    }
    return found;
  }

  /** The pictures join the input: a duplicate is skipped, a one-picture input takes the newest, a full one refuses. */
  function join(zone: ImageInputZone, items: readonly DraftRef[]): void {
    const held = draft.images[zone.name] ?? [];
    const fresh = items.filter((item) => !held.some((one) => one.id === item.id));
    if (fresh.length === 0) {
      return;
    }
    if (zone.max === 1) {
      draft.images = { ...draft.images, [zone.name]: fresh.slice(-1) };
    } else if (held.length >= zone.max) {
      showToast({ text: refsFull() });
    } else {
      draft.images = { ...draft.images, [zone.name]: [...held, ...fresh].slice(0, zone.max) };
    }
  }

  /** The frames join the input `name` (the frame menu's row, a drop of frames on the zone). */
  function addFrames(name: string, ids: readonly FrameId[]): void {
    const zone = inputOf(name);
    if (zone !== null) {
      join(zone, markSession(ids.map(frameRef), anonymous.value));
    }
  }

  /** Image files from the disk (a drop on the zone, its file dialog or a paste) join the input `name`. */
  async function addFiles(name: string, files: readonly File[]): Promise<void> {
    const zone = inputOf(name);
    if (zone === null) {
      return;
    }
    const items = await uploadFiles(client, scope.projectId.value, files);
    join(zone, markSession(items, anonymous.value));
    discardUnheld(items, Object.values(draft.images).flat());
  }

  /** The files a file dialog picked join the input `name`. */
  function addPicked(name: string, event: Event): void {
    const files = pickedFiles(event);
    if (files.length > 0) {
      void addFiles(name, files);
    }
  }

  /** The picture `id` leaves the input `name` (its badge, or Delete on its circle). */
  function remove(name: string, id: string): void {
    const rest = (draft.images[name] ?? []).filter((one) => one.id !== id);
    const others = Object.entries(draft.images).filter(([other]) => other !== name);
    draft.images = Object.fromEntries(rest.length === 0 ? others : [...others, [name, rest]]);
  }

  return { addFrames, addFiles, addPicked, remove };
}
