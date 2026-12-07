import { w } from '../../shared/i18n/index.ts';
import { LLM_FIELDS, SIZE_CLASSES } from '@onart/contracts';

import { licenseOf, MEMORY_WORDS, PROVIDER_WORDS, SIZE_WORDS } from '../../shared/lib/index.ts';
import { crownMark, SORT_ICONS } from '../../shared/ui/index.ts';
import { demoFit } from './card-demo.ts';

import type { Doc, Facet } from '@onart/contracts';

import type {
  CatalogField,
  DetailFacts,
  HubListState,
  ProviderCount,
} from '../../shared/lib/index.ts';
import type { HeadMark, SortOption, MenuEntry } from '../../shared/ui/index.ts';

// the showcase's stand-in pictures are files of `public/kit/`, never `data:` URLs: a pending tile fetches its preview like a live one and the page's
// `connect-src 'self'` refuses a `data:` URL (the policy is never widened for a showcase)
const KIT_PICTURES = `${import.meta.env.BASE_URL}kit/`;
/** A neutral grey gradient standing in for a reference picture, so a thumbnail has pixels. */
export const THUMB = `${KIT_PICTURES}thumb.svg`;
/** The worst cases for a tile's text: a near-white high-key picture … */
export const THUMB_BRIGHT = `${KIT_PICTURES}thumb-bright.svg`;
/** … and a saturated, busy one. */
export const THUMB_BUSY = `${KIT_PICTURES}thumb-busy.svg`;

/** The data of the showcase's catalog kit: the «Асистент» catalog's fields worded as its widget will word them, sample counts, cards and file rows. */

/** The sorts of the «Асистент» catalog, each with its icon. */
export const DEMO_SORTS: readonly SortOption[] = [
  { value: 'recommended', label: 'Рекомендовані', icon: SORT_ICONS.recommended },
  { value: 'popular', label: 'Популярні', icon: SORT_ICONS.popular },
  { value: 'liked', label: 'Вподобані', icon: SORT_ICONS.liked },
  { value: 'new', label: 'Нові', icon: SORT_ICONS.new },
];

const LABELS = [
  'Памʼять',
  'Розробник',
  'Сімейство',
  'Автор',
  'Квант',
  'Розмір',
  'Контекст',
  'Зір',
  'Ліцензія',
  '18+',
] as const;

const EXTRAS: readonly Partial<CatalogField>[] = [
  { words: MEMORY_WORDS },
  {},
  {},
  {},
  {},
  { words: SIZE_WORDS, order: SIZE_CLASSES },
  { words: { any: 'Усі', '8k': '≥ 8k', '32k': '≥ 32k', '128k': '≥ 128k' } },
  { words: { any: 'Усі', yes: 'Так' } },
  {},
  // «Без 18+» is the default and says nothing as a tag; a tag appears when the user moves away from it
  { words: { hide: 'Без 18+', show: 'З 18+', only: 'Лише 18+' } },
];

/** The «Асистент» catalog's ten fields with their words. */
export const DEMO_FIELDS: readonly CatalogField[] = LLM_FIELDS.map(
  (field, at) => ({ ...field, ...EXTRAS[at], label: LABELS[at] ?? field.id }) as CatalogField,
);

const values = (...pairs: [string, number][]): { value: string; count: number }[] =>
  pairs.map(([value, count]) => ({ value, count }));

const MAKERS = values(
  ['Qwen', 410],
  ['Google', 380],
  ['Meta', 350],
  ['Mistral', 220],
  ['Microsoft', 140],
  ['DeepSeek', 120],
  ['Zhipu', 60],
  ['IBM', 31],
);

