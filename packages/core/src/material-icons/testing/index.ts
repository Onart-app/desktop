import { AppError } from '@onart/contracts';

import type { MaterialGlyph, MaterialIcon } from '@onart/contracts';
import type { KeptMaterialList, MaterialSource, MaterialStore } from '../application/ports.ts';

// The Material icons module's fakes: a Google a test controls, and a store kept in memory.

/** A fake Google: the icons it lists, the drawings it has, how often it was asked, and a switch that cuts the connection. */
export interface FakeMaterialSource extends MaterialSource {
  /** Cuts the connection (`false` restores it): every call rejects as offline. */
  offline(on: boolean): void;
  /** How many times the list was asked for. */
  readonly listCalls: () => number;
  /** The names whose drawing was asked for, in order. */
  readonly glyphCalls: () => readonly string[];
}

/** Builds a Google that lists `icons` and draws every one of them (a name in `drawings` draws as given, any other as a plain square). */
export function makeFakeMaterialSource(
  icons: readonly MaterialIcon[],
  drawings: Readonly<Record<string, MaterialGlyph>> = {},
): FakeMaterialSource {
  let cut = false;
  let lists = 0;
  const asked: string[] = [];
  const reach = (): void => {
    if (cut) {
      throw new AppError('CONFLICT', 'Google cannot be reached', {
        details: { reason: 'offline' },
      });
    }
  };
  return {
    list: () =>
      Promise.try(() => {
        lists += 1;
        reach();
        return [...icons];
      }),
    glyph: (name) =>
      Promise.try(() => {
        asked.push(name);
        reach();
        return drawings[name] ?? { outline: 'M2 2H18V18H2Z' };
      }),
    offline: (on) => {
      cut = on;
    },
    listCalls: () => lists,
    glyphCalls: () => asked,
  };
}

/** A store kept in memory; `kept` and `glyphs` show what it holds. */
export interface MemoryMaterialStore extends MaterialStore {
  /** The list as kept. */
  readonly kept: () => KeptMaterialList | undefined;
  /** The names of the glyphs kept, oldest use first. */
  readonly glyphs: () => readonly string[];
}

/** Builds an empty store that, like the files, keeps at most `room` glyphs outside the `keep` set. */
export function makeMemoryMaterialStore(room = 500): MemoryMaterialStore {
  let list: KeptMaterialList | undefined;
  const documents = new Map<string, string>();
  return {
    readList: () => Promise.resolve(list),
    writeList: (next) =>
      Promise.try(() => {
        list = next;
      }),
    readGlyph: (name) =>
      Promise.try(() => {
        const svg = documents.get(name);
        if (svg !== undefined) {
          documents.delete(name);
          documents.set(name, svg);
        }
        return svg;
      }),
    writeGlyph: (name, svg, keep) =>
      Promise.try(() => {
        documents.delete(name);
        documents.set(name, svg);
        const loose = [...documents.keys()].filter((key) => !keep.has(key) && key !== name);
        for (const key of loose.slice(0, Math.max(0, loose.length - room + 1))) {
          documents.delete(key);
        }
      }),
    kept: () => list,
    glyphs: () => [...documents.keys()],
  };
}
