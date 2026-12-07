/**
 * The device's look: its language and its theme, each a pick or «Як у системі», kept by the device itself and never by the server
 * (`settings.set` is the PC's, and every device changes its own look). One module owns where it is kept, what a device that never
 * chose reads, what «Як у системі» resolves to, and how a change reaches the page live; the two rows of «Застосунок», the window
 * command and the `<head>` script (`public/look-boot.js`, held to {@link lookAttributes} by a test) all go through it.
 *
 * The shell's window keeps it in `<data>/shell/look.json` and answers it over the bridge; a browser tab and the phone keep it in
 * `localStorage` under {@link LOOK_KEY} and follow another tab through the `storage` event.
 */
import { LookSchema } from '@onart/contracts';
import { resolve } from '@onart/i18n';
import { shallowRef } from 'vue';

import { setLanguage } from '../i18n/index.ts';
import { lookShellBridge } from './shell-bridge.ts';

import type { Look } from '@onart/contracts';
import type { Language } from '@onart/i18n';

/** The key a browser keeps its look under. */
export const LOOK_KEY = 'onart.look';

/** The browser profile's note that the first-run window is done (`localStorage`): a browser that has it used the studio before the look existed. */
export const WIZARD_SEEN_KEY = 'onart.environment-wizard-seen';

/** The look and what the device's system gives, together: what the rows draw their brackets from. */
export interface LookState {
  readonly look: Look;
  /** The device's preferred languages, most wanted first. */
  readonly tags: readonly string[];
  /** The device's apps theme is dark. */
  readonly dark: boolean;
}

/** What the page's root wears for a look. */
export interface LookAttributes {
  /** `<html data-theme>`; undefined for «Як у системі», which the stylesheet follows by itself. */
  readonly theme: 'dark' | 'light' | undefined;
  /** `<meta name="color-scheme">`. */
  readonly colorScheme: string;
  /** `<meta name="theme-color">`: the bar's level, which a phone's browser paints behind the page. */
  readonly themeColor: string;
}

/** The bar's level in each theme (`surface(bar)`), for `theme-color`. */
const THEME_COLOR = { dark: '#181818', light: '#eeeeee' } as const;

/** What the root wears for `look` when the system's apps are `systemDark`. The `<head>` script computes the same, and a test holds them to each other. */
export function lookAttributes(look: Look, systemDark: boolean): LookAttributes {
  if (look.theme === 'system') {
    return {
      theme: undefined,
      colorScheme: 'dark light',
      themeColor: systemDark ? THEME_COLOR.dark : THEME_COLOR.light,
    };
  }
  return { theme: look.theme, colorScheme: look.theme, themeColor: THEME_COLOR[look.theme] };
}

/** The look a stored text holds; undefined for anything that is not a whole look (the defaults then apply and are written again). */
export function storedLook(text: string | null | undefined): Look | undefined {
  if (text === null || text === undefined) {
    return undefined;
  }
  try {
    const parsed = LookSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : undefined;
  } catch {
    // A text that is not JSON is a look that was never set.
    return undefined;
  }
}

/**
 * What a device that never chose reads: an agent's build starts Ukrainian and dark (every check that finds a Ukrainian word holds);
 * a device that used the studio before the look existed keeps what it showed (Ukrainian, the system's theme); any other follows the
 * system in both.
 */
export function firstLook(device: { readonly agent: boolean; readonly usedBefore: boolean }): Look {
  if (device.agent) {
    return { language: 'uk', theme: 'dark' };
  }
  return device.usedBefore
    ? { language: 'uk', theme: 'system' }
    : { language: 'system', theme: 'system' };
}

/** The language a look speaks over the device's list. */
export function spokenLanguage(look: Look, tags: readonly string[]): Language {
  return look.language === 'system' ? resolve(tags) : look.language;
}

/** What the browser's own storage keeps, or undefined where storage is refused. */
function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    // A profile that keeps nothing: the look lives for the page only.
    return undefined;
  }
}

