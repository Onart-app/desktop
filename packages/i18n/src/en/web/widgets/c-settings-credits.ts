import type { cSettingsCredits as ukSibling } from '../../../uk/web/widgets/c-settings-credits.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/widgets/c-settings-credits`. */
export const cSettingsCredits = {
  about:
    'An image studio: models run on your graphics card or on a connected server, and agents can use it just as you do.',
  gives: {
    comfy: 'The engine that runs image models on the graphics card',
    llama: 'Runs the assistant’s language models',
    huggingface: 'LoRAs, the assistant’s language models and model files',
    templates: 'The templates the image model catalog is built from',
    openmodeldb: 'The list of upscaling and restoration models',
    github: 'Helper model files',
  },
  groups: {
    thanks: (product: string): string => `Projects ${product} stands on`,
    catalogs: 'Model catalogs',
    technologies: 'Technologies',
  },
  packages: {
    head: (count: number): string => `All packages (${String(count)})`,
    filter: 'Name or license',
    matches: (shown: number, total: number): string => `${String(shown)} of ${String(total)}`,
    none: 'Nothing found',
    unavailable: 'The package list is unavailable',
    wait: '…',
  },
} satisfies Words<typeof ukSibling>;
