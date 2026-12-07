import { TRANSFER_VERSION } from '@onart/contracts';
import { z } from 'zod';

import { inTransaction } from '../sqlite/transaction.ts';
import { createArchive, notOurs, openArchive } from './archive.ts';
import { MANIFEST_ENTRY, readManifest, refuseForeignColumns, writeWhole } from './gallery-file.ts';

import type { Made } from './gallery-file.ts';
import type { TransferManifest } from '@onart/contracts';
import type { IdGen, Row } from '@onart/core';
import type { DatabaseSync } from 'node:sqlite';

/** The saved libraries the settings file carries: the global prompts, negatives and styles he made, the profiles, the trigger words. */
export const LIBRARY_TABLES = ['presets', 'profiles', 'lora_trigger_words'] as const;
/** A saved library the settings file carries. */
export type LibraryTable = (typeof LIBRARY_TABLES)[number];
/** The libraries' rows, by table. */
export type Libraries = Readonly<Record<LibraryTable, readonly Row[]>>;

const SECTIONS_ENTRY = 'settings.json';
const LIBRARIES_ENTRY = 'libraries.json';

const CellSchema = z.union([z.string(), z.number(), z.null()]);
const LibrariesSchema = z.object(
  Object.fromEntries(
    LIBRARY_TABLES.map((table) => [table, z.array(z.record(z.string(), CellSchema)).default([])]),
  ) as Record<LibraryTable, z.ZodDefault<z.ZodArray<z.ZodRecord<z.ZodString, typeof CellSchema>>>>,
);

/** The libraries as the studio holds them: the presets of no project and not shipped, every profile, every trigger word. */
export const readLibraries = (db: DatabaseSync): Libraries => ({
  presets: db
    .prepare(
      'SELECT * FROM presets WHERE builtin = 0 AND project_id IS NULL ORDER BY kind, position',
    )
    .all() as Row[],
  profiles: db.prepare('SELECT * FROM profiles ORDER BY rowid').all() as Row[],
  lora_trigger_words: db.prepare('SELECT * FROM lora_trigger_words ORDER BY rowid').all() as Row[],
});

/** A profile's name as its uniqueness reads it: case and spaces aside. */
const profileName = (name: unknown): string => String(name).toLowerCase().replaceAll(/\s+/g, '');

/** Whether the studio lacks an item: a preset of the same kind and text, a profile of the model by that name, a LoRA's words. */
const lacks: Readonly<Record<LibraryTable, (db: DatabaseSync, row: Row) => boolean>> = {
  presets: (db, row) =>
    db
      .prepare('SELECT 1 FROM presets WHERE project_id IS NULL AND kind = ? AND text = ?')
      .get(row.kind ?? null, row.text ?? null) === undefined,
  profiles: (db, row) =>
    !(
      db.prepare('SELECT name FROM profiles WHERE model = ?').all(row.model ?? null) as {
        name: string;
      }[]
    ).some((one) => profileName(one.name) === profileName(row.name)),
  lora_trigger_words: (db, row) =>
    db.prepare('SELECT 1 FROM lora_trigger_words WHERE name = ?').get(row.name ?? null) ===
    undefined,
};

/** Each library's items in the file and how many of them the studio lacks (a twin within the file counts once). */
export const countNewLibraries = (db: DatabaseSync, libraries: Libraries) =>
  LIBRARY_TABLES.map((library) => ({
    library,
    inFile: libraries[library].length,
    added: libraries[library].filter((row) => lacks[library](db, row)).length,
  }));