/** Writes the look into the browser's storage; false when it refuses. */
function writeStored(look: Look): boolean {
  try {
    storage()?.setItem(LOOK_KEY, JSON.stringify(look));
    return storage() !== undefined;
  } catch {
    return false;
  }
}

/** The system's dark query; absent where the browser has none. */
function darkQuery(): MediaQueryList | undefined {
  return typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : undefined;
}

/** What this device is, for the first read: set once by `startLook`. */
let agent = false;

const state = shallowRef<LookState>({
  look: { language: 'uk', theme: 'system' },
  tags: ['uk-UA'],
  dark: true,
});

/** The look in force with what the system gives; read it inside a computed or a view and a change redraws. */
export function lookState(): LookState {
  return state.value;
}

/** The look a browser keeps now, decided and written once when it has none. */
function browserLook(): Look {
  const kept = storedLook(storage()?.getItem(LOOK_KEY));
  if (kept !== undefined) {
    return kept;
  }
  const first = firstLook({ agent, usedBefore: storage()?.getItem(WIZARD_SEEN_KEY) != null });
  writeStored(first);
  return first;
}

/** Puts the look on the page: the language (the last call wins) and the root's attributes. */
async function show(next: LookState): Promise<void> {
  state.value = next;
  const attributes = lookAttributes(next.look, next.dark);
  const root = document.documentElement;
  if (attributes.theme === undefined) {
    root.removeAttribute('data-theme');
  } else {
    root.setAttribute('data-theme', attributes.theme);
  }
  document
    .querySelector('meta[name="color-scheme"]')
    ?.setAttribute('content', attributes.colorScheme);
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', attributes.themeColor);
  await setLanguage(spokenLanguage(next.look, next.tags), next.tags);
}

/** The state of a device with no shell: its storage's look, its own languages and theme. */
function browserState(): LookState {
  return {
    look: browserLook(),
    tags: navigator.languages,
    dark: darkQuery()?.matches ?? true,
  };
}

/** Follows what changes under the page without the page asking: the system's theme and languages, another tab's pick. */
function followBrowser(): () => void {
  const query = darkQuery();
  const refresh = (): void => {
    void show({ ...state.value, tags: navigator.languages, dark: query?.matches ?? true });
  };
  // any change of the storage re-reads the look: the read is cheap and the same look shows nothing new
  const onStorage = (): void => {
    void show(browserState());
  };
  query?.addEventListener('change', refresh);
  window.addEventListener('languagechange', refresh);
  window.addEventListener('storage', onStorage);
  return () => {
    query?.removeEventListener('change', refresh);
    window.removeEventListener('languagechange', refresh);
    window.removeEventListener('storage', onStorage);
  };
}

/**
 * Reads the look, puts it on the page and keeps it live; resolves once the page speaks its language (the app mounts after it, so no
 * frame shows the other one). `agentBuild` is whether this is an agent's instance, which starts Ukrainian and dark. Returns the
 * function that stops following.
 */
export async function startLook(device: { readonly agentBuild: boolean }): Promise<() => void> {
  agent = device.agentBuild;
  const bridge = lookShellBridge();
  const held = bridge?.look;
  if (bridge !== undefined && held !== undefined) {
    await show({ look: held.look, tags: held.languages, dark: held.dark });
    return bridge.onLook((next) => {
      void show({ look: next.look, tags: next.languages, dark: next.dark });
    });
  }
  await show(browserState());
  return followBrowser();
}

/**
 * Picks the device's look: the shell keeps its window's, a browser its own storage. Applies at once and answers whether it was kept;
 * a refusal (storage refused, the shell did not answer) changes nothing and the caller puts the pick back.
 */
export async function pickLook(look: Look): Promise<boolean> {
  const bridge = lookShellBridge();
  if (bridge !== undefined) {
    try {
      const kept = await bridge.setLook(look);
      if (kept === undefined) {
        return false;
      }
      await show({ look: kept.look, tags: kept.languages, dark: kept.dark });
      return true;
    } catch {
      // The shell did not answer: nothing was kept.
      return false;
    }
  }
  if (!writeStored(look)) {
    return false;
  }
  await show({ ...state.value, look });
  return true;
}
