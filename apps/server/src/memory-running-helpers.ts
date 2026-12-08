/**
 * The model each procedure of a helper kind would run now, as the helper catalog names it. The memory builds the procedures' parts
 * synchronously, so the catalog is read at each reading of the memory and its answer kept here.
 */
import { HELD_POSTPROCESS_KINDS, HELPER_KINDS_WITHOUT_DEFAULT } from '@onart/contracts';
import { HELPER_KIND_TABLE, kindOfTarget, pickFrom } from '@onart/core';
import { POSTPROCESS_MODELS } from '@onart/infra';

import { helpersSettingsOf } from './settings-helpers.ts';

import type { HelperCatalog } from '@onart/core';
import type { HelperKind, HelperRow } from '@onart/contracts';
import type { ChosenRestorer, RunningHelper } from './memory-parts.ts';
import type { SettingsStore } from './settings.ts';

/** The row's helper as a job would carry it, with the sizes of its files (the primary's is what the row's total leaves after its companions). */
const chosenOfRow = (row: HelperRow): ChosenRestorer | undefined => {
  const { runner, companions = [] } = row;
  if (runner === 'previewer') return undefined;
  const companionBytes = companions.reduce((sum, one) => sum + one.bytes, 0);
  return {
    helper: {
      file: row.file,
      runner,
      name: row.name,
      ...(companions.length === 0
        ? {}
        : {
            companions: Object.fromEntries(
              companions.map(({ role, file, sha256 }) => [role, { file, sha256 }]),
            ),
          }),
    },
    ...(row.bytes === undefined
      ? {}
      : {
          bytes: row.bytes - companionBytes,
          ...(companions.length === 0
            ? {}
            : {
                files: [
                  { file: row.file, bytes: row.bytes - companionBytes },
                  ...companions.map(({ file, bytes }) => ({ file, bytes })),
                ],
              }),
        }),
  };
};

/** What the catalog says the kind would run: the installed pick or crown, named, and the kind's default file for a graph that names no helper. */
const runningOf = (
  rows: readonly HelperRow[],
  kind: HelperKind,
  settings: SettingsStore,
): RunningHelper | undefined => {
  const { row } = pickFrom(rows, kind, helpersSettingsOf(settings.config()));
  const seed = POSTPROCESS_MODELS.find((model) => model.kind === HELPER_KIND_TABLE[kind].target);
  const seedRow = rows.find(
    (one) => one.kind === kind && one.file.toLowerCase() === seed?.file.toLowerCase(),
  );
  const installed = row?.state.state === 'present' ? row : undefined;
  const named = installed ?? seedRow;
  if (named === undefined) return undefined;
  const chosen = installed === undefined ? undefined : chosenOfRow(installed);
  return {
    name: named.name,
    ...(chosen === undefined ? {} : { chosen }),
    ...(seedRow?.bytes === undefined
      ? {}
      : { defaultFile: { file: seedRow.file, bytes: seedRow.bytes } }),
    // the crown is the model a press runs by default: when it is not the kind's default file, that file's graph runs nothing by itself
    ...(seedRow?.crown === true ? {} : { noDefault: true as const }),
  };
};

/** The restorer the last press chose (`get`, as the part builders read it) and the way a press tells it (`noteWith`: it also tables the part). */
const restorerHolder = () => {
  let chosen: ChosenRestorer | undefined;
  return {
    get: () => chosen,
    noteWith:
      (choose: () => void) =>
      (next: ChosenRestorer): void => {
        chosen = next;
        choose();
      },
  };
};

/**
 * The model each held procedure's kind would run now, read from the catalog at each reading: the pick, else the studio's own model of the
 * kind while it is installed, named as the catalog names it. A kind whose model is none of these runs its default graph, named after the
 * catalog's row of the default file. A restorer has no default: its part waits for a press.
 */
const runningHolder = (catalog: Pick<HelperCatalog, 'snapshot'>, settings: SettingsStore) => {
  const known = new Map<HelperKind, RunningHelper>();
  const kinds = HELD_POSTPROCESS_KINDS.flatMap((held) => kindOfTarget(held) ?? []).filter(
    (kind) => !HELPER_KINDS_WITHOUT_DEFAULT.includes(kind),
  );
  return {
    get: (kind: HelperKind) => known.get(kind),
    read: async (): Promise<void> => {
      const { rows } = await catalog.snapshot({ cached: true });
      for (const kind of kinds) {
        const running = runningOf(rows, kind, settings);
        if (running === undefined) known.delete(kind);
        else known.set(kind, running);
      }
    },
  };
};

/**
 * What the part builders read of the helper models: the restorer a press chose and the model each kind would run (`deps`), the read of
 * the catalog that brings the latter up to date, and a press's note of its restorer.
 */
export const helperHolders = (
  catalog: Pick<HelperCatalog, 'snapshot'>,
  settings: SettingsStore,
) => {
  const restorer = restorerHolder();
  const running = runningHolder(catalog, settings);
  return {
    deps: { restorer: restorer.get, running: running.get },
    read: running.read,
    noteRestorer: restorer.noteWith,
  };
};
