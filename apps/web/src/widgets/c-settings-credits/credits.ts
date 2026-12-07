import { w } from '../../shared/i18n/index.ts';
import { PROVIDER_WORDS } from '../../shared/lib/index.ts';

import type { Provider, ThirdPartyPackage } from '@onart/contracts';

/** One project Onart stands on: its name, its home and, when it has one, its licence and a line on what it gives. */
export interface Credit {
  name: string;
  /** What it gives Onart, one short line; the technologies in the plain list have none. */
  gives?: string | undefined;
  /** The licence; a service (Hugging Face) has none. */
  license?: string | undefined;
  url: string;
  /** The local engine whose logo stands before the name. */
  engine?: 'comfy' | 'llama' | undefined;
  /** The catalog provider whose logo stands before the name. */
  provider?: Provider | undefined;
}

/**
 * The two thanks in front, each with its line: the engine that runs the image models and the runtime of the language models.
 * They are written by hand: the catalog lists the models and their licences, so no model is named here.
 */
export const thanksFirst = (): readonly Credit[] => [
  {
    name: 'ComfyUI',
    engine: 'comfy',
    gives: w().web.widgets.cSettingsCredits.gives.comfy,
    license: 'GPL-3.0',
    url: 'https://github.com/comfyanonymous/ComfyUI',
  },
  {
    name: 'llama.cpp',
    engine: 'llama',
    gives: w().web.widgets.cSettingsCredits.gives.llama,
    license: 'MIT',
    url: 'https://github.com/ggml-org/llama.cpp',
  },
];

/** The catalogs of models Onart reads, in the order the group shows them: each with its provider's name and logo, what it gives and its home. */
export const catalogSources = (): readonly Credit[] => {
  const gives = w().web.widgets.cSettingsCredits.gives;
  return [
    ...([['huggingface', gives.huggingface, 'https://huggingface.co']] as const).map(
      ([provider, gives, url]) => ({ name: PROVIDER_WORDS[provider], provider, gives, url }),
    ),
    // the template index is ComfyUI's, not a source of files: it wears the engine's mark, not a provider's
    {
      name: 'ComfyUI',
      engine: 'comfy',
      gives: gives.templates,
      url: 'https://github.com/Comfy-Org/workflow_templates',
    },
    ...(
      [
        ['openmodeldb', gives.openmodeldb, 'https://openmodeldb.info'],
        ['github', gives.github, 'https://github.com'],
      ] as const
    ).map(([provider, gives, url]) => ({ name: PROVIDER_WORDS[provider], provider, gives, url })),
  ];
};

/**
 * The other technologies Onart stands on, as the plain list under the thanks: the name (its link) and the licence, one line each, in
 * the order of the stack: the runtime of the models, the program's shell, the server, the interface and the engine's environment.
 * The packages below them are generated (`third-party.json`); these two lists are what is written by hand.
 */
export const TECHNOLOGIES: readonly Credit[] = (
  [
    ['PyTorch', 'BSD-3-Clause', 'https://pytorch.org'],
    ['Electron', 'MIT', 'https://www.electronjs.org'],
    ['Node.js', 'MIT', 'https://nodejs.org'],
    ['Vue', 'MIT', 'https://vuejs.org'],
    ['Hono', 'MIT', 'https://hono.dev'],
    ['oRPC', 'MIT', 'https://github.com/unnoq/orpc'],
    ['SQLite', 'Public Domain', 'https://sqlite.org'],
    ['sharp', 'Apache-2.0', 'https://sharp.pixelplumbing.com'],
    ['uv', 'MIT OR Apache-2.0', 'https://github.com/astral-sh/uv'],
    ['Material Symbols', 'Apache-2.0', 'https://fonts.google.com/icons'],
  ] as const
).map(([name, license, url]) => ({ name, license, url }));

/** What the «Підтримати проєкт» button does: opens `href`, or, with no donation address yet, stands disabled and says why. */
export type SupportAction =
  { href: string; reason?: undefined } | { href?: undefined; reason: string };

/** The support button's action for the donation address `donateUrl`: its page, or the reason there is none (an empty address). */
export function supportAction(donateUrl: string): SupportAction {
  return donateUrl === '' ? { reason: w().common.noDonationService } : { href: donateUrl };
}

/** An address as a line to read: `https://github.com/Onart-app/desktop` → `github.com/Onart-app/desktop` (no scheme, no closing slash). */
export function addressOf(url: string): string {
  return url.replace(/^https?:\/\//, '').replace(/\/$/, '');
}

/** The count in the search field: «12 з 285» while a query narrows the list, nothing when the whole list shows. */
export function packageCount(shown: number, total: number): string | undefined {
  return shown === total
    ? undefined
    : w().web.widgets.cSettingsCredits.packages.matches(shown, total);
}

/**
 * The packages whose name or licence holds every word of `query` (case does not matter); the whole list for an empty query.
 * The order is the list's own (by name).
 */
export function packagesMatching(
  packages: readonly ThirdPartyPackage[],
  query: string,
): readonly ThirdPartyPackage[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return packages;
  return packages.filter((pkg) => {
    const haystack = `${pkg.name} ${pkg.license}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}
