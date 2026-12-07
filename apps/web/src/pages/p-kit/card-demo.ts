import { w } from '../../shared/i18n/index.ts';
import { fitCard, LICENSE_WORDS } from '../../shared/lib/index.ts';
import { crownMark } from '../../shared/ui/index.ts';

import type { Provider } from '@onart/contracts';
import type { FitCard } from '../../shared/lib/index.ts';
import type { CatalogFact, CatalogStats, HeadMark } from '../../shared/ui/index.ts';

// The showcase's sample cards of the catalogs: every state of the one card, as the entities word it.

/** One sample card of a catalog's list. */
export interface DemoCard {
  id: string;
  note: string;
  name: string;
  stats: CatalogStats;
  marks: readonly HeadMark[];
  facts: readonly CatalogFact[];
  word: string | null;
  hint?: string;
  size: string;
  action: 'download' | 'cancel' | 'installed' | null;
  label: string;
  provider: Provider;
}

const AUTHOR = (text: string): CatalogFact => ({
  icon: 'author',
  text,
  hint: `Автор: ${text}`,
  slot: 2,
});
const TRUSTED = (text: string): CatalogFact => ({
  icon: 'author-verified',
  text,
  hint: `${w().web.shared.lib.hubWords.verifiedAuthor}: ${text}`,
  slot: 2,
});
const params = (text: string): CatalogFact => ({
  icon: 'params',
  text,
  hint: `Параметри: ${text}`,
  slot: 1,
});
const context = (text: string): CatalogFact => ({
  icon: 'context',
  text,
  hint: `Контекст: до ${text}`,
  slot: 3,
});
const quants = (count: number): CatalogFact => ({
  icon: 'stacks',
  text: String(count),
  hint: `Кванти: ${String(count)}`,
  slot: 6,
});
const LICENSE: CatalogFact = {
  icon: 'license',
  text: LICENSE_WORDS.outputs ?? '',
  hint: 'Ліцензія: apache-2.0',
  slot: 4,
};
const DATE: CatalogFact = {
  icon: 'released',
  text: '1 квіт. 2026',
  hint: 'Вийшла 1 квітня 2026',
  slot: 5,
};
const SEES: CatalogFact = { icon: 'preview', text: 'зір', hint: 'Бачить зображення', slot: 7 };

/** The PC the showcase's fit cards are drawn for: a 24GB card and 64GB of RAM. */
export const DEMO_PC = { gpuTotalMb: 24_576, ramMb: 65_536 };

/** The card of a model of `needMb` against the showcase's PC. */
export function demoFit(tier: 'full' | 'partial' | 'none', needMb: number): FitCard {
  const card = fitCard(tier, { needMb, ...DEMO_PC });
  if (card === undefined) {
    throw new Error('the showcase PC reads a GPU');
  }
  return card;
}

/** A model against that PC in each verdict: fits the card, spills into the RAM, fits neither. */
export const DEMO_FIT = {
  full: demoFit('full', 14_540),
  partial: demoFit('partial', 24_000),
  none: demoFit('none', 61_000),
};

/** The status marks of a catalog's card, each with its tooltip: how the model runs here, why it cannot, 18+. */
export const DEMO_STATUS_MARKS: readonly HeadMark[] = [
  { icon: 'fit', label: 'Швидко: влазить у VRAM', tone: 'ok', fit: DEMO_FIT.full },
  { icon: 'fit', label: 'Повільно: частина в RAM', tone: 'warn', fit: DEMO_FIT.partial },
  { icon: 'fit', label: 'Не потягне: не влазить у памʼять', tone: 'bad', fit: DEMO_FIT.none },
  { icon: 'engine-update', label: 'Потрібне оновлення рушія', tone: 'warn' },
  { icon: 'no-chat', label: 'Не асистент: голос', tone: 'bad' },
  { icon: 'unread', label: 'Заголовок не прочитано: оберіть родину', tone: 'warn' },
  { icon: 'unbuilt', label: 'Ще не зібрати: рушій не читає', tone: 'quiet' },
  { icon: 'adults', label: '18+', tone: 'bad' },
];