/** Sample counts for the popover: the commonest values of each field and how many more there are. */
export const DEMO_FACETS: readonly Facet[] = [
  {
    field: 'memory',
    kind: 'single',
    values: values(['vram', 90], ['vram-ram', 640], ['all', 1284]),
    more: 0,
  },
  { field: 'maker', kind: 'multi', values: MAKERS, more: 214 },
  {
    field: 'family',
    kind: 'multi',
    values: values(['Qwen', 410], ['Gemma', 380], ['Llama', 350], ['Mistral', 220]),
    more: 12,
  },
  {
    field: 'author',
    kind: 'multi',
    values: values(
      ['unsloth', 540],
      ['bartowski', 410],
      ['lmstudio-community', 220],
      ['mradermacher', 190],
    ),
    more: 1930,
  },
  {
    field: 'quant',
    kind: 'multi',
    values: values(
      ['Q4_K_M', 900],
      ['Q5_K_M', 800],
      ['Q8_0', 700],
      ['Q6_K', 650],
      ['BF16', 300],
      ['IQ4_XS', 120],
    ),
    more: 6,
  },
  {
    field: 'size',
    kind: 'multi',
    values: values(
      ['<10B', 300],
      ['<5B', 700],
      ['<2.5B', 90],
      ['40B+', 12],
      ['<40B', 80],
      ['<16B', 140],
    ),
    more: 0,
  },
  {
    field: 'context',
    kind: 'single',
    values: values(['any', 1284], ['8k', 1100], ['32k', 800], ['128k', 410]),
    more: 0,
  },
  { field: 'vision', kind: 'single', values: values(['any', 1284], ['yes', 190]), more: 0 },
  {
    field: 'license',
    kind: 'multi',
    values: values(['apache-2.0', 600], ['mit', 300], ['llama3.1', 150], ['gemma', 120]),
    more: 8,
  },
  {
    field: 'adult',
    kind: 'single',
    values: values(['hide', 1250], ['show', 1284], ['only', 34]),
    more: 0,
  },
];

/** The whole list of the maker field: what the caller answers `expand` of the maker field with. */
export const DEMO_MAKERS_ALL: Facet = {
  field: 'maker',
  kind: 'multi',
  values: [
    ...MAKERS,
    ...values(
      ['01.AI', 22],
      ['Nvidia', 20],
      ['Cohere', 18],
      ['Allen AI', 14],
      ['Tencent', 12],
      ['Alibaba', 10],
      ['Liquid AI', 6],
      ['Stability', 2],
    ),
    // a long tail, so the popover's pages and its search have something to page and find
    ...Array.from({ length: 80 }, (_, i) => ({
      value: `Lab ${String(i + 1).padStart(2, '0')}`,
      count: 1,
    })),
  ],
  more: 0,
};

/** A variant menu (a model's files): the fit mark between the label and the meta. */
export const DEMO_VARIANTS: MenuEntry[] = [
  {
    value: 'fp8',
    label: 'fp8',
    fit: 'full',
    fitHint: 'Влазить у VRAM',
    fitCard: demoFit('full', 12_288),
    meta: ['типовий', '12GB'],
  },
  {
    value: 'bf16',
    label: 'bf16',
    fit: 'partial',
    fitHint: 'Влазить у VRAM і RAM',
    fitCard: demoFit('partial', 24_576),
    meta: '24GB',
  },
  {
    value: 'fp32',
    label: 'fp32',
    fit: 'none',
    fitHint: 'Більше за VRAM',
    fitCard: demoFit('none', 61_440),
    meta: '60GB',
  },
  { value: 'gguf', label: 'GGUF Q4', fit: 'unknown', meta: '7GB' },
];

/** The list body (`c-hub-list`) in its states: at rest with a page to come, the next page on its way, waiting, and the studio's silence. */
export const DEMO_LIST_STATES = {
  rest: { pending: false, failed: false, more: true, loading: false, empty: 'none' },
  next: { pending: false, failed: false, more: true, loading: true, empty: 'none' },
  wait: { pending: true, failed: false, more: false, loading: false, empty: 'none' },
  silent: { pending: false, failed: true, more: false, loading: false, empty: 'none' },
  network: { pending: false, failed: false, more: false, loading: false, empty: 'network' },
  filters: { pending: false, failed: false, more: false, loading: false, empty: 'filters' },
} as const satisfies Record<string, HubListState>;

/** A catalog's own empty state, the words `c-hub-list` takes besides the shared ones. */
export const DEMO_NONE = { icon: 'models', text: 'Моделей немає' } as const;

/** The facts of that card's page: the licence is the page's last row. */
export const DEMO_CARD_FACTS: DetailFacts = {
  parts: ['unsloth', '4B', 'до 262k контексту'],
  marks: 0,
  license: licenseOf('apache-2.0', 'yes', 'https://www.apache.org/licenses/LICENSE-2.0'),
};

