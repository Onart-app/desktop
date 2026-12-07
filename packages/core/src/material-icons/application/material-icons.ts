import {
  AppError,
  materialGlyphSvg,
  MATERIAL_ICON_PREFIX,
  MaterialIconNameSchema,
} from '@onart/contracts';

import { once } from '../../hub/index.ts';

import type { MaterialIcon } from '@onart/contracts';
import type { Clock } from '../../system/index.ts';
import type { KeptMaterialList, MaterialSource, MaterialStore } from './ports.ts';

/** How long a kept list stays fresh: after it the list is fetched again, and the kept one serves while Google cannot be reached. */
export const MATERIAL_LIST_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/** What {@link makeMaterialIcons} needs. */
export interface MaterialIconsDeps {
  readonly source: MaterialSource;
  readonly store: MaterialStore;
  readonly clock: Clock;
  /** The icons the workspaces wear now, as stored (`material:<name>`, or anything else): their glyphs are never trimmed from the cache. */
  readonly worn: () => readonly (string | null)[];
}

/** The Material Symbols the studio offers: the list and the drawings. */
export interface MaterialIcons {
  /**
   * Every icon of Material Symbols Rounded. A list kept less than {@link MATERIAL_LIST_DAYS} days is the answer; else Google's is
   * fetched and kept. When Google cannot be reached the kept list serves, however old; with none, `CONFLICT` (`details.reason`: 'offline' or 'format').
   */
  list(): Promise<readonly MaterialIcon[]>;
  /**
   * The document of a glyph (`materialGlyphSvg`), kept after the first fetch. A glyph already kept is the answer whatever the list says (Google may
   * have withdrawn it); otherwise the name must be in the list: any other name is `null` and nothing is fetched. `INVALID_INPUT` for a name that is
   * no Material name.
   */
  glyph(name: string): Promise<string | null>;
}

/** The names of Material icons the workspaces wear. */
function wornNames(worn: readonly (string | null)[]): ReadonlySet<string> {
  return new Set(
    worn.flatMap((icon) =>
      icon?.startsWith(MATERIAL_ICON_PREFIX) === true
        ? [icon.slice(MATERIAL_ICON_PREFIX.length)]
        : [],
    ),
  );
}

/** A source that failed in a way a kept copy can stand in for: Google out of reach, or an answer the studio cannot read. */
const isUnreachable = (error: unknown): boolean =>
  error instanceof AppError && error.code === 'CONFLICT';

/** Builds the Material Symbols the studio offers over a source and the store that keeps them. */
export function makeMaterialIcons(deps: MaterialIconsDeps): MaterialIcons {
  const lists = new Map<string, Promise<readonly MaterialIcon[]>>();
  const glyphs = new Map<string, Promise<string | null>>();
  let memory: KeptMaterialList | undefined;

  const fresh = (kept: KeptMaterialList | undefined): kept is KeptMaterialList =>
    kept !== undefined && deps.clock.now().getTime() - kept.at < MATERIAL_LIST_DAYS * DAY_MS;

  async function fetchList(): Promise<readonly MaterialIcon[]> {
    memory ??= await deps.store.readList();
    if (fresh(memory)) {
      return memory.icons;
    }
    try {
      const icons = await deps.source.list();
      memory = { icons, at: deps.clock.now().getTime() };
      await deps.store.writeList(memory);
      return icons;
    } catch (error) {
      if (memory !== undefined && isUnreachable(error)) {
        return memory.icons;
      }
      throw error;
    }
  }

  async function fetchGlyph(name: string): Promise<string | null> {
    const kept = await deps.store.readGlyph(name);
    if (kept !== undefined) {
      return kept;
    }
    const icons = await list();
    if (!icons.some((icon) => icon.name === name)) {
      return null;
    }
    const drawing = await deps.source.glyph(name);
    if (drawing === undefined) {
      return null;
    }
    const svg = materialGlyphSvg(drawing);
    await deps.store.writeGlyph(name, svg, wornNames(deps.worn()));
    return svg;
  }

  const list = (): Promise<readonly MaterialIcon[]> => once(lists, 'list', fetchList);

  return {
    list,
    glyph: async (name) => {
      if (!MaterialIconNameSchema.safeParse(name).success) {
        throw new AppError('INVALID_INPUT', `${name} is not the name of a Material icon`);
      }
      return await once(glyphs, name, () => fetchGlyph(name));
    },
  };
}