/** Inserts one row of a library as the studio's own: a new id where the table has one, a preset after the last of its kind. */
const insertOne = (db: DatabaseSync, library: LibraryTable, row: Row, ids: IdGen): void => {
  const own: Record<string, unknown> =
    library === 'presets'
      ? {
          ...row,
          id: ids.next('preset'),
          builtin: 0,
          project_id: null,
          position: (
            db
              .prepare(
                'SELECT COALESCE(MAX(position), 0) + 1 AS next FROM presets WHERE kind = ? AND project_id IS NULL',
              )
              .get(row.kind ?? null) as { next: number }
          ).next,
        }
      : library === 'profiles'
        ? { ...row, id: ids.next('profile') }
        : row;
  const columns = Object.keys(own);
  db.prepare(
    `INSERT INTO ${library} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
  ).run(...columns.map((column) => (own[column] ?? null) as string | number | null));
};

/**
 * Adds the items the studio lacks beside its own, in one transaction; nothing of the studio is changed. Answers the counts.
 * @throws {AppError} `INVALID_INPUT` (`format`) when a row of `file` names a column the table does not have; nothing is added then
 */
export const addLibraries = (
  db: DatabaseSync,
  file: string,
  libraries: Libraries,
  ids: IdGen,
): { library: LibraryTable; inFile: number; added: number }[] => {
  for (const library of LIBRARY_TABLES) {
    refuseForeignColumns(db, file, library, libraries[library]);
  }
  return inTransaction(
    db,
    () =>
      LIBRARY_TABLES.map((library) => {
        let added = 0;
        for (const row of libraries[library]) {
          if (lacks[library](db, row)) {
            insertOne(db, library, row, ids);
            added += 1;
          }
        }
        return { library, inFile: libraries[library].length, added };
      }),
    'The saved libraries could not be added',
  );
};

/** Writes the settings file: its manifest, the carried sections and the libraries. */
export const writeSettingsFile = (
  file: string,
  made: Made,
  carried: {
    readonly secrets: boolean;
    /** Every section the export carries, a section at its defaults (absent from `sections`) among them: an import resets only these. */
    readonly names: readonly string[];
    readonly sections: Readonly<Record<string, unknown>>;
    readonly libraries: Libraries;
  },
): Promise<number> =>
  writeWhole(file, async (part) => {
    const archive = await createArchive(part);
    try {
      const manifest: TransferManifest = {
        format: 'onart-settings',
        version: TRANSFER_VERSION,
        ...made,
        secrets: carried.secrets,
        sections: [...carried.names],
        libraries: Object.fromEntries(
          LIBRARY_TABLES.map((table) => [table, carried.libraries[table].length]),
        ),
      };
      await archive.addBytes(MANIFEST_ENTRY, Buffer.from(JSON.stringify(manifest)));
      await archive.addBytes(SECTIONS_ENTRY, Buffer.from(JSON.stringify(carried.sections)));
      await archive.addBytes(LIBRARIES_ENTRY, Buffer.from(JSON.stringify(carried.libraries)));
      await archive.close();
    } catch (error) {
      await archive.abort();
      throw error;
    }
  });

/** What a settings file holds. */
export interface SettingsFile {
  readonly manifest: Extract<TransferManifest, { format: 'onart-settings' }>;
  readonly sections: Readonly<Record<string, unknown>>;
  readonly libraries: Libraries;
}

/** Reads a settings file. @throws {AppError} `INVALID_INPUT` (`format`) for a file not ours, a gallery's, or of a newer layout */
export const readSettingsFile = async (file: string): Promise<SettingsFile> => {
  const manifest = await readManifest(file);
  if (manifest.format !== 'onart-settings') {
    throw notOurs(file, 'it holds a gallery, not settings');
  }
  const archive = await openArchive(file);
  const sections = z
    .record(z.string(), z.unknown())
    .safeParse(JSON.parse((await archive.bytes(SECTIONS_ENTRY)).toString('utf8')));
  const libraries = LibrariesSchema.safeParse(
    JSON.parse((await archive.bytes(LIBRARIES_ENTRY)).toString('utf8')),
  );
  if (!sections.success || !libraries.success) {
    throw notOurs(file, 'its settings do not read');
  }
  return { manifest, sections: sections.data, libraries: libraries.data };
};
