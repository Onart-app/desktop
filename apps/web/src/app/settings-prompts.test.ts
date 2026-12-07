import {
  AREA_ROUTE_DEFAULTS,
  MAIN_WORKSPACE_ID,
  PROMPT_PICTURE_KEYS,
  PROMPT_TEXT_KEYS,
  STANDARD_PROMPT_PROFILE,
} from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import { setPage } from '../testing/dom-fixture.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { fakeSettingsStudio } from '../testing/settings-studio.ts';
import { until } from '../testing/until.ts';
import { click, stubScrollArea } from './gallery-harness.ts';
import {
  cleanupApps,
  find,
  onPage,
  openApp,
  pressOnFocus,
  setWidth,
  settingsReady,
} from './settings-harness.ts';

import type { Mounted } from './settings-harness.ts';
import type { PromptTextKey, SettingsSetInput } from '@onart/contracts';

beforeEach(() => {
  stubScrollArea();
  setWidth(1440);
});
afterEach(() => {
  cleanupApps();
  clearToasts();
  vi.unstubAllGlobals();
  localStorage.clear();
  setPage();
});

const SHIPPED = 'The text the studio ships.';

/** One profile as the studio stores it: its name and only what departs from the shipped state. */
interface StoredProfile {
  name?: string;
  texts: Map<PromptTextKey, string>;
  routes: Record<string, boolean>;
  pictures: Record<string, boolean>;
}

const blank = (): StoredProfile => ({ texts: new Map(), routes: {}, pictures: {} });

/** A settings studio that answers `settings.prompts` and applies the profile patches of `settings.set`, as the studio does. */
function promptsStudio() {
  const base = fakeSettingsStudio();
  const feed = base.gallery.studio;
  const sets: SettingsSetInput[] = [];
  const profiles = new Map<string, StoredProfile>();
  const assign = new Map<string, string>();

  const applyProfile = (id: string, change: Record<string, unknown>): void => {
    const profile = profiles.get(id) ?? blank();
    if (typeof change.name === 'string') {
      profile.name = change.name;
    }
    for (const key of PROMPT_TEXT_KEYS) {
      const text = change[key];
      if (text === '') {
        profile.texts.delete(key);
      } else if (typeof text === 'string') {
        profile.texts.set(key, text);
      }
    }
    for (const key of PROMPT_PICTURE_KEYS) {
      if (typeof change[key] === 'boolean') {
        profile.pictures[key] = change[key];
      }
    }
    Object.assign(profile.routes, change.routes ?? {});
    profiles.set(id, profile);
  };
  const applyPatch = (patch: NonNullable<SettingsSetInput['prompts']>): void => {
    for (const [id, change] of Object.entries(patch.profiles ?? {})) {
      if (change === null) {
        profiles.delete(id);
      } else {
        applyProfile(id, change as Record<string, unknown>);
      }
    }
    for (const [key, id] of Object.entries(patch.assign ?? {})) {
      if (id === null || id === undefined) {
        assign.delete(key);
      } else {
        assign.set(key, id);
      }
    }
  };
  const stored = () => ({
    profiles: Object.fromEntries(
      [...profiles].map(([id, profile]) => [
        id,
        {
          ...(profile.name === undefined ? {} : { name: profile.name }),
          ...Object.fromEntries(profile.texts),
          ...profile.pictures,
          routes: profile.routes,
        },
      ]),
    ),
    assign: Object.fromEntries(assign),
  });
  const view = (id: string) => {
    const profile = profiles.get(id) ?? blank();
    const text = (key: PromptTextKey) => ({
      text: profile.texts.get(key) ?? SHIPPED,
      source: profile.texts.has(key) ? 'departure' : 'shipped',
    });
    return {
      profile: id,
      texts: Object.fromEntries(PROMPT_TEXT_KEYS.map((key) => [key, text(key)])),
      pictures: {
        createPictures: profile.pictures.createPictures ?? true,
        editPictures: profile.pictures.editPictures ?? true,
      },
      routes: { ...AREA_ROUTE_DEFAULTS, ...profile.routes },
      usedBy: [MAIN_WORKSPACE_ID, 'anonymous'].filter(
        (key) => (assign.get(key) ?? STANDARD_PROMPT_PROFILE) === id,
      ),
    };
  };
  const client = feed.client as unknown as Record<string, Record<string, unknown>>;
  feed.client = {
    ...client,
    settings: {
      ...client.settings,
      prompts: (input?: { profile?: string }) =>
        Promise.resolve(view(input?.profile ?? STANDARD_PROMPT_PROFILE)),
      set: (input: SettingsSetInput) => {
        sets.push(structuredClone(input));
        applyPatch(input.prompts ?? {});
        base.settings = {
          ...base.settings,
          prompts: stored() as typeof base.settings.prompts,
        };
        feed.emit({
          id: 1500 + sets.length,
          type: 'settings.changed',
          at: '2026-11-08T10:00:00.000Z',
          data: structuredClone(base.settings),
        });
        return Promise.resolve(structuredClone(base.settings));
      },
    },
  } as unknown as typeof feed.client;
  return { base, sets, profiles, assign };
}

async function open(
  studio = promptsStudio(),
): Promise<Mounted<ReturnType<typeof fakeSettingsStudio>>> {
  const m = await openApp('/settings/prompts', studio.base);
  await settingsReady();
  await until(() => {
    expect(find('[data-testid="prompts-text"]')).not.toBeNull();
  });
  return m;
}

const area = (): HTMLTextAreaElement =>
  onPage('[data-testid="prompts-text"] textarea') as HTMLTextAreaElement;

