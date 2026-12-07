import { PRESET_KINDS, PresetSchema, SavedProfileSchema } from '@onart/contracts';
import { textKey } from '@onart/core';
import { z } from 'zod';

import { writeOrThrow } from './sqlite-errors.ts';
import { inTransaction } from './transaction.ts';

import type { Clock, PresetRepository, ProfileRepository } from '@onart/core';
import type { Preset, SavedProfile } from '@onart/contracts';
import type { DatabaseSync, StatementSync } from 'node:sqlite';

const ProfileRowSchema = z.object({
  id: z.string(),
  model: z.string(),
  name: z.string(),
  values_json: z.string(),
  created_at: z.string(),
});

const PROFILE_COLUMNS = 'id, model, name, values_json, created_at';

/** A row as a `SavedProfile`, checked against the contract on read. */
const toProfile = (row: unknown): SavedProfile => {
  const parsed = ProfileRowSchema.parse(row);
  const values: unknown = JSON.parse(parsed.values_json);
  return SavedProfileSchema.parse({
    id: parsed.id,
    model: parsed.model,
    name: parsed.name,
    values,
    createdAt: parsed.created_at,
  });
};

/** core's `ProfileRepository` over the `profiles` table (migration 007). */
export const makeSqliteProfiles = (db: DatabaseSync): ProfileRepository => {
  const all = db.prepare(`SELECT ${PROFILE_COLUMNS} FROM profiles ORDER BY rowid`);
  const ofModel = db.prepare(
    `SELECT ${PROFILE_COLUMNS} FROM profiles WHERE model = ? ORDER BY rowid`,
  );
  const byId = db.prepare(`SELECT ${PROFILE_COLUMNS} FROM profiles WHERE id = ?`);
  const insert = db.prepare(
    `INSERT INTO profiles (${PROFILE_COLUMNS}) VALUES (:id, :model, :name, :values, :createdAt)`,
  );
  const rename = db.prepare('UPDATE profiles SET name = :name WHERE id = :id');
  const setValues = db.prepare('UPDATE profiles SET values_json = :values WHERE id = :id');
  const remove = db.prepare('DELETE FROM profiles WHERE id = ?');
  return {
    list: (model) => (model === undefined ? all.all() : ofModel.all(model)).map(toProfile),
    findById: (id) => {
      const row = byId.get(id);
      return row === undefined ? undefined : toProfile(row);
    },
    insert: (profile) => {
      writeOrThrow(
        () => {
          insert.run({
            id: profile.id,
            model: profile.model,
            name: profile.name,
            values: JSON.stringify(profile.values),
            createdAt: profile.createdAt,
          });
        },
        `A profile ${profile.id} already exists`,
        { id: profile.id },
      );
    },
    rename: (id, name) => {
      writeOrThrow(
        () => {
          rename.run({ id, name });
        },
        `Profile ${id} could not be renamed`,
        { id },
      );
    },
    setValues: (id, values) => {
      writeOrThrow(
        () => {
          setValues.run({ id, values: JSON.stringify(values) });
        },
        `Profile ${id} could not be updated`,
        { id },
      );
    },
    remove: (id) => {
      writeOrThrow(
        () => {
          remove.run(id);
        },
        `Profile ${id} could not be removed`,
        { id },
      );
    },
  };
};

const PresetRowSchema = z.object({
  id: z.string(),
  kind: z.string(),
  name: z.string(),
  text: z.string(),
  builtin: z.int(),
  project_id: z.string().nullable(),
});

const PRESET_COLUMNS = 'id, kind, name, text, builtin, project_id';

const toPreset = (row: unknown): Preset => {
  const { project_id: projectId, ...parsed } = PresetRowSchema.parse(row);
  return PresetSchema.parse({
    ...parsed,
    builtin: parsed.builtin === 1,
    ...(projectId === null ? {} : { projectId }),
  });
};

/** Runs an UPDATE or DELETE that names the row by `:id`; a foreign failure becomes a `CONFLICT` naming the saved text. */
const changeRow = (
  statement: StatementSync,
  params: { id: string; [key: string]: string },
  failure: string,
): void => {
  writeOrThrow(
    () => {
      statement.run(params);
    },
    `Saved text ${params.id} could not be ${failure}`,
    { id: params.id },
  );
};

/** The rows of one kind in one place (a project's, or the global one), in their order. */
const OF_PLACE_SQL = `SELECT ${PRESET_COLUMNS} FROM presets WHERE kind = :kind AND project_id IS :project ORDER BY position, rowid`;
const REMOVE_SQL = 'DELETE FROM presets WHERE id = :id';