/** The marks by the name of a page: the crown and how the model runs here. */
export const DEMO_MARKS: readonly HeadMark[] = [
  ...crownMark(true),
  { icon: 'fit', label: 'Швидко: влазить у VRAM', tone: 'ok' },
];

/** A card in the shared frame (`c-hub-detail`): the facts and a refusal; the pictures are the strip's demo. */
export const DEMO_CARD = {
  testPrefix: 'kit-card',
  repo: 'unsloth/Qwen3.5-4B-GGUF',
  title: 'Qwen3.5-4B-GGUF',
  url: 'https://huggingface.co/',
  refusal: 'Не вистачає місця',
} as const;

/** The source choice's field beside the catalog's own (a head draws the choice only where the catalog has it). */
const SOURCE_FIELD: CatalogField = {
  id: 'provider',
  kind: 'multi',
  label: w().web.shared.lib.catalogQuery.providerLabel,
  words: PROVIDER_WORDS,
};

/** The «Асистент» catalog's fields and the source choice: the head draws the source before its search. */
export const DEMO_SOURCE_FIELDS: readonly CatalogField[] = [...DEMO_FIELDS, SOURCE_FIELD];

/** The rows each source has, four sources: «Усі» stacks the logos of those with rows, the most rows on top. */
export const DEMO_PROVIDERS: readonly ProviderCount[] = [
  { provider: 'huggingface', count: 412 },
  { provider: 'civitai', count: 960 },
  { provider: 'github', count: 31 },
  { provider: 'local', count: 6 },
];

const words = (text: string): Doc[number] => ({ t: 'p', children: [{ t: 'text', text }] });
const cells = (...texts: string[]) =>
  texts.map((text) => ({ children: [{ t: 'text' as const, text }] }));

/** A description in every kind of block (`c-doc`): headings, text with marks and a link, a nested list, a wide table with a group row, code, a quote, a picture that cannot load and a rule. */
export const DEMO_DOC: Doc = [
  { t: 'heading', level: 1, children: [{ t: 'text', text: 'Qwen3.5-4B' }] },
  {
    t: 'p',
    children: [
      { t: 'text', text: 'Мультимодальна модель на 4 мільярди параметрів: ' },
      { t: 'strong', children: [{ t: 'text', text: 'текст і зір' }] },
      { t: 'text', text: ', контекст ' },
      { t: 'code', text: '262144' },
      { t: 'text', text: ' токенів. ' },
      {
        t: 'link',
        href: 'https://huggingface.co/Qwen',
        children: [{ t: 'text', text: 'Сторінка авторів' }],
      },
    ],
  },
  { t: 'heading', level: 2, children: [{ t: 'text', text: 'Будова' }] },
  {
    t: 'list',
    ordered: false,
    items: [
      [words('Мовна модель')],
      [
        words('Увага'),
        { t: 'list', ordered: true, items: [[words('Голови для Q')], [words('Голови для KV')]] },
      ],
    ],
  },
  { t: 'heading', level: 3, children: [{ t: 'text', text: 'Результати' }] },
  {
    t: 'table',
    rows: [
      [
        { children: [], head: true },
        ...[
          'GPT-OSS-120B',
          'GPT-OSS-20B',
          'Qwen3-Next-80B',
          'Qwen3-30B-A3B',
          'Qwen3.5-9B',
          'Qwen3.5-4B',
        ].map((text) => ({
          children: [{ t: 'text' as const, text }],
          head: true as const,
        })),
      ],
      [{ children: [{ t: 'text', text: 'Знання і STEM' }], span: 7 }],
      cells('MMLU-Pro', '80.8', '74.8', '82.7', '80.9', '82.5', '79.1'),
      cells('GPQA Diamond', '80.1', '71.5', '77.2', '73.4', '81.7', '76.2'),
    ],
  },
  { t: 'code', text: 'llama-server -m Qwen3.5-4B-Q4_K_M.gguf -c 8192', lang: 'shell' },
  { t: 'quote', children: [words('Модель думає перед відповіддю за замовчуванням.')] },
  {
    t: 'image',
    src: 'https://huggingface.co/x/y/resolve/main/none.png',
    alt: 'Картинка, що не завантажилась',
  },
  { t: 'rule' },
];