function type(value: string): void {
  area().focus();
  area().value = value;
  area().dispatchEvent(new Event('input', { bubbles: true }));
}

/** Picks the row `value` of the menu that the control `testId` opens. */
async function pickRow(testId: string, value: string): Promise<void> {
  click(onPage(`[data-testid="${testId}"]`));
  await until(() => {
    expect(find(`[data-menu-value="${value}"]`)).not.toBeNull();
  });
  click(onPage(`[data-menu-value="${value}"]`));
}

describe('the «Промти» section', () => {
  it('sends one settings.set of the one text of the profile when focus leaves, shows «Скинути до типового» only then, and the toast undoes the reset', async () => {
    const studio = promptsStudio();
    await open(studio);
    expect(area().value).toBe(SHIPPED);
    expect(find('[data-testid="prompts-reset"]')).toBeNull();

    type('Write like a poet.');
    area().blur();
    await until(() => {
      expect(studio.sets).toEqual([
        { prompts: { profiles: { [STANDARD_PROMPT_PROFILE]: { create: 'Write like a poet.' } } } },
      ]);
      expect(find('[data-testid="prompts-reset"]')).not.toBeNull();
    });

    click(onPage('[data-testid="prompts-reset"]'));
    await until(() => {
      expect(studio.sets.at(-1)).toEqual({
        prompts: { profiles: { [STANDARD_PROMPT_PROFILE]: { create: '' } } },
      });
      expect(area().value).toBe(SHIPPED);
      expect(find('[data-testid="prompts-reset"]')).toBeNull();
    });
    click(onPage('.c-toast__undo'));
    await until(() => {
      expect(studio.sets.at(-1)).toEqual({
        prompts: { profiles: { [STANDARD_PROMPT_PROFILE]: { create: 'Write like a poet.' } } },
      });
      expect(area().value).toBe('Write like a poet.');
    });
  });

  it('an area kind with its switch off edits the ready text; turning the switch on is one settings.set of the route', async () => {
    const studio = promptsStudio();
    await open(studio);
    // the fifth mode is the second area kind: its switch is off by default, so the field holds the ready text
    const buttons = [...document.querySelectorAll('[data-testid="prompts-modes"] button')];
    click(buttons[4] as HTMLElement);
    await until(() => {
      expect(find('[data-testid="prompts-route-switch"]')).not.toBeNull();
    });
    type('Redraw it right.');
    area().blur();
    await until(() => {
      expect(studio.sets.at(-1)).toEqual({
        prompts: { profiles: { [STANDARD_PROMPT_PROFILE]: { areaFix: 'Redraw it right.' } } },
      });
    });

    click(onPage('[data-testid="prompts-route-switch"]'));
    await until(() => {
      expect(studio.sets.at(-1)).toEqual({
        prompts: { profiles: { [STANDARD_PROMPT_PROFILE]: { routes: { edit: true } } } },
      });
      // the field now holds the assistant's instruction for the area, still the shipped one
      expect(area().value).toBe(SHIPPED);
      expect(find('[data-testid="prompts-reset"]')).toBeNull();
    });
  });

  it('moves a workspace to another profile by its tick, deletes the profile with it back on «Стандартний», and the toast brings both back', async () => {
    const studio = promptsStudio();
    await open(studio);
    // a new profile is a copy of the one in view, and its name is asked at once: Esc keeps the copy under its own name
    await pickRow('prompts-profile', 'profile:new');
    await until(() => {
      expect(studio.profiles.size).toBe(1);
      expect(find('[data-testid="prompts-rename"]')).not.toBeNull();
    });
    pressOnFocus('Escape');
    const [id = ''] = [...studio.profiles.keys()];
    await until(() => {
      expect(find('[data-testid="prompts-rename"]')).toBeNull();
    });

    click(onPage('[data-testid="prompts-workspaces"]'));
    await until(() => {
      expect(find(`[data-menu-value="${MAIN_WORKSPACE_ID}"]`)).not.toBeNull();
    });
    click(onPage(`[data-menu-value="${MAIN_WORKSPACE_ID}"]`));
    await until(() => {
      expect(studio.sets.at(-1)).toEqual({ prompts: { assign: { [MAIN_WORKSPACE_ID]: id } } });
    });
    pressOnFocus('Escape');

    await pickRow('prompts-profile', 'profile:delete');
    await until(() => {
      expect(find('[data-testid="confirm-action"]')).not.toBeNull();
    });
    click(onPage('[data-testid="confirm-action"]'));
    await until(() => {
      expect(studio.sets.at(-1)).toEqual({
        prompts: { profiles: { [id]: null }, assign: { [MAIN_WORKSPACE_ID]: null } },
      });
      expect(studio.profiles.size).toBe(0);
      expect(studio.assign.size).toBe(0);
      expect(find('.c-toast__undo')).not.toBeNull();
    });

    click(onPage('.c-toast__undo'));
    await until(() => {
      expect(studio.profiles.has(id)).toBe(true);
      expect(studio.assign.get(MAIN_WORKSPACE_ID)).toBe(id);
    });
  });

  it('takes an unsent edit back on Esc without closing the page, and sends nothing', async () => {
    const studio = promptsStudio();
    const m = await open(studio);
    type('half a thought');
    // the draft is rendered before Esc comes, as it is between two key presses
    await nextTick();
    await nextTick();
    expect(pressOnFocus('Escape').defaultPrevented).toBe(true);
    await until(() => {
      expect(area().value).toBe(SHIPPED);
    });
    expect(m.router.currentRoute.value.query.settings).toBe('prompts');
    expect(studio.sets).toEqual([]);
  });
});
