/**
 * The gate's check of the transfer's one table: every section of `config.json`, every key below one that is named like a secret
 * or a path, and every table of the database is named by it, so a feature's new setting or saved library cannot be left out of
 * the settings file (or carried by mistake). The second case proves the check fails what the table does not name.
 */
import {
  carriedSections,
  exportSections,
  GALLERY_TABLES,
  importSections,
  transferTableGaps,
} from '@onart/core';
import { LIBRARY_TABLES, MEMORY_DATABASE, openStudioDatabase, systemClock } from '@onart/infra';
import { describe, expect, it } from 'vitest';

import { ConfigFileSchema } from './config.ts';
import { TRANSFER_TABLE } from './transfer-table.ts';

import type { TransferFacts } from '@onart/core';

/** The part of a Zod schema the walk reads: its definition's kind and the schemas inside it. */
interface Walked {
  readonly _zod: { readonly def: { readonly type: string } & Readonly<Record<string, unknown>> };
}

/** The schema a wrapper (optional, default, a pipe, an array's element) holds, down to an object, a record or a value. */
const innerOf = (schema: Walked): Walked => {
  const { def } = schema._zod;
  const next = { pipe: def.in, array: def.element }[def.type] ?? def.innerType;
  return next === undefined || ['object', 'record'].includes(def.type)
    ? schema
    : innerOf(next as Walked);
};

/** Every key below `prefix` as a dotted path; a record's own keys (a model id) add no step. */
const pathsOf = (schema: Walked, prefix: string): string[] => {
  const { def } = innerOf(schema)._zod;
  if (def.type === 'record') {
    return pathsOf(def.valueType as Walked, prefix);
  }
  if (def.type !== 'object') {
    return [];
  }
  return Object.entries(def.shape as Record<string, Walked>).flatMap(([key, one]) => [
    `${prefix}.${key}`,
    ...pathsOf(one, `${prefix}.${key}`),
  ]);
};

/** What the studio has now: the config's sections and their keys, and the tables a fresh database holds. */
const factsNow = (): TransferFacts => {
  const shape = ConfigFileSchema.shape as unknown as Record<string, Walked>;
  const database = openStudioDatabase({ file: MEMORY_DATABASE, clock: systemClock });
  try {
    const tables = database.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all() as { name: string }[];
    return {
      sections: Object.keys(shape),
      nested: Object.entries(shape).flatMap(([key, one]) => pathsOf(one, key)),
      tables: tables.map((row) => row.name),
    };
  } finally {
    database.close();
  }
};

const tablesCarried = (carry: 'library' | 'gallery'): string[] =>
  Object.entries(TRANSFER_TABLE.tables)
    .filter(
      ([, row]) =>
        row.carry === carry ||
        (carry === 'gallery' && row.carry === 'library' && row.projectRowsInGallery === true),
    )
    .map(([name]) => name)
    .sort();

