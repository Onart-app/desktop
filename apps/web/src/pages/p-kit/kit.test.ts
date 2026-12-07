import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { KIT_PARTS } from './kit-parts.ts';

import type { KitPart } from './kit-parts.ts';

const SRC = join(import.meta.dirname, '..', '..');

/** What the check reads of the code: the components, the kit's text, who imports whom, and what the root mounts. */
interface KitFacts {
  /** The `c-*` folders of `shared/ui`. */
  readonly components: readonly string[];
  /** The text of the kit page's files. */
  readonly kit: string;
  /** The text of the files of one component's folder, by folder. */
  readonly folderText: (component: string) => string;
  /** The text of a file of the app, by its path under `src`. */
  readonly fileText: (path: string) => string;
}

/** Whether the kit draws `component` as a tag (`<c-chip …>`). */
const drawn = (facts: KitFacts, component: string): boolean =>
  new RegExp(`<${component}[\\s/>]`).test(facts.kit);

/** What is wrong with the kit: a component neither drawn nor listed, and a row of the parts table that is stale or says what is not so. */
function kitGaps(facts: KitFacts, parts: Readonly<Record<string, KitPart>>): string[] {
  const gaps: string[] = [];
  for (const component of facts.components) {
    if (!drawn(facts, component) && !Object.hasOwn(parts, component)) {
      gaps.push(
        `${component} is not in the kit: draw it in pages/p-kit/index.vue with its states, or list it in KIT_PARTS (pages/p-kit/kit-parts.ts) as part of the component that holds it`,
      );
    }
  }
  for (const [component, part] of Object.entries(parts)) {
    if (!facts.components.includes(component)) {
      gaps.push(`KIT_PARTS lists ${component}, which is no component of shared/ui: delete the row`);
    } else if (drawn(facts, component)) {
      gaps.push(`KIT_PARTS lists ${component}, which the kit draws now: delete the row`);
    } else if ('of' in part) {
      const holder = part.of;
      if (!drawn(facts, holder)) {
        gaps.push(`${component} is listed as part of ${holder}, which the kit does not draw`);
      } else if (!facts.folderText(holder).includes(`/${component}/index.vue`)) {
        gaps.push(`${component} is listed as part of ${holder}, which does not import it`);
      }
    } else if (!facts.fileText(part.shell).includes(`<${component}`)) {
      gaps.push(`${component} is listed as mounted by ${part.shell}, which does not draw it`);
    }
  }
  return gaps;
}

/** The text of every `.ts` and `.vue` file under `dir`, joined. */
function textUnder(dir: string): string {
  return readdirSync(dir, { withFileTypes: true })
    .map((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        return textUnder(path);
      }
      return /\.(?:ts|vue)$/.test(entry.name) && !entry.name.endsWith('.test.ts')
        ? readFileSync(path, 'utf8')
        : '';
    })
    .join('\n');
}

const UI = join(SRC, 'shared', 'ui');
const real: KitFacts = {
  components: readdirSync(UI, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('c-'))
    .map((entry) => entry.name),
  kit: textUnder(join(SRC, 'pages', 'p-kit')),
  folderText: (component) => textUnder(join(UI, component)),
  fileText: (path) => readFileSync(join(SRC, path), 'utf8'),
};

describe('the kit page', () => {
  it('draws every component of shared/ui, or lists it as the part of one that is drawn', () => {
    expect(kitGaps(real, KIT_PARTS)).toEqual([]);
  });
});