/** The «Асистент» cards: not installed and recommended, a missing fact, downloading, installed, a download that failed, a model that does not fit, one the engine cannot load, a long name. */
export const DEMO_CARDS: readonly DemoCard[] = [
  {
    id: 'unsloth/gemma-4-E4B-it',
    note: 'не встановлено, рекомендована, автор перевірений',
    name: 'gemma-4-E4B-it',
    provider: 'huggingface',
    stats: { likes: '687', downloads: '708,3 тис.' },
    marks: [...crownMark(true), { icon: 'fit', label: 'Швидко: влазить у VRAM', tone: 'ok' }],
    facts: [params('7.5B'), TRUSTED('unsloth'), context('131k'), LICENSE, DATE, quants(21), SEES],
    word: null,
    size: '6,6GB',
    action: 'download',
    label: `${w().common.install} Q6_K · 6,6GB`,
  },
  {
    id: 'someone/Zenith-9B',
    note: 'рушій ще не тягне; автор не перевірений',
    name: 'Zenith-9B',
    provider: 'huggingface',
    stats: { likes: '8', downloads: '20' },
    marks: [
      {
        icon: 'engine-update',
        label: 'Потрібне оновлення рушія: архітектура новіша за рушій',
        tone: 'warn',
      },
    ],
    facts: [params('9B'), AUTHOR('someone'), context('262k'), LICENSE, DATE, quants(4)],
    word: null,
    size: '5,4GB',
    action: 'download',
    label: `${w().common.install} Q4_K_M · 5,4GB`,
  },
  {
    id: 'lmstudio-community/Mistral-Small',
    note: 'завантаження',
    name: 'Mistral-Small-3.2-24B-Instruct',
    provider: 'huggingface',
    stats: { likes: '812', downloads: '420 тис.' },
    marks: [{ icon: 'fit', label: 'Повільно: частина в RAM', tone: 'warn' }],
    facts: [params('24B'), AUTHOR('lmstudio-community'), context('128k'), quants(8)],
    word: '42%',
    size: '14,3GB',
    action: 'cancel',
    label: w().common.stopDownload,
  },
  {
    id: 'unsloth/Llama-3.3-70B',
    note: 'не потягне; завантаження не вдалося',
    name: 'Llama-3.3-70B-Instruct-GGUF',
    provider: 'huggingface',
    stats: { likes: '2,9 тис.', downloads: '5,1 млн' },
    marks: [{ icon: 'fit', label: 'Не потягне: не влазить у памʼять', tone: 'bad' }],
    facts: [params('70B'), TRUSTED('unsloth'), context('128k')],
    word: 'не вдалося',
    hint: 'Зʼєднання обірвалося',
    size: '42GB',
    action: 'download',
    label: w().common.retry,
  },
  {
    id: 'bartowski/installed',
    note: 'уже тут',
    name: 'SmolLM3-3B',
    provider: 'huggingface',
    stats: { likes: '310', downloads: '88 тис.' },
    marks: [],
    facts: [params('3B'), AUTHOR('bartowski'), context('64k')],
    word: null,
    size: '3,1GB',
    action: 'installed',
    label: w().common.installed,
  },
  {
    id: 'acme/whisper-large',
    note: 'не асистент, довга назва',
    name: 'whisper-large-v3-turbo-with-a-very-long-name-that-does-not-fit-the-line',
    provider: 'huggingface',
    stats: { likes: '5', downloads: '1,1 тис.' },
    marks: [{ icon: 'no-chat', label: 'Не асистент: голос', tone: 'bad' }],
    facts: [AUTHOR('acme')],
    word: null,
    size: '1,6GB',
    action: 'download',
    label: w().common.withSize(w().common.install, '1,6GB'),
  },
];

/** A «Моделі зображень» card: the crown, how it runs here, a maker, a licence word, the date and the modes. */
export const DEMO_DIFFUSION: DemoCard = {
  id: 'flux2-klein',
  note: '«Моделі зображень»: усі режими',
  name: 'FLUX.2 klein',
  provider: 'huggingface',
  stats: {},
  marks: [...crownMark(true), { icon: 'fit', label: 'Швидко: влазить у VRAM', tone: 'ok' }],
  facts: [
    params('4B'),
    { icon: 'developer', text: 'Black Forest Labs', hint: 'Розробник: Black Forest Labs', slot: 2 },
    { icon: 'license', text: LICENSE_WORDS.outputs ?? '', hint: 'Ліцензія: FLUX', slot: 3 },
    { icon: 'released', text: '14 вер. 2026', hint: 'Вийшла 14 вересня 2026', slot: 4 },
    { icon: 'mode-text', text: 'текст', hint: 'Текст у кадр', slot: 5 },
    { icon: 'edit', text: 'правка', hint: 'Редагування', slot: 6 },
    { icon: 'ref-inspire', text: 'зразки', hint: 'За зразками', slot: 7 },
    { icon: 'image', text: 'старт', hint: 'Кадр у кадр: стартове зображення', slot: 8 },
    { icon: 'edit-area', text: 'ділянка', hint: 'Правка ділянки', slot: 9 },
  ],
  word: null,
  size: '8GB',
  action: 'installed',
  label: w().common.installed,
};

/** The cards of his own files: one read (its folder and what its header told) and one unread (the folder alone, the reason at the icon). */
export const DEMO_OWN: readonly DemoCard[] = [
  {
    id: 'own-read',
    note: 'свій файл, прочитано',
    name: 'flux-krea-dev-fp8',
    provider: 'local',
    stats: {},
    marks: [{ icon: 'fit', label: 'Швидко: влазить у VRAM', tone: 'ok' }],
    facts: [
      { icon: 'folder', text: 'checkpoints', hint: 'Тека: checkpoints — повний файл', slot: 1 },
      { icon: 'model-diffusion', text: 'FLUX Krea', hint: 'Родина: FLUX Krea', slot: 2 },
      { icon: 'architecture', text: 'flux', hint: 'Архітектура: flux', slot: 3 },
    ],
    word: null,
    size: '11,9GB',
    action: 'installed',
    label: w().common.installed,
  },
  {
    id: 'own-unread',
    note: 'свій файл, заголовок не прочитано',
    name: 'qwen_image_2.1_bf16',
    provider: 'local',
    stats: {},
    marks: [{ icon: 'unread', label: 'Заголовок не прочитано: оберіть родину', tone: 'warn' }],
    facts: [
      {
        icon: 'folder',
        text: 'diffusion_models',
        hint: 'Тека: diffusion_models — лише дифузійна частина',
        slot: 1,
      },
    ],
    word: null,
    size: '0,1GB',
    action: 'installed',
    label: w().common.installed,
  },
];