describe("the transfer's table", () => {
  it('names every setting, every secret or folder inside one, and every table, and the files carry what it says', () => {
    expect(transferTableGaps(TRANSFER_TABLE, factsNow())).toEqual([]);
    expect(tablesCarried('library')).toEqual([...LIBRARY_TABLES].sort());
    expect(tablesCarried('gallery')).toEqual([...GALLERY_TABLES].sort());
  });

  it('carries no key unticked, and an import leaves every section of this PC and every one the file does not carry', () => {
    const there = {
      ports: { server: 9400 },
      paths: { gallery: 'D:\\Their\\Gallery' },
      access: { passwordHash: 'their-hash', passwordOn: true },
      network: { lan: true },
      agent: { mcp: { enabled: true, port: 9480 } },
      loras: { dropFolder: 'D:\\Their\\Loras' },
      allowedHosts: ['their.tailnet'],
      queue: { vramFloorMb: 100 },
      devices: { textEncoder: { 'model-a': 'cpu' } },
      sourceKeys: { huggingface: 'hf-their-key' },
      cloud: { fal: 'fal-their-key', limit: 9 },
      llm: { apiKey: 'sk-their-key', launch: { port: 9360 }, temperature: 0.9 },
      storage: { trashAfterDays: 90 },
      previews: { sharp: true },
    };
    const here = {
      ports: { server: 9240 },
      paths: { gallery: 'E:\\My\\Gallery' },
      access: { passwordHash: 'my-hash', passwordOn: false },
      loras: { dropFolder: 'E:\\My\\Loras' },
      devices: { textEncoder: { 'model-b': 'cpu' } },
      sourceKeys: { civitai: 'my-civitai' },
      cloud: { fal: 'my-fal', limit: 2 },
      llm: { apiKey: 'my-key', launch: { port: 9370 } },
      previews: { sharp: false },
    };
    const sections = exportSections(there, TRANSFER_TABLE, false);
    expect(JSON.stringify(sections)).not.toMatch(/their-key|their-hash|D:\\\\Their|9400|9360/);

    // a file of an older studio that did not carry `previews`
    const carried = carriedSections(TRANSFER_TABLE, false).filter((key) => key !== 'previews');
    const { next } = importSections(sections, here, TRANSFER_TABLE, carried);
    const pc = Object.entries(TRANSFER_TABLE.sections).flatMap(([key, row]) =>
      row.carry === 'pc' || row.carry === 'secret' ? [key] : [],
    );
    expect(Object.keys(next).filter((key) => [...pc, 'previews'].includes(key))).toEqual([]);
    expect(next.storage).toEqual({ trashAfterDays: 90 });
    expect(next.cloud).toEqual({ fal: 'my-fal', limit: 9 });
    expect(next.llm).toEqual({ apiKey: 'my-key', launch: { port: 9370 }, temperature: 0.9 });
  });

  /** A value of the other PC and one of this PC for any section or key. */
  const theirs = (name: string) => ({ from: `their ${name}` });
  const mine = (name: string) => ({ from: `my ${name}` });

  it('keeps every section of this PC whole, even from a file that carries it, and names none as a change', () => {
    const pc = Object.entries(TRANSFER_TABLE.sections).flatMap(([key, row]) =>
      row.carry === 'pc' ? [key] : [],
    );
    expect(pc).toEqual(expect.arrayContaining(['devices', 'remote', 'paths', 'ports', 'access']));
    const file = Object.fromEntries(pc.map((key) => [key, theirs(key)]));
    const here = Object.fromEntries(pc.map((key) => [key, mine(key)]));
    const all = Object.keys(TRANSFER_TABLE.sections);
    const { next, changes, kept } = importSections(file, here, TRANSFER_TABLE, all);
    expect(pc.filter((key) => key in next || changes.includes(key) || !kept.includes(key))).toEqual(
      [],
    );
  });

  it('keeps every key of this PC inside a carried section, even from a file that carries it, and names no change for it', () => {
    const local = Object.entries(TRANSFER_TABLE.sections).flatMap(([section, row]) =>
      row.carry === 'settings' ? (row.local ?? []).map((key) => ({ section, key })) : [],
    );
    expect(local).toEqual(
      expect.arrayContaining([
        { section: 'engine', key: 'flags' },
        { section: 'llm', key: 'flags' },
        { section: 'prompts', key: 'assign' },
      ]),
    );
    const sections = [...new Set(local.map((one) => one.section))];
    const valued = (value: (name: string) => unknown) =>
      Object.fromEntries(
        sections.map((section) => [
          section,
          Object.fromEntries(
            local
              .filter((one) => one.section === section)
              .map(({ key }) => [key, value(`${section}.${key}`)]),
          ),
        ]),
      );
    const here = valued(mine);
    const { next, changes } = importSections(valued(theirs), here, TRANSFER_TABLE, sections);
    expect(next).toEqual(here);
    expect(changes).toEqual([]);
    // a PC with none of its own takes none from the file either
    const bare = importSections(valued(theirs), {}, TRANSFER_TABLE, sections).next;
    expect(JSON.stringify(bare)).not.toContain('their');

    const exported = exportSections(valued(theirs), TRANSFER_TABLE, true);
    expect(JSON.stringify(exported)).not.toContain('their');
  });

  it('fails a setting, a key inside one and a saved library the table does not name', () => {
    const facts = factsNow();
    const grown = {
      sections: [...facts.sections, 'newFeature'],
      nested: [...facts.nested, 'models.uploadToken', 'llm.cacheFolder'],
      tables: [...facts.tables, 'saved_looks'],
    };
    expect(transferTableGaps(TRANSFER_TABLE, grown)).toEqual([
      'config.newFeature',
      'table saved_looks',
      'config.models.uploadToken',
      'config.llm.cacheFolder',
    ]);
  });
});