/**
 * `PresetRepository.moveToProject`: every saved text of project `from` goes to project `to`, last in its kind; a text `to` already has
 * (same words, `textKey`) is not copied and the one of `from` is removed. One transaction: the move is whole or not made.
 */
const makeMoveToProject = (db: DatabaseSync): PresetRepository['moveToProject'] => {
  const ofPlace = db.prepare(OF_PLACE_SQL);
  const remove = db.prepare(REMOVE_SQL);
  const repoint = db.prepare(
    `UPDATE presets SET project_id = :project,
       position = (SELECT COALESCE(MAX(position), 0) + 1 FROM presets WHERE kind = :kind) WHERE id = :id`,
  );
  return (from, to) => {
    writeOrThrow(
      () => {
        inTransaction(db, () => {
          for (const kind of PRESET_KINDS) {
            const held = new Set(
              ofPlace.all({ kind, project: to }).map((row) => textKey(toPreset(row).text)),
            );
            for (const row of ofPlace.all({ kind, project: from }).map(toPreset)) {
              const key = textKey(row.text);
              if (held.has(key)) {
                remove.run({ id: row.id });
              } else {
                held.add(key);
                repoint.run({ id: row.id, kind, project: to });
              }
            }
          }
        });
      },
      `The saved texts of ${from} could not move to ${to}`,
      { from, to },
    );
  };
};

/**
 * core's `PresetRepository` over the `presets` table (migration 007, seeded with the built-ins; 025 adds `project_id`). A
 * place is a project's own rows, or the global ones (`project_id` NULL): `list` gives the project's place and then the
 * global one, `insert` counts its `index` in the new row's own place.
 */
export const makeSqlitePresets = (db: DatabaseSync, clock: Clock): PresetRepository => {
  const ofKind = db.prepare(
    `SELECT ${PRESET_COLUMNS} FROM presets WHERE kind = :kind AND (project_id IS NULL OR project_id = :project)
     ORDER BY project_id IS NULL, position, rowid`,
  );
  const ofPlace = db.prepare(OF_PLACE_SQL);
  const byId = db.prepare(`SELECT ${PRESET_COLUMNS} FROM presets WHERE id = ?`);
  const insert = db.prepare(
    `INSERT INTO presets (id, kind, name, text, builtin, position, created_at, project_id)
     VALUES (:id, :kind, :name, :text, :builtin,
       (SELECT COALESCE(MAX(position), 0) + 1 FROM presets WHERE kind = :kind), :at, :project)`,
  );
  const rename = db.prepare('UPDATE presets SET name = :name WHERE id = :id');
  const setText = db.prepare('UPDATE presets SET text = :text WHERE id = :id');
  const remove = db.prepare(REMOVE_SQL);
  const place = db.prepare(
    'UPDATE presets SET position = :position WHERE id = :id AND kind = :kind',
  );
  return {
    list: (kind, projectId) => ofKind.all({ kind, project: projectId ?? null }).map(toPreset),
    findById: (id) => {
      const row = byId.get(id);
      return row === undefined ? undefined : toPreset(row);
    },
    insert: (preset, index) => {
      writeOrThrow(
        () => {
          inTransaction(db, () => {
            insert.run({
              id: preset.id,
              kind: preset.kind,
              name: preset.name,
              text: preset.text,
              builtin: preset.builtin ? 1 : 0,
              at: clock.now().toISOString(),
              project: preset.projectId ?? null,
            });
            if (index !== undefined) {
              const ids = ofPlace
                .all({ kind: preset.kind, project: preset.projectId ?? null })
                .map((row) => toPreset(row).id);
              ids.pop(); // the new row, last
              ids.splice(Math.min(index, ids.length), 0, preset.id);
              ids.forEach((id, at) => {
                place.run({ id, kind: preset.kind, position: at + 1 });
              });
            }
          });
        },
        `A saved text ${preset.id} already exists`,
        { id: preset.id },
      );
    },
    rename: (id, name) => {
      changeRow(rename, { id, name }, 'renamed');
    },
    setText: (id, text) => {
      changeRow(setText, { id, text }, 'updated');
    },
    remove: (id) => {
      changeRow(remove, { id }, 'removed');
    },
    moveToProject: makeMoveToProject(db),
    reorder: (kind, ids) => {
      writeOrThrow(
        () => {
          inTransaction(db, () => {
            ids.forEach((id, index) => {
              place.run({ id, kind, position: index + 1 });
            });
          });
        },
        `The ${kind} order could not be saved`,
        { kind },
      );
    },
  };
};
