<script setup lang="ts">
import { w } from '../../shared/i18n/index.ts';
import { PRODUCT_NAME, WORKSPACE_COLORS } from '@onart/contracts';
import { computed, onBeforeUnmount, ref } from 'vue';

import {
  CAddressCell,
  CButton,
  CCatalogCard,
  CCatalogHead,
  CCatalogPane,
  CCatalogRows,
  CCellSelect,
  CChip,
  CColorTile,
  CConfirm,
  CConnRow,
  CDivider,
  CDragBadge,
  CDropZone,
  CEmptyState,
  CFacts,
  CField,
  CFilterPopover,
  CFilterTag,
  CFitCard,
  CFitMark,
  CSharedMark,
  CHubDetail,
  CHubEmpty,
  CHubWide,
  CHubFacts,
  CHubDownloads,
  CHubFiles,
  CHubHead,
  CHubList,
  CHubSection,
  CDoc,
  CHubStatus,
  CHubStrip,
  CHubThumb,
  CProviderLogo,
  CEngineLogo,
  CEngineRow,
  CPathButtons,
  CFolderCell,
  CTopBlock,
  CProviderStack,
  CIcon,
  CIconButton,
  CImageStage,
  CImageViewer,
  CKbd,
  CMenu,
  CModalBox,
  CBook,
  CMoreMenu,
  CRowMenu,
  CNameField,
  CNavRow,
  CNoteLine,
  COnartMark,
  CPage,
  CPageGroup,
  CPageRow,
  CPopover,
  CProgress,
  CRefCircles,
  CRemoveBadge,
  CQr,
  CRecommendedSlider,
  CRestoreDialog,
  CSectionHeader,
  CSearchField,
  CSecretField,
  CSegmented,
  CSegments,
  CServerPage,
  CSettingRow,
  CHoverCard,
  CShareBar,
  CShareRing,
  CSlider,
  CStepper,
  CSwitch,
  CSwitchRow,
  CToast,
  CTooltip,
  ICON_NAMES,
  showToast,
} from '../../shared/ui/index.ts';

import { CWorkspaceLook } from '../../entities/workspace/index.ts';
import { NO_KEYS, profileKeys, shortcutKeys, useRowMenu } from '../../shared/lib/index.ts';
import {
  CGalleryAddDoor,
  CGalleryPending,
  CGalleryTile,
  CGalleryTileCard,
  litSegments,
  pressedRun,
  pressVoteSegment,
} from '../../widgets/c-gallery/index.ts';
import {
  DEMO_CARD,
  DEMO_DOC,
  DEMO_CARD_FACTS,
  DEMO_MARKS,
  DEMO_FACETS,
  DEMO_FIELDS,
  DEMO_LIST_STATES,
  DEMO_MAKERS_ALL,
  DEMO_NONE,
  DEMO_PROVIDERS,
  DEMO_SORTS,
  DEMO_SOURCE_FIELDS,
  DEMO_VARIANTS,
  THUMB,
  THUMB_BRIGHT,
  THUMB_BUSY,
} from './catalog-demo.ts';
import { DEMO_CARDS, DEMO_DIFFUSION, DEMO_FIT, DEMO_OWN, DEMO_STATUS_MARKS } from './card-demo.ts';
import { DEMO_FILES, DEMO_GROUPS, DEMO_PICKS } from './file-demo.ts';
import MaskDemo from './mask-demo.vue';

import type { Facet, Filters, WorkspaceColor, WorkspaceIcon } from '@onart/contracts';

import type {
  CompareMode,
  DropTarget,
  HubFileRow,
  IconName,
  MenuEntry,
  MenuItem,
  PageSpec,
  RefCircleItem,
} from '../../shared/ui/index.ts';
import type { FrameCard } from '../../entities/frame/index.ts';
import type {
  FrameEntry,
  PendingEntry,
  VoteSegment,
  VoteView,
} from '../../widgets/c-gallery/index.ts';

/**
 * The component showcase at `/app/#/kit`: every `shared/ui` component in every state
 * and every registry icon, so a look is judged on one page and a change to a component shows
 * everywhere it is used. A page of the app, not a test: it draws live components.
 */

/** The tile's hint card (a `c-tooltip` with `card`): the name and its date, the row of cells, the steps, a prompt long enough to be cut at the third line. */
const KIT_TIP: FrameCard = {
  text: 'a fox in snow',
  head: ['frame-0001.png'],
  date: '14:20',
  cells: [
    { icon: 'model-diffusion', value: 'Qwen-Image 2.1' },
    { icon: 'ratio-2-3', value: '2:3' },
    { icon: 'steps', value: '25' },
  ],
  chain: [
    { icon: 'cutout', value: 'Без фону' },
    { icon: 'upscale', value: '1024×1536 → 2048×3072', working: true },
  ],
  prompt:
    'a red fox in deep snow at dusk, soft rim light, shallow depth of field, falling flakes, a pine forest behind it, muted blue shadows, a quiet winter evening, photographic grain, wide lens, a long and careful description that goes past three lines',
  whole: false,
};
const tipTarget = ref<HTMLElement | null>(null);
const cardTarget = ref<HTMLElement | null>(null);
const kitShares = [
  { kind: 'onart', share: 0.2, word: 'Onart', size: '4,9GB' },
  { kind: 'other', share: 0.3, word: 'Інші програми', size: '7,3GB' },
  { kind: 'free', share: 0.5, word: 'Вільно', size: '12,3GB' },
];
const PENDING_BASE: PendingEntry = {
  kind: 'pending',
  key: 'kit',
  id: 'job_0000000000',
  turnId: 'trn_0000000000',
  more: 0,
  nth: 1,
  total: 1,
  model: 'qwen',
  seed: 1,
  prompt: '',
  settled: null,
  state: 'running',
  progress: null,
  loading: false,
  count: null,
  skip: false,
  previewUrl: null,
  aspect: 4 / 5,
};
/** The add door: the corner square at rest and busy, the same square on the phone, and the empty collection's white button at rest and busy. */
const ADD_DOORS: { note: string; busy: boolean; phone: boolean; labelled: boolean }[] = [
  { note: 'квадрат у куті: у спокої', busy: false, phone: false, labelled: false },
  { note: 'вантажу: іконка дихає', busy: true, phone: false, labelled: false },
  { note: 'телефон: той самий квадрат', busy: false, phone: true, labelled: false },
  { note: 'порожня добірка: кнопка', busy: false, phone: false, labelled: true },
  { note: 'порожня добірка: вантажу', busy: true, phone: false, labelled: true },
];
/** The width of a tile on the phone's two-column gallery. */
const PHONE_TILE = 170;

/** One work tile of the showcase: the box's width (the panel's by default) and a paused queue. */
interface PendingDemo {
  note: string;
  entry: PendingEntry;
  paused?: boolean;
  width?: number;
}
const COUNTING: PendingEntry = {
  ...PENDING_BASE,
  count: { step: 15, steps: 25 },
  progress: 0.62,
  nth: 2,
  total: 4,
  more: 2,
};
const PENDING: PendingDemo[] = [
  { note: 'у черзі', entry: { ...PENDING_BASE, state: 'queued' } },
  { note: 'пауза', entry: { ...PENDING_BASE, state: 'queued' }, paused: true },
  {
    note: 'модель завантажується',
    entry: { ...PENDING_BASE, state: 'waiting_model', loading: true },
  },
  { note: 'у черзі: 1 / 4', entry: { ...PENDING_BASE, state: 'queued', total: 4, more: 3 } },
  ...[0.1, 0.5, 0.9].map((progress): PendingDemo => ({
    note: `один кадр, ${String(Math.round(progress * 100))} %, з картинкою`,
    entry: {
      ...PENDING_BASE,
      count: { step: Math.round(progress * 25), steps: 25 },
      progress,
      previewUrl: THUMB_BUSY,
    },
  })),
  ...[0, 3, 24].map((step): PendingDemo => ({
    note: `крок ${String(step)} з 25: ${step === 3 ? 'з кнопкою пропуску' : 'без кнопки пропуску'}`,
    entry: {
      ...COUNTING,
      count: { step, steps: 25 },
      progress: step / 25,
      skip: step === 3,
      previewUrl: THUMB_BUSY,
    },
  })),
  {
    note: 'крок 3 з 25: вузька плитка (під 140 px)',
    entry: { ...COUNTING, count: { step: 3, steps: 25 }, skip: true, previewUrl: THUMB_BUSY },
    width: 120,
  },
  { note: 'чотири кадри, другий, 62%', entry: { ...COUNTING, previewUrl: THUMB_BUSY } },
  { note: 'те саме до першої картинки', entry: COUNTING },
  { note: 'чотири кадри: яскрава картинка', entry: { ...COUNTING, previewUrl: THUMB_BRIGHT } },
  {
    note: 'картинка без лічильника',
    entry: { ...COUNTING, count: null, progress: null, previewUrl: THUMB },
  },
  {
    note: 'вузька плитка (під 140 px)',
    entry: { ...COUNTING, previewUrl: THUMB_BUSY },
    width: 120,
  },
  { note: 'вузька плитка до картинки', entry: COUNTING, width: 120 },
  { note: 'найвужча (під 88 px)', entry: { ...COUNTING, previewUrl: THUMB_BUSY }, width: 80 },
];
/** A finished card whose next version is being made: its tile wears the work (with the live picture, and without one: the card's own picture dimmed). */
const CARD_BASE: FrameEntry = {
  kind: 'frame',
  key: 'kit-card',
  id: 'frm_0000000001',
  cardId: 'frm_0000000001',
  versions: 2,
  width: 4,
  height: 5,
  comment: null,
  agent: false,
  agentHint: '',
  imported: false,
  uploaded: false,
  badge: null,
  model: null,
  hasParams: true,
  transparent: false,
};
const CARDS: { note: string; entry: FrameEntry }[] = [
  {
    note: 'нова версія картки: з картинкою',
    entry: { ...CARD_BASE, work: { ...COUNTING, previewUrl: THUMB_BUSY } },
  },
  { note: 'нова версія картки: без власної картинки', entry: { ...CARD_BASE, work: COUNTING } },
];
// the phone's work tiles are the same states under a finger: the «⋯» of a request's tile stands first in the chip's row
/** A work tile's box in the showcase: its own width, else a phone's two-column tile under a finger, else the panel's. */
const widthOf = (one: PendingDemo, touch: boolean): string | undefined => {
  const width = one.width ?? (touch ? PHONE_TILE : undefined);
  return width === undefined ? undefined : `${String(width)}px`;
};
const PENDING_LISTS = [
  { title: 'Плитки в роботі', touch: false },
  { title: 'Плитки в роботі: дотик', touch: true },
];

// the context menu of a list's row: a click on the line asks it where the pointer is
const rowMenu = useRowMenu();

// what no longer fits in a row, behind «Ще»
const MORE: MenuItem[] = [
  { value: 'refs', label: 'У референси', icon: 'ref-add', kbd: shortcutKeys('frame.ref') },
  { value: 'edit', label: 'Правити', icon: 'edit', kbd: shortcutKeys('frame.edit') },
  { value: 'detail', label: 'Деталізувати', icon: 'detail', kbd: shortcutKeys('frame.detail') },
];
const MODELS: MenuEntry[] = [
  { head: 'Локальні' },
  { value: 'qwen', label: 'Qwen Image 2.1', meta: ['12GB', 'fp8'] },
  { value: 'flux', label: 'FLUX.2 klein', meta: '8GB' },
  { value: 'stub', label: 'Заглушка' },
];
const LORAS: MenuEntry[] = [
  { value: 'film', label: 'Плівка' },
  { value: 'ink', label: 'Туш' },
  { value: 'neon', label: 'Неон' },
  // a row that still picks but stands back (a LoRA that does not fit the model), its reason as the meta
  { value: 'anime', label: 'Аніме', muted: true, meta: 'не підходить' },
];
// a menu whose choice rows carry icons: no check column, the chosen row filled; the compact slider first, as the narrow toolbar's «⋯» has it
const ICON_CHOICES: MenuEntry[] = [
  { head: 'Кадри' },
  { value: 'filter:all', label: 'Усі кадри', icon: 'gallery', radio: true },
  { value: 'filter:like', label: 'Лише вподобані', icon: 'thumb-up', radio: true },
  'sep',
  { head: 'Вид' },
  { value: 'group:rows', label: 'Рядами', icon: 'view-rows', radio: true },
  { value: 'group:tiles', label: 'Плитками', icon: 'view-tiles', radio: true },
];
const iconMenuRows = ref(240);
const iconMenuEntries = computed<MenuEntry[]>(() => [
  {
    value: 'row-height',
    label: w().common.frameSize,
    slider: { current: iconMenuRows.value, min: 120, max: 720, step: 8, defaultValue: 240 },
  },
  'sep',
  ...ICON_CHOICES,
]);
const iconMenu = ref<readonly string[]>(['filter:all', 'group:tiles']);
/** A pick replaces its group's value, as the toolbar's menu does (picking the chosen one keeps it). */
function pickIconMenu(values: string | readonly string[] | null): void {
  const next = typeof values === 'string' ? [values] : (values ?? []);
  const added = next.find((value) => !iconMenu.value.includes(value));
  if (added !== undefined) {
    const group = added.slice(0, added.indexOf(':') + 1);
    iconMenu.value = [...iconMenu.value.filter((value) => !value.startsWith(group)), added];
  }
}
// workspace rows with a colour stripe (`stripe`): the stripe, the icon in the menu's grey, the name — the «Перемістити в простір…» folder
const STRIPES: MenuEntry[] = [
  { value: 'ws:teal', label: 'Робота', icon: 'folder', stripe: 'teal' },
  { value: 'ws:violet', label: 'Особисте', icon: 'folder', stripe: 'violet' },
  { value: 'ws:grey', label: 'Чернетки', icon: 'folder', stripe: 'grey' },
];
// a library list: a kept action row, a folder row, saved rows with a tooltip and their own actions
const LIBRARY: MenuEntry[] = [
  {
    value: 'save',
    label: 'Зберегти промт',
    icon: 'prompt-save',
    kbd: shortcutKeys('generate.save-prompt'),
    keep: true,
  },
  'sep',
  {
    value: 'lora',
    label: 'ink-wash',
    icon: 'folder',
    children: [{ value: 'word:0', label: 'inkwash' }],
  },
  'sep',
  { value: 'item:1', label: 'Мінімалізм', hint: 'мінімалізм, чисті лінії', more: true },
  { value: 'item:2', label: 'Золота година', hint: 'золота година', more: true },
];
// the profile menu's rows: a mark per row in its fill form when chosen, meta parts in columns that stand at one x, a built-in row
// ending with its own act («Дублювати»), an own row with the arrow to its page
const PROFILES: MenuEntry[] = [
  { head: 'Вбудовані' },
  ...(
    [
      ['sketch', 'Ескіз', 'profile-sketch', '768 px', '20 кроків'],
      ['standard', 'Стандарт', 'profile-standard', '1024 px', '25 кроків'],
      ['detail', 'Деталь', 'profile-detail', '2048 px', '36 кроків'],
    ] as const
  ).map(([value, label, icon, size, steps], i): MenuEntry => ({
    value,
    label,
    icon,
    meta: [size, steps],
    kbd: profileKeys(i) ?? NO_KEYS,
    trail: { value: `copy:${value}`, icon: 'duplicate', label: 'Дублювати', quiet: true },
  })),
  'sep',
  { head: 'Мої' },
  {
    value: 'own',
    label: 'Банер',
    icon: 'profile-own',
    meta: ['2048 px', '30 кроків'],
    kbd: profileKeys(3) ?? NO_KEYS,
    more: 'page',
  },
];
const profile = ref<string | readonly string[] | null>('standard');
// a row whose label is a name field that stays (an own profile's page: [← · name · ✓]): the icon presses, the field types
const FIELD_ROW: MenuEntry[] = [
  {
    value: 'back',
    label: 'Банер',
    icon: 'back',
    action: true,
    keep: true,
    field: {
      label: 'Назва профілю',
      maxlength: 24,
      check: 'Перейменувати',
      save: () => Promise.resolve(true),
    },
  },
];
// the frame's context menu, straight from the approved mockup (frameMenu): [icon · verb · keys]; the keycaps are the table's row of the id
type ActionRow = readonly [value: string, label: string, icon: IconName, key?: string];
const ACTION_ROWS: readonly (ActionRow | 'sep')[] = [
  ['open', 'Відкрити', 'preview', 'preview.full-area'],
  'sep',
  ['refs', 'У референси', 'ref-add', 'frame.ref'],
  ['insert', 'Промт у поле', 'prompt-insert', 'frame.prompt'],
  ['edit', 'Правити', 'edit', 'frame.edit'],
  'sep',
  ['variants', 'Згенерувати ще раз', 'variants'],
  ['detail', 'Деталізувати', 'detail', 'frame.detail'],
  ['upscale', 'Збільшити до 2048', 'upscale', 'frame.upscale'],
  ['cutout', 'Вирізати фон', 'cutout', 'frame.cutout'],
  'sep',
  ['save', 'Зберегти як…', 'save', 'frame.save'],
  ['reveal', 'Показати в теці', 'folder-open', 'frame.reveal'],
  ['copy-image', 'Копіювати зображення', 'copy', 'frame.copy-image'],
  ['copy-prompt', 'Копіювати промт', 'copy', 'frame.copy-prompt'],
  ['copy-seed', 'Копіювати сид', 'copy'],
  'sep',
  ['select-all', 'Виділити все', 'select-all', 'gallery.select-all'],
  'sep',
  ['like', 'Подобається', 'thumb-up', 'frame.like'],
  ['dislike', 'Не подобається', 'thumb-down', 'frame.dislike'],
];
const ACTIONS: MenuEntry[] = [
  ...ACTION_ROWS.map((one): MenuEntry =>
    one === 'sep'
      ? 'sep'
      : {
          value: one[0],
          label: one[1],
          icon: one[2],
          ...(one[3] === undefined ? {} : { kbd: shortcutKeys(one[3]) }),
        },
  ),
  {
    value: 'trash',
    label: 'У кошик',
    icon: 'trash',
    kbd: shortcutKeys('frame.trash'),
    danger: true,
  },
  // a row with another form while Shift is held (a project's «У кошик»)
  {
    value: 'trash-or-purge',
    label: 'Колекція в кошик',
    icon: 'trash',
    kbd: shortcutKeys('gallery.trash-project'),
    shifted: {
      label: 'Видалити колекцію назавжди',
      kbd: shortcutKeys('gallery.delete-project'),
      danger: true,
    },
  },
];
// the model's pick wears the crown; `words` is the row's tooltip on the PC and a second line on the phone's sheet; a row with none stays one line
const SAMPLERS: MenuEntry[] = [
  { value: 'euler', label: 'euler', icon: 'recommended-file', words: 'швидкий і стабільний' },
  { value: 'dpmpp', label: 'dpmpp_2m', words: 'чіткі деталі' },
  'sep',
  { head: 'Інші' },
  { value: 'heun', label: 'heun', words: 'точніший, повільніший' },
  { value: 'lcm', label: 'lcm' },
  {
    value: 'sde',
    label: 'dpmpp_sde',
    disabled: true,
    meta: 'Немає моделі',
    hint: 'Немає моделі для цього семплера. Знайти в каталозі',
    words: 'Немає моделі для цього семплера. Знайти в каталозі',
  },
];
const QUANTS: MenuEntry[] = [
  {
    value: 'bf16',
    label: 'BF16',
    meta: ['не перевірено', 'більше за VRAM', 'не завантажено', '13,3GB'],
  },
  { value: 'int8', label: 'INT8', meta: ['типовий', 'на диску', '9,5GB'] },
  { value: 'int4', label: 'INT4', meta: ['спільнота', 'не завантажено', '3,4GB'] },
];
const SCHEDULERS: MenuEntry[] = [
  { value: 'simple', label: 'simple' },
  { value: 'karras', label: 'karras' },
];
const COUNTS: MenuEntry[] = [1, 2, 3, 4, 6, 8].map((n) => ({ value: String(n), label: String(n) }));
const RATIOS = [
  { value: '16:9', label: '16:9', icon: 'ratio-16-9' },
  { value: '4:3', label: '4:3', icon: 'ratio-4-3' },
  { value: '1:1', label: '1:1', icon: 'ratio-1-1' },
  { value: '3:4', label: '3:4', icon: 'ratio-3-4' },
  { value: '9:16', label: '9:16', icon: 'ratio-9-16' },
  // a ratio only one model offers: its proportion icon is drawn from the numbers
  { value: '21:9', label: '21:9', icon: 'ratio-21-9' },
] as const;
const FILTER = [
  { value: 'all', label: 'Усі' },
  { value: 'liked', label: 'Вподобані' },
  { value: 'disliked', label: 'Дизлайкнуті' },
] as const;
const VOTE_FILTER = [
  { value: 'none', label: 'Без оцінки' },
  { value: 'like', label: 'Вподобані' },
  { value: 'dislike', label: 'Дизлайкнуті' },
] as const;
const VIEW = [
  { value: 'gallery', icon: 'gallery', title: 'Галерея' },
  { value: 'group', icon: 'view-rows', title: 'Показати рядами' },
] as const;
// two groups under a thin divider, the second one with the colour of its brush before each word (the «Промти» section's modes)
const MODES = [
  { value: 'create', label: 'Новий промт' },
  { value: 'edit', label: 'Правка' },
  { value: 'describe', label: 'Опис кадру' },
  { value: 'remove', label: 'Прибрати', dot: 'var(--mask-remove-light)', divider: true },
  { value: 'fix', label: 'Виправити', dot: 'var(--mask-edit-light)' },
  { value: 'detail', label: 'Деталізувати', dot: 'var(--mask-detail-light)' },
] as const;

// the mark's intro plays again when this key changes
const introRun = ref(0);
// each press is an agent command: the `>_` in the O lights and fades
const agentRun = ref(0);
const model = ref<string | readonly string[] | null>('qwen');
const loras = ref<string | readonly string[] | null>(['film', 'neon']);
const none = ref<string | readonly string[] | null>(null);
const quant = ref<string | readonly string[] | null>('int8');
const device = ref('gpu');
const phoneAccess = ref(true);
const autostart = ref(false);
const kitSecret = ref('');
const kitSecretShown = ref(false);
const kitSecretStored = ref(true);
const kitSwitchRow = ref(false);
const pageUrl = ref('http://127.0.0.1:8080');
const pageTemperature = ref(0.7);
const pageSteps = ref(30);
const pageSide = ref(1024);
/** The same kind of page as data: a pure view builds it, `<c-page :spec>` draws it. */
const pageSpec = computed<PageSpec>(() => ({
  head: { testPrefix: 'kit-page', title: 'Інший сервер' },
  rows: [
    {
      kind: 'cells',
      key: 'url',
      cells: [
        {
          key: 'url',
          is: CField,
          props: { cell: true, label: 'Сервер', modelValue: pageUrl.value },
        },
      ],
    },
    {
      kind: 'block',
      key: 'temperature',
      items: [
        {
          key: 'temperature',
          is: CSlider,
          props: {
            label: 'Температура',
            modelValue: pageTemperature.value,
            min: 0,
            max: 2,
            step: 0.05,
          },
        },
      ],
    },
  ],
}));
const multi = ref<string | readonly string[] | null>(['ink']);
const lastAction = ref('немає');
/** The workspace look popover of the showcase: the pick is kept here. */
const lookIcon = ref<WorkspaceIcon | null>(null);
const lookColor = ref<WorkspaceColor | null>(null);
const lookName = ref('Основний');
/** The showcase keeps the name in the page: every name is stored. */
function saveLookName(name: string): Promise<boolean> {
  lookName.value = name;
  return Promise.resolve(true);
}
const prompt = ref('абстрактні хвилі, бірюзовий і фіолетовий градієнт');
const negative = ref('');
const seed = ref('1234567890');
const kitPassword = ref('');
const seedFixed = ref(false);
const strength = ref('0,75');
/** The reference circles of the showcase: the base first, a picture-less one, a dimmed one. */
const CIRCLES = [
  { key: 'a', src: THUMB, hint: 'База\nЗняти базу', base: true },
  { key: 'b', src: THUMB, hint: 'Зобр. 2\nЗробити базою' },
  { key: 'c', hint: 'Зобр. 3\nЗробити базою' },
  { key: 'd', src: THUMB, hint: 'Зобр. 4\nЗробити базою', muted: true },
];
/** A base with its mask over it (the mask's own picture), then the references: the two stacks; and the same with the mask's glyph, dim (the mode ignores the area). */
const MASK_CIRCLES = [
  { key: 'a', src: THUMB, hint: 'База\nВідкрити', base: true },
  { key: 'mask', src: THUMB, hint: 'Ділянка\nПравити ділянку', mask: true },
  { key: 'b', src: THUMB, hint: 'Зобр. 2\nВідкрити' },
  { key: 'c', src: THUMB, hint: 'Зобр. 3\nВідкрити' },
];
const MASK_UNUSED = [
  { key: 'a', src: THUMB, hint: 'База\nВідкрити', base: true },
  { key: 'mask', hint: 'Ділянка\nПравити ділянку', mask: true, muted: true },
];
/** The viewer's history of a card whose request is under way: the main, a made version, the seed that draws (filling, with its percent), the seeds that wait. */
const HISTORY_CELLS = [
  { key: 'a', src: THUMB, hint: 'Основна', mark: 'main' },
  { key: 'b', src: THUMB, hint: 'Зробити основною' },
  { key: 'draw', src: THUMB, hint: 'Створюється', plain: true, fill: 0.42, removable: false },
  { key: 'wait3', hint: 'У черзі', plain: true, queued: '4/5', removable: false },
  { key: 'wait4', hint: 'У черзі', plain: true, queued: '5/5', removable: false },
] satisfies RefCircleItem[];
/** The showcase's draggable row: the circles in the order the user leaves them. */
const dragged = ref<RefCircleItem[]>([...MASK_CIRCLES]);
/** A drop of the draggable row: over the base the circle becomes the base (the old base is the first reference, its mask goes); among the references the base goes back to them. */
function moveKit(key: string, to: DropTarget): void {
  const item = dragged.value.find((one) => one.key === key);
  if (item === undefined) {
    return;
  }
  const loose = dragged.value.filter((one) => one.key !== key && one.mask !== true);
  const plain = (one: RefCircleItem): RefCircleItem => ({ ...one, base: false });
  if (to.stack === 'base') {
    dragged.value = [{ ...item, base: true }, ...loose.map(plain)];
  } else if (item.base === true) {
    dragged.value = [...loose.slice(0, to.at), plain(item), ...loose.slice(to.at)].map(plain);
  } else {
    const rest = loose.filter((one) => one.base !== true);
    const base = loose.filter((one) => one.base === true);
    const masks = dragged.value.filter((one) => one.mask === true);
    dragged.value = [...base, ...masks, ...rest.slice(0, to.at), item, ...rest.slice(to.at)];
  }
}
const sampler = ref<string | readonly string[] | null>('euler');
const scheduler = ref<string | readonly string[] | null>('simple');
const count = ref<string | readonly string[] | null>('4');
const cfg = ref(1);
const liked = ref(false);
const steps = ref(30);
const sizeWidth = ref(1024);
const sizeHeight = ref(576);
const sizeLocked = ref(true);
// the pictures of a model card's strip: eight tiles of the stand-in gradients, so the strip scrolls and shows its ‹ ›
const HUB_FILES: readonly HubFileRow[] = [
  {
    path: 'model-Q6_K.gguf',
    name: 'Q6_K',
    recommended: true,
    fit: 'full',
    need: '≈ 4,4GB',
    word: null,
    hint: undefined,
    size: '3,4GB',
    action: 'installed',
    label: w().common.installed,
  },
  {
    path: 'model-Q4_K_M.gguf',
    word: '42%',
    hint: undefined,
    size: '2,6GB',
    action: 'cancel',
    label: w().common.stopDownload,
  },
  {
    path: 'model-F16.gguf',
    word: 'не підходить',
    hint: 'Не підходить до цієї моделі',
    size: '8GB',
    action: null,
    label: '',
  },
];
// the catalog kit: the live head keeps its search, sort, filters and the counts the popover asks for
const catalogSearch = ref('');
const catalogSort = ref('recommended');
const catalogFilters = ref<Filters>({ quant: ['Q4_K_M', 'Q5_K_M', 'Q6_K'] });
const catalogOpen = ref(false);
const catalogFacets = ref<readonly Facet[]>(DEMO_FACETS);
/** A long field became current: the caller answers with its whole list, and only that field's (the makers have a long tail to page). */
function expandFacet(field: string): void {
  catalogFacets.value = DEMO_FACETS.map((one) => {
    if (one.field !== field) {
      return one;
    }
    return field === 'maker' ? DEMO_MAKERS_ALL : { ...one, more: 0 };
  });
}
const tagsOnly = ref<Filters>({ maker: ['Qwen'], memory: 'all', adult: 'only' });
const variant = ref<string | readonly string[] | null>('fp8');
const quietHead = ref<Filters>({ memory: 'all' });
const quietOpen = ref(false);
// the source choice before the search: «Усі» of four sources (the menu opens), a chosen source, «Усі» of three and of two
const sourceAll = ref<Filters>({});
const sourceOne = ref<Filters>({ provider: ['civitai'] });
const sourceFew = ref<Filters>({});
/** The catalog list on rows an entity decided: the first two demo cards in `c-catalog-rows`' shape. */
const DEMO_ROWS = DEMO_CARDS.slice(0, 2).map((card) => ({
  ...card,
  title: card.id,
  hint: undefined,
  thumb: undefined,
}));
const inlineFilters = ref<Filters>({ maker: ['Qwen'] });
/** The whole list body of a catalog section: the head over the rows, with the «Лише встановлені» toggle. */
const paneSearch = ref('');
const plainSearch = ref('');
const closableSearch = ref('open');
const paneFilters = ref<Filters>({});
const paneInstalled = ref(false);

const HUB_STRIP = [THUMB, THUMB_BRIGHT, THUMB_BUSY]
  .flatMap((preview, round) =>
    [0, 1, 2].map((one) => ({ preview, prompt: round + one === 0 ? 'a pencil fox' : undefined })),
  )
  .slice(0, 8);
// the viewer: the gallery's stage (counter, «Вписати | 100%», the view switch) and the model card's light form, on
// one picture standing in for a 3 : 2 original; the light form opens on a press (it takes the focus when it opens)
const VIEWER_SIZE = { width: 1500, height: 1000 };
const VIEWER_IMAGES = [THUMB, THUMB_BRIGHT, THUMB_BUSY].map((src, one) => ({
  src,
  label: `Приклад ${String(one + 1)}`,
}));
const viewerOpen = ref(false);
const viewing = ref(0);
const stageFull = ref(false);
// the stage in a comparison: the second frame of another shape, its checkerboard under it, «Шторка» or «Поруч»
const AGAINST = {
  key: 'kit-against',
  src: THUMB,
  size: { width: 1000, height: 1500 },
  checker: true,
};
const compareMode = ref<CompareMode>('curtain');
const compareSplit = ref(0.5);
const scale = ref(10);
const percent = ref(50);
const tile = ref(60);
const frames = ref(4);
const zoomStops = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300];
const zoomPercent = ref(100);
const idleStops = [1, 5, 10, 15, 30, 60, 1441];
const idleMinutes = ref(10);
const ratio = ref('16:9');
const filter = ref('all');
// the gallery's own vote filter: any set of the three items is lit (`range`), adjacent ones under one background, a separated pair under two
const voteView = ref<VoteView>('all');
const voteLit = computed(() => litSegments(voteView.value));
const view = ref('gallery');
const mode = ref('fix');
const pressed = ref(true);
const negativeOpen = ref(false);
const detailsOpen = ref(true);
const confirmOpen = ref(false);
const restoreOpen = ref(false);
const restoreTarget = ref('qwen');
const restoreWaitOpen = ref(false);
const restoreWaitTarget = ref('');
const keepOpen = ref(false);
/** The modal shell's sizes, each opened by a button; one stands at a time. */
const MODAL_SIZES = ['sheet', 'book', 'wide', 'full'] as const;
const modalSize = ref<(typeof MODAL_SIZES)[number] | null>(null);
const keepPlace = ref('qwen');
const renamed = ref('Банер');
/** The showcase's rename: stores the name at once, so the field can be tried. */
const renameDemo = (name: string): Promise<boolean> => {
  renamed.value = name;
  return Promise.resolve(true);
};

function toastUndo(): void {
  showToast({
    text: 'Кадр у кошику',
    mark: 'trash',
    undo: () => {
      lastAction.value = 'скасовано';
    },
    redo: () => {
      lastAction.value = 'повернуто';
    },
  });
}

const TOAST_RUN_GAP_MS = 400;
const TOAST_RUN_TTL_MS = 6000;
const TOAST_RUN_TEXTS = ['Збережено', 'Кадр перенесено', 'Кадр у кошику'];
let toastRunTimers: ReturnType<typeof setTimeout>[] = [];

/**
 * Three distinct toasts one after another, a gap apart (never one series): the newest takes the bottom place, the older ones move up. They
 * stay long enough to look at the stack.
 */
function toastRun(): void {
  toastRunTimers.forEach(clearTimeout);
  toastRunTimers = TOAST_RUN_TEXTS.map((text, i) =>
    setTimeout(() => showToast({ text, ttl: TOAST_RUN_TTL_MS }), i * TOAST_RUN_GAP_MS),
  );
}
onBeforeUnmount(() => {
  toastRunTimers.forEach(clearTimeout);
});
</script>

<template>
  <div class="p-kit">
    <header class="p-kit__head">
      <h1 class="p-kit__title">Компоненти {{ PRODUCT_NAME }}</h1>
      <span class="p-kit__note">{{ ICON_NAMES.length }} іконок · усі стани</span>
    </header>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Комірки параметрів</h2>
      <div class="p-kit__demo p-kit__demo_flush">
        <div class="p-kit__cells">
          <c-cell-select v-model="model" class="p-kit__cell" label="Модель" :entries="MODELS" />
          <c-cell-select
            v-model="loras"
            class="p-kit__cell"
            label="LoRA"
            mode="multi"
            :entries="LORAS"
            summary="2 LoRA"
            align="end"
          />
        </div>
        <div class="p-kit__cells">
          <c-cell-select v-model="none" class="p-kit__cell" label="Порожня" :entries="LORAS" />
          <c-cell-select
            v-model="model"
            class="p-kit__cell"
            label="Недоступна"
            :entries="MODELS"
            disabled
          />
        </div>
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Вибір у рядку керування (inline)</h2>
      <div class="p-kit__demo">
        <div class="p-kit__row">
          <c-cell-select
            v-model="quant"
            inline
            label="Квант файлу"
            :entries="QUANTS"
            align="end"
            :min-width="320"
          />
          <c-cell-select
            v-model="quant"
            inline
            filled
            label="Квант файлу на заливці"
            :entries="QUANTS"
            align="end"
            :min-width="320"
          />
          <c-segmented
            v-model="device"
            label="Де працює кодувальник тексту"
            :options="[
              { value: 'gpu', label: 'GPU' },
              { value: 'cpu', label: 'CPU', disabled: true, hint: 'CPU — лише для BF16' },
            ]"
          />
        </div>
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Перемикач і рядок налаштування (on / off)</h2>
      <div class="p-kit__rows" data-testid="kit-setting-rows">
        <c-setting-row :title="w().common.lanAccess" description="Відкривається з будь-якої мережі">
          <template #note>Лише цей ПК</template>
          <c-switch v-model="phoneAccess" :label="w().common.lanAccess" />
        </c-setting-row>
        <c-divider />
        <c-setting-row
          title="Запускати разом із Windows"
          description="Onart стартує, коли ви входите в систему"
        >
          <c-switch v-model="autostart" label="Запускати разом із Windows" />
        </c-setting-row>
        <c-divider />
        <c-setting-row
          title="Дуже довга назва налаштування, яка не вміщається в один рядок поряд з перемикачем"
          description="Довгий опис у один рядок, який теж не вміщається в доступну ширину колонки тексту"
        >
          <c-switch :model-value="true" label="Довга назва" />
        </c-setting-row>
        <c-divider />
        <c-setting-row title="У RAM після простою" value="10m" />
        <c-divider />
        <c-setting-row
          :title="w().common.lanAccess"
          description="Відкривається з будь-якої мережі"
          value="Увімкнено"
          hint="Лише цей ПК"
        />
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Сторінка з рядків (c-page): шаблоном і з опису</h2>
      <div class="p-kit__pages">
        <div class="p-kit__rows" data-testid="kit-page-template">
          <c-page :head="{ testPrefix: 'kit-page-t', title: 'Інший сервер' }">
            <template #actions><c-button compact>Підключитися</c-button></template>
            <c-page-row :cells="1">
              <c-field v-model="pageUrl" cell label="Сервер" />
            </c-page-row>
            <c-page-row :cells="2">
              <c-field v-model="pageUrl" cell label="Ключ API" secret />
              <c-field v-model="pageUrl" cell label="Модель" />
            </c-page-row>
            <c-page-row :cells="1">
              <c-secret-field
                v-model="kitSecret"
                v-model:revealed="kitSecretShown"
                label="Ключ Civitai"
                :placeholder="kitSecretStored ? 'задано' : 'немає'"
                :stored="kitSecretStored"
                forget-label="Забути"
                show-label="Показати ключ"
                hide-label="Сховати ключ"
                test-id="kit-secret"
                @forget="kitSecretStored = false"
              />
            </c-page-row>
            <c-switch-row
              v-model="kitSwitchRow"
              title="Витрати агентів"
              description="Агенти можуть запускати платні моделі"
              test-id="kit-switch-row"
            />
            <c-page-row>
              <c-slider
                v-model="pageTemperature"
                label="Температура"
                :min="0"
                :max="2"
                :step="0.05"
              />
            </c-page-row>
            <c-page-group title="Стандарт">
              <c-page-row pair>
                <c-slider v-model="pageSteps" label="Кроки" :min="1" :max="60" />
                <c-slider v-model="pageSide" label="Розмір" :min="256" :max="2048" :step="64" />
              </c-page-row>
            </c-page-group>
            <c-page-group title="Група з кнопкою">
              <template #actions><c-button compact>Підключитися</c-button></template>
              <c-page-row :cells="2">
                <c-setting-row title="Сервер" value="http://127.0.0.1:8080/v1" />
                <c-setting-row title="Ключ API" value="немає" />
              </c-page-row>
            </c-page-group>
            <c-page-group title="Рядки списком (list)">
              <c-page-row list>
                <c-setting-row title="Перший рядок" description="Без риски між рядками" />
                <c-setting-row title="Другий рядок" description="Відступи ті самі, що в блока" />
              </c-page-row>
            </c-page-group>
          </c-page>
        </div>
        <div class="p-kit__rows" data-testid="kit-page-spec">
          <c-page :spec="pageSpec" />
        </div>
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Панель параметрів, 420 px</h2>
      <div class="p-kit__panel">
        <div class="p-kit__sec">
          <c-field v-model="prompt" label="Промт" multiline size="prompt" />
          <c-divider />
          <c-field v-model="negative" label="Негатив" />
        </div>
        <c-divider variant="zone" />
        <div class="p-kit__cells p-kit__cells_73">
          <div class="p-kit__cell p-kit__format">
            <span class="p-kit__label">Формат</span>
            <c-segmented v-model="ratio" label="Формат" layout="tiles" :options="RATIOS" />
          </div>
          <c-cell-select v-model="count" class="p-kit__cell" label="Кількість" :entries="COUNTS" />
        </div>
        <div class="p-kit__size" data-testid="kit-size">
          <c-slider
            v-model="sizeWidth"
            label="Ширина"
            unit=" px"
            :min="256"
            :max="2048"
            :step="32"
            :default-value="1024"
          />
          <c-icon-button
            icon="link-off"
            :label="sizeLocked ? 'Зняти фіксацію пропорцій' : 'Зафіксувати пропорції'"
            :pressed="sizeLocked"
            @click="sizeLocked = !sizeLocked"
          />
          <c-slider
            v-model="sizeHeight"
            label="Висота"
            unit=" px"
            :min="256"
            :max="2048"
            :step="32"
            :default-value="576"
          />
        </div>
        <div class="p-kit__cells">
          <div class="p-kit__cell p-kit__slider">
            <c-slider
              v-model="steps"
              label="Кроки"
              :min="4"
              :max="50"
              :default-value="25"
              :notch="25"
            />
          </div>
          <div class="p-kit__cell p-kit__slider">
            <c-slider
              v-model="percent"
              label="Прозорість"
              unit="%"
              :min="0"
              :max="100"
              :default-value="50"
            />
          </div>
        </div>
        <div class="p-kit__cells p-kit__cells_1">
          <c-field
            v-model="seed"
            class="p-kit__seed"
            label="Сид"
            placeholder="немає"
            cell
            numeric
            :muted="seedFixed"
          >
            <template #trailing>
              <c-icon-button
                quiet
                icon="lock-open"
                :label="seedFixed ? 'Зробити випадковим' : 'Зафіксувати сид'"
                :pressed="seedFixed"
                @click="seedFixed = !seedFixed"
              />
            </template>
          </c-field>
          <c-field v-model="kitPassword" label="Придумайте пароль" cell actions secret>
            <template #trailing>
              <span class="p-kit__actions">
                <c-icon-button icon="preview" label="Показати пароль" />
                <c-button quiet compact>Скасувати</c-button>
                <c-button compact>Зберегти</c-button>
              </span>
            </template>
          </c-field>
        </div>
        <div class="p-kit__cells p-kit__cells_1">
          <div class="p-kit__cell p-kit__slider">
            <c-slider v-model="cfg" label="cfg" :min="1" :max="8" :step="0.5" :default-value="1" />
          </div>
        </div>
        <div class="p-kit__cells">
          <c-cell-select
            v-model="sampler"
            class="p-kit__cell"
            label="Семплер"
            :entries="SAMPLERS"
          />
          <c-cell-select
            v-model="scheduler"
            class="p-kit__cell"
            label="Планувальник"
            :entries="SCHEDULERS"
          />
        </div>
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Поля</h2>
      <div class="p-kit__stack p-kit__demo">
        <c-field v-model="prompt" label="Промт" multiline size="prompt" />
        <c-field v-model="negative" label="Негатив" />
        <c-field v-model="seed" label="Сид" numeric :muted="seedFixed">
          <template #trailing>
            <c-icon-button
              quiet
              icon="lock-open"
              label="Зафіксувати сид"
              :pressed="seedFixed"
              @click="seedFixed = !seedFixed"
            />
          </template>
        </c-field>
        <c-field v-model="negative" placeholder="Що виправити" :clearable="false" />
        <c-field :model-value="'F:\\Gallery'" label="Галерея" cell readonly />
        <c-field :model-value="'F:\\Models'" label="Моделі" cell>
          <template #facts>Зʼєднано, 2 моделі</template>
        </c-field>
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Повзунки</h2>
      <div class="p-kit__stack p-kit__demo">
        <c-slider v-model="steps" label="Кроки" :min="1" :max="60" :default-value="30" />
        <c-slider
          v-model="percent"
          label="Прозорість"
          unit="%"
          :min="0"
          :max="100"
          :default-value="50"
        />
        <c-slider v-model="scale" label="Масштаб" unit="%" :min="1" :max="60" :default-value="10" />
        <c-slider
          v-model="zoomPercent"
          label="Кроки на шкалі"
          unit="%"
          :min="50"
          :max="300"
          :stops="zoomStops"
          :default-value="100"
        />
        <c-slider
          v-model="idleMinutes"
          label="Після простою"
          unit="m"
          :min="1"
          :max="1441"
          :limit="1440"
          :stops="idleStops"
          :stop-words="{ 1441: 'Ніколи' }"
          loose
          :default-value="10"
        />
        <c-slider
          v-model="steps"
          label="Недоступний"
          :min="1"
          :max="60"
          :default-value="30"
          disabled
        />
        <div class="p-kit__row">
          <c-slider v-model="tile" compact :min="20" :max="100" :default-value="60" />
          <span class="p-kit__note">компактний: {{ tile }}</span>
        </div>
        <c-stepper
          v-model="frames"
          label="Кількість"
          :min="1"
          :max="8"
          less-label="Менше кадрів"
          more-label="Більше кадрів"
        />
        <c-stepper v-model="frames" bare label="Кількість" prefix="×" :min="1" :max="8" />
        <c-stepper
          :model-value="1"
          bare
          disabled
          hint="Деталізація робить один кадр"
          label="Кількість"
          prefix="×"
          :min="1"
          :max="8"
        />
        <c-stepper v-model="zoomPercent" label="Масштаб" suffix="%" :stops="zoomStops" />
        <c-stepper
          v-model="zoomPercent"
          row
          label="Масштаб"
          suffix="%"
          :stops="zoomStops"
          data-testid="kit-stepper-row"
        />
      </div>
      <div class="p-kit__stack p-kit__demo p-kit__demo_bar">
        <p class="p-kit__note">на рівні панелі: трек і заливка беруть контекст поверхні</p>
        <c-slider v-model="steps" label="Кроки" :min="1" :max="60" :default-value="30" />
        <c-slider v-model="tile" compact :min="20" :max="100" :default-value="60" />
        <c-progress :value="0.42" label="Хід" />
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Сегменти</h2>
      <div class="p-kit__stack p-kit__demo">
        <c-segmented v-model="ratio" label="Формат" layout="tiles" :options="RATIOS" />
        <div class="p-kit__row">
          <c-segmented v-model="filter" label="Фільтр" :options="FILTER" />
          <c-segmented
            :model-value="voteLit[0] ?? 'none'"
            label="Фільтр з діапазоном"
            :options="VOTE_FILTER"
            :range="voteLit"
            :preview="(value) => pressedRun(voteView, value as VoteSegment)"
            @pick="voteView = pressVoteSegment(voteView, $event as VoteSegment)"
          />
          <c-segmented v-model="view" label="Вигляд" :options="VIEW" />
        </div>
        <c-segmented
          v-model="mode"
          class="p-kit__brushes"
          label="Режими з роздільником і точками"
          :options="MODES"
          data-testid="kit-segmented-groups"
        />
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Референси-кружечки</h2>
      <div class="p-kit__row p-kit__demo">
        <c-ref-circles :items="CIRCLES" />
        <c-ref-circles :items="CIRCLES" removable />
        <c-ref-circles :items="dragged" removable reorderable aimable @move="moveKit" />
        <c-ref-circles :items="CIRCLES" small />
        <c-ref-circles :items="MASK_CIRCLES" removable />
        <c-ref-circles :items="MASK_UNUSED" />
        <c-ref-circles :items="MASK_CIRCLES" small />
        <c-remove-badge label="Прибрати" />
      </div>
      <!-- the history's squares: the main, a version, the seed that draws (the veil lifts with its share, the percent in the middle), the seeds that wait -->
      <div class="p-kit__row p-kit__demo">
        <c-ref-circles :items="HISTORY_CELLS" square />
      </div>
      <!-- the references' mode toggle: two icons by mode, the pressed tone on -->
      <div class="p-kit__row p-kit__demo">
        <c-icon-button icon="ref-inspire" label="Редагувати базу" :pressed="false" quiet />
        <c-icon-button icon="edit" label="Вимкнути редагування" pressed quiet />
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Чипи</h2>
      <div class="p-kit__row p-kit__row_chips p-kit__demo">
        <c-chip label="Звичайний" />
        <c-chip label="З іконкою" icon="prompt-save" />
        <c-chip
          label="style-lora"
          variant="attached"
          :meta="strength"
          meta-editable
          icon="prompt-save"
          @meta-change="strength = $event"
        />
        <c-chip label="Зобр. 4" variant="attached" muted icon="ref-add" />
        <c-chip label="Референс" variant="attached" :thumb="THUMB" />
        <c-chip label="soft-clay" variant="attached" tag meta="0,75" />
        <c-chip label="film-grain" variant="attached" tag meta="−0,25" />
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Головна дія, зона скидання та плашка перетягування</h2>
      <div class="p-kit__stack p-kit__demo">
        <c-button>
          Згенерувати
          <c-kbd :keys="shortcutKeys('generate.run')" light />
        </c-button>
        <c-button disabled>Згенерувати</c-button>
        <c-button>
          Згенерувати
          <template #aside>×1</template>
        </c-button>
        <c-button>
          Згенерувати
          <template #aside>×64 ≈ 181s</template>
        </c-button>
        <div class="p-kit__row">
          <c-button compact>Перенести (3 колекції)</c-button>
          <c-button compact quiet>Використати нову теку</c-button>
          <c-button compact quiet danger>Очистити кошик</c-button>
          <c-button small quiet>Авто</c-button>
        </div>
        <c-section-header
          label="Негатив"
          :open="negativeOpen"
          @toggle="negativeOpen = !negativeOpen"
        />
        <c-section-header
          label="Детальніше"
          :open="detailsOpen"
          dim
          hint="При cfg 1 негатив не діє"
          @toggle="detailsOpen = !detailsOpen"
        />
        <c-drop-zone :accepts="['frame', 'file']" label="Додати в референси" sub="Зобр. 1">
          <p class="p-kit__note">
            зона скидання: підписи зʼявляються, коли кадр чи файл летить над вікном
          </p>
        </c-drop-zone>
        <c-drop-zone
          :accepts="['frame', 'file']"
          label="Додати в референси"
          sub="Зобр. 1"
          :sides="[
            { key: 'base', icon: 'edit', label: 'База' },
            { key: 'ref', icon: 'ref-inspire', label: 'Референс' },
          ]"
        >
          <p class="p-kit__note">
            зона з вибором: один кадр чи файл у русі — дві площі «База» і «Референс» поруч, кілька —
            одна
          </p>
        </c-drop-zone>
        <c-drop-zone :accepts="['file']" inset label="Додати в галерею" sub="Банер">
          <p class="p-kit__note">
            зона з відступом (inset): мітка стоїть за space(3) від країв, а не впритул до ліній
            панелей
          </p>
        </c-drop-zone>
        <div class="p-kit__row">
          <c-drag-badge />
          <c-drag-badge :count="3" />
          <span class="p-kit__note">
            плашка за курсором: його кінчик — у правому нижньому (майже прямому) куті
          </span>
        </div>
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Кнопки-іконки та підказки</h2>
      <div class="p-kit__row p-kit__demo">
        <c-icon-button
          icon="prompt-insert"
          label="Промт у поле"
          :kbd="shortcutKeys('frame.prompt')"
        />
        <c-icon-button
          icon="copy"
          label="Копіювати промт"
          :kbd="shortcutKeys('frame.copy-prompt')"
        />
        <c-icon-button
          icon="thumb-up"
          label="Подобається"
          :kbd="shortcutKeys('frame.like')"
          :pressed="liked"
          @click="liked = !liked"
        />
        <c-icon-button
          icon="thumb-down"
          label="Не подобається"
          :kbd="shortcutKeys('frame.dislike')"
          :pressed="pressed"
          @click="pressed = !pressed"
        />
        <c-icon-button icon="trash" label="У кошик" :kbd="shortcutKeys('frame.trash')" />
        <c-icon-button icon="link-off" label="Зафіксувати пропорції" />
        <c-icon-button icon="link-off" label="Зняти фіксацію пропорцій" pressed />
        <c-icon-button icon="link-off" label="Зняти фіксацію пропорцій" pressed bare />
        <c-icon-button icon="queue-idle" label="Показати чергу" />
        <c-icon-button icon="queue-idle" label="Сховати чергу" pressed />
        <c-icon-button icon="info" label="Показати відомості" />
        <c-icon-button icon="info" label="Сховати відомості" pressed />
        <c-icon-button icon="close" label="Закрити" size="compact" />
        <c-icon-button icon="view-tiles" label="Показати плитками" />
        <c-icon-button icon="check" label="Зберегти профіль" primary />
        <c-icon-button icon="check" label="Зберегти зміни" bright />
        <c-icon-button icon="settings" label="Налаштування" badge />
        <c-icon-button icon="prompt-correct" label="Асистент пише промт" busy />
        <c-icon-button icon="prompt-correct" label="Асистент чекає GPU" waiting />
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Меню</h2>
      <div class="p-kit__row p-kit__row_top p-kit__demo">
        <c-menu v-model="model" :entries="MODELS" inline />
        <c-menu v-model="multi" :entries="LORAS" mode="multi" inline />
        <c-menu
          :model-value="iconMenu"
          :entries="iconMenuEntries"
          mode="multi"
          inline
          @update:model-value="pickIconMenu"
          @slide="(_id, value) => (iconMenuRows = value)"
        />
        <c-menu :entries="ACTIONS" mode="action" inline @action="lastAction = $event" />
        <c-menu :entries="LIBRARY" mode="action" inline @action="lastAction = $event" />
        <c-menu :entries="STRIPES" mode="action" inline @action="lastAction = $event" />
        <c-menu v-model="profile" :entries="PROFILES" inline @action="lastAction = $event" />
        <c-menu :entries="FIELD_ROW" mode="action" inline @action="lastAction = $event" />
        <button
          type="button"
          @click="rowMenu.ask('demo', { x: $event.clientX, y: $event.clientY }, false)"
        >
          Меню рядка
        </button>
        <c-row-menu :menu="rowMenu" :entries="ACTIONS" @action="lastAction = $event" />
      </div>
      <p class="p-kit__note">остання дія: {{ lastAction }}</p>
      <!-- «Ще» at the end of a row short of room: at rest on a surface, and over a picture (`scrim`) -->
      <div class="p-kit__row p-kit__demo">
        <c-more-menu :entries="MORE" @pick="lastAction = $event" />
        <span class="p-kit__on-picture" :style="{ '--on-picture': `url(${THUMB})` }">
          <c-more-menu :entries="MORE" scrim @pick="lastAction = $event" />
        </span>
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Поповер</h2>
      <div class="p-kit__row p-kit__row_top p-kit__demo">
        <c-popover label="Приклад" :width="320" inline>
          <div class="p-kit__popover">
            <span class="p-kit__popover-head">Черга</span>
            <span class="p-kit__note">Вміст довільний: заголовок, рядки, кнопки</span>
          </div>
        </c-popover>
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Налаштування простору</h2>
      <div class="p-kit__row p-kit__row_top p-kit__demo">
        <c-workspace-look
          :name="lookName"
          :save="saveLookName"
          :icon="lookIcon"
          :color="lookColor"
          inline
          @pick="
            (change) => {
              lookIcon = change.icon === undefined ? lookIcon : change.icon;
              lookColor = change.color === undefined ? lookColor : change.color;
            }
          "
        />
        <c-workspace-look
          name="Банер"
          :save="saveLookName"
          :icon="lookIcon"
          :color="lookColor"
          place="E:\Work\Banners"
          own-place
          rights="dialog"
          inline
        />
        <c-workspace-look
          name="Основний"
          :save="saveLookName"
          :icon="lookIcon"
          :color="lookColor"
          place="D:\Studio\data\projects"
          rights="dialog"
          inline
        />
      </div>
      <div class="p-kit__row p-kit__demo">
        <c-color-tile
          v-for="name in WORKSPACE_COLORS"
          :key="name"
          :color="name"
          icon="profile-detail"
        />
        <c-color-tile v-for="name in WORKSPACE_COLORS" :key="`swatch-${name}`" :color="name" />
        <c-color-tile color="grey" icon="incognito" />
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Клавіші, роздільники, тост</h2>
      <div class="p-kit__row p-kit__demo">
        <c-kbd :keys="shortcutKeys('window.act-undo')" />
        <c-kbd :keys="shortcutKeys('frame.save')" />
        <c-kbd :keys="shortcutKeys('generate.count')" />
        <c-kbd :keys="shortcutKeys('preview.full-area')" />
        <c-kbd :keys="shortcutKeys('frame.reveal')" />
        <c-kbd :keys="shortcutKeys('control.back')" />
        <span class="p-kit__light"><c-kbd :keys="shortcutKeys('generate.run')" light /></span>
      </div>
      <div class="p-kit__row p-kit__demo">
        <span>Модель</span>
        <c-divider variant="vertical" />
        <span>Qwen</span>
        <c-divider variant="vertical" />
        <span>1024</span>
      </div>
      <div class="p-kit__dividers p-kit__demo">
        <p class="p-kit__note">факти: довга частина (шлях) обрізається</p>
        <c-facts :parts="['Стара тека', 'E:\\Gallery\\old\\projects']" />
      </div>
      <div class="p-kit__dividers p-kit__demo">
        <p class="p-kit__note">
          рядок підключення: логотип, назва над фактами, позначка стану, шлях; без натиску —
          «Підключено»
        </p>
        <c-conn-row
          name="fal.ai"
          mark="fal"
          :facts="['14 моделей', 'від $0.003 за кадр']"
          state="in-use"
          state-tip="Його моделі стоять у меню «Модель» панелі"
          test-id="kit-in-use"
        />
        <c-conn-row
          name="192.168.1.40:8080"
          mark="openai-compatible"
          :facts="['Сервіс не відповідає']"
          state="offline"
          state-tip="Сервіс не відповідає"
          test-id="kit-offline"
        />
        <c-conn-row
          name="OpenAI"
          mark="openai"
          :facts="['3 моделі']"
          end="Підключено"
          test-id="kit-end"
        />
      </div>
      <div class="p-kit__dividers p-kit__demo">
        <p class="p-kit__note">QR-код адреси: 4 px модуль, поле 4, темний на світлому</p>
        <c-qr text="http://192.168.1.20:9240" />
      </div>
      <div class="p-kit__dividers p-kit__demo">
        <p class="p-kit__note">
          кнопка QR: код 240 px у випадній панелі на наведення, клік закріплює
        </p>
        <c-qr-button text="http://192.168.1.20:9240" />
      </div>
      <div class="p-kit__dividers p-kit__demo">
        <p class="p-kit__note">
          клітинка адреси: підпис над адресою, одна кнопка в кінці (відкрити, копіювати), притушена,
          поки не відповідає
        </p>
        <c-address-cell label="Адреса на ПК" openable address="http://onart.local:9240" />
        <c-address-cell
          label="Адреса для інших пристроїв"
          copy-button
          dim
          address="http://192.168.1.20:9240"
        />
        <c-address-cell label="Адреса для інших пристроїв" :address="undefined" />
      </div>
      <div class="p-kit__dividers p-kit__demo">
        <p class="p-kit__note">смуга ходу: 8 px, 0 / 42 / 100%, без міри</p>
        <c-progress class="p-kit__bar" :value="0" label="Хід" />
        <c-progress class="p-kit__bar" :value="0.42" label="Хід" />
        <c-progress class="p-kit__bar" :value="1" label="Хід" />
        <c-progress class="p-kit__bar" :value="null" label="Хід" />
      </div>
      <div class="p-kit__dividers p-kit__demo">
        <p class="p-kit__note">смуги за частками: 2 / 1 / 3, нульова частка не малюється</p>
        <c-segments
          class="p-kit__segments"
          :parts="[
            { kind: 'ink', share: 2 },
            { kind: 'grey', share: 1 },
            { kind: 'none', share: 0 },
            { kind: 'empty', share: 3 },
          ]"
        />
      </div>
      <div class="p-kit__row p-kit__demo">
        <p class="p-kit__note">кільце часток: наше, інших програм, вільне; підказка в 2 рядки</p>
        <c-share-ring
          :ours="0.14"
          :others="0.07"
          :lines="['Onart — 8,9GB', 'Інші програми — 4,7GB']"
        />
        <c-share-ring :ours="0.5" :others="0.3" :lines="['Onart — 12GB', 'Інші програми — 7GB']" />
        <c-share-ring :ours="0" :others="0" :lines="['Onart — 0MB', 'Інші програми — 0MB']" />
        <c-share-ring
          large
          :ours="0.3"
          :others="0.2"
          :lines="['Onart — 8,9GB', 'Інші програми — 4,7GB']"
          >42%</c-share-ring
        >
      </div>
      <div class="p-kit__demo">
        <p class="p-kit__note">
          смуга часток: Onart, інші програми, вільне; легенда під нею, зі своїм першим словом
        </p>
        <c-share-bar :parts="kitShares" lead="E:" />
      </div>
      <div class="p-kit__row p-kit__demo">
        <p class="p-kit__note">
          картка при наведенні: на паузі курсора; лишається на цілі й на собі; клік закріплює; Esc
          закриває
        </p>
        <span ref="cardTarget" class="p-kit__card-target" tabindex="0">Наведи або клікни</span>
        <c-hover-card :target="cardTarget" label="Картка">
          <p class="p-kit__card-body">Вміст картки: свій розклад до країв</p>
        </c-hover-card>
      </div>
      <div class="p-kit__dividers p-kit__demo">
        <p class="p-kit__note">між зонами: від краю до краю панелі</p>
        <c-divider class="p-kit__zone" variant="zone" />
        <p class="p-kit__note">усередині блоку: по ширині вмісту</p>
        <c-divider class="p-kit__inset" />
        <p class="p-kit__note">далі йде вміст блоку</p>
      </div>
      <div class="p-kit__row p-kit__demo">
        <c-toast text="Кадр у кошику" undo-label="Скасувати" />
        <c-toast text="Збережено" />
        <c-toast text="Кадр перенесено" undo-label="Скасувати" action-label="Показати" />
        <c-toast text="Вже Зобр. 4" :count="3" />
        <c-toast text="Модель не завантажена в памʼять" undo-label="У памʼять" closable />
        <button class="p-kit__button" type="button" @click="toastUndo">Показати тост</button>
        <button class="p-kit__button" type="button" @click="toastRun">Показати три тости</button>
        <button class="p-kit__button" type="button" @click="confirmOpen = true">
          Показати підтвердження
        </button>
        <c-confirm
          v-model:open="confirmOpen"
          title="Видалити назавжди 3 кадри?"
          confirm-label="Видалити назавжди"
          @confirm="lastAction = 'видалено'"
        />
        <button class="p-kit__button" type="button" @click="restoreOpen = true">
          Показати «Відновити»
        </button>
        <c-restore-dialog
          v-model:open="restoreOpen"
          title="Відновити 3 кадри?"
          :entries="MODELS"
          :target="restoreTarget"
          @choose="restoreTarget = String($event)"
          @confirm="lastAction = 'відновлено'"
        />
        <button class="p-kit__button" type="button" @click="restoreWaitOpen = true">
          Показати «Відновити» без вибору
        </button>
        <c-restore-dialog
          v-model:open="restoreWaitOpen"
          title="Відновити кадр?"
          :entries="MODELS"
          :target="restoreWaitTarget"
          @choose="restoreWaitTarget = String($event)"
          @confirm="lastAction = 'відновлено'"
        />
        <button class="p-kit__button" type="button" @click="keepOpen = true">
          Показати «Зберегти в колекцію…»
        </button>
        <c-restore-dialog
          v-model:open="keepOpen"
          title="Зберегти 3 кадри?"
          confirm-label="Зберегти"
          label="Колекція"
          :place="{ label: 'Простір', entries: MODELS, value: keepPlace }"
          :entries="MODELS"
          :target="restoreTarget"
          @choose-place="keepPlace = String($event)"
          @choose="restoreTarget = String($event)"
          @confirm="lastAction = 'збережено'"
        />
        <button
          v-for="size in MODAL_SIZES"
          :key="size"
          class="p-kit__button"
          type="button"
          @click="modalSize = size"
        >
          Вікно: {{ size }}
        </button>
        <c-modal-box
          v-if="modalSize !== null"
          label="Вікно"
          :size="modalSize"
          @close="modalSize = null"
        >
          <c-book v-if="modalSize === 'book'">
            <div class="p-kit__modal-body">
              <p class="p-kit__note">Книга: ліва сторінка — обкладинка, права — вміст вікна</p>
              <button class="p-kit__button" type="button" @click="modalSize = null">Закрити</button>
            </div>
          </c-book>
          <div v-else class="p-kit__modal-body">
            <p class="p-kit__note">Esc або клац по тлу закриває; Tab лишається всередині</p>
            <button class="p-kit__button" type="button" @click="modalSize = null">Закрити</button>
          </div>
        </c-modal-box>
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Рядки приміток: факти, стан, відмова</h2>
      <div class="p-kit__stack p-kit__demo">
        <c-note-line :parts="['Задано під час запуску', 'зараз 9240']" />
        <c-note-line role="status">Перевірка…</c-note-line>
        <c-note-line strong role="alert">Тека не підходить</c-note-line>
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">
        Підказка відповідності: картка двох смуг (швидко, повільно, не потягне)
      </h2>
      <div class="p-kit__row p-kit__row_top p-kit__demo">
        <c-fit-card
          v-for="tier in ['full', 'partial', 'none'] as const"
          :key="tier"
          class="p-kit__fit-card"
          :card="DEMO_FIT[tier]"
          :data-testid="`kit-fit-card-${tier}`"
        />
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Підказка-картка плитки (наведіть)</h2>
      <div class="p-kit__stack p-kit__demo">
        <span ref="tipTarget" class="p-kit__note" tabindex="0" data-testid="kit-tip-card">
          Назва, ряд комірок і промт у три рядки
          <c-tooltip :target="tipTarget" :text="KIT_TIP.text" card>
            <c-gallery-tile-card :card="KIT_TIP" />
          </c-tooltip>
        </span>
      </div>
    </section>

    <section v-for="list in PENDING_LISTS" :key="list.title" class="p-kit__section">
      <h2 class="p-kit__heading">{{ list.title }}</h2>
      <div class="p-kit__pending-list p-kit__demo" data-testid="kit-pending-list">
        <figure
          v-for="one in PENDING"
          :key="one.note"
          class="p-kit__figure"
          :style="{
            '--p-kit-width': widthOf(one, list.touch),
          }"
        >
          <c-gallery-pending
            class="p-kit__pending"
            :entry="one.entry"
            :paused="one.paused === true"
            :touch="list.touch"
          />
          <figcaption class="p-kit__note">{{ one.note }}</figcaption>
        </figure>
        <figure
          v-for="card in CARDS"
          :key="card.note"
          class="p-kit__figure"
          :style="{ '--p-kit-width': widthOf({ note: card.note, entry: COUNTING }, list.touch) }"
        >
          <div class="p-kit__pending">
            <c-gallery-tile
              :entry="card.entry"
              :width="260"
              :height="325"
              :ratio="4 / 5"
              :selected="false"
              :tab-stop="false"
              :touch="list.touch"
              :crowd="false"
            />
          </div>
          <figcaption class="p-kit__note">{{ card.note }}</figcaption>
        </figure>
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Потік: кнопка «Додати зображення»</h2>
      <div class="p-kit__pending-list p-kit__demo">
        <figure v-for="one in ADD_DOORS" :key="one.note" class="p-kit__figure">
          <c-gallery-add-door
            class="p-kit__add-door"
            :busy="one.busy"
            :phone="one.phone"
            :labelled="one.labelled"
          />
          <figcaption class="p-kit__note">{{ one.note }}</figcaption>
        </figure>
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Рядки переліку</h2>
      <div class="p-kit__stack p-kit__demo p-kit__nav">
        <c-nav-row icon="project" label="Банер" count="14" current />
        <c-nav-row icon="project" label="Пісочниця" count="500+" />
        <c-nav-row icon="project-add" label="Нова колекція" quiet />
        <c-nav-row icon="llm" label="Асистент" />
        <c-nav-row icon="project" label="Колекція, що видаляється" busy />
        <c-nav-row
          icon="project-lost"
          label="Колекція без теки"
          count="14"
          hint="Теку не знайдено"
        />
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Ім'я на місці</h2>
      <div class="p-kit__stack p-kit__demo p-kit__nav">
        <c-nav-row icon="project" label="Банер" current>
          <c-name-field
            spread
            text="body"
            label="Назва колекції"
            :name="renamed"
            :maxlength="64"
            :save="renameDemo"
          >
            <template #aside><span class="p-kit__count">14</span></template>
          </c-name-field>
        </c-nav-row>
        <c-nav-row icon="project" label="Банер" current>
          <c-name-field
            spread
            autofocus
            text="body"
            label="Назва колекції"
            name="Банер хвилі"
            :maxlength="64"
            :save="renameDemo"
          >
            <template #aside><span class="p-kit__count">14</span></template>
          </c-name-field>
        </c-nav-row>
        <c-nav-row icon="project" label="Банер" current>
          <c-name-field
            spread
            pending
            text="body"
            label="Назва колекції"
            :name="renamed"
            :maxlength="64"
            :save="renameDemo"
          />
        </c-nav-row>
        <h3 class="p-kit__title-demo">
          <c-name-field
            text="title"
            label="Назва колекції"
            :name="renamed"
            :maxlength="64"
            :save="renameDemo"
          >
            <template #aside><span class="p-kit__count">14 кадрів</span></template>
          </c-name-field>
        </h3>
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Каталог моделей</h2>
      <div class="p-kit__demo p-kit__demo_flush">
        <c-hub-status
          test-prefix="kit"
          :parts="['64 моделі', 'оновлено о 14:20']"
          :refusal="null"
        />
        <c-hub-status test-prefix="kit" :parts="['Без мережі']" refusal="Не вистачає місця" />
      </div>
      <div class="p-kit__demo p-kit__demo_flush">
        <c-hub-head
          class="p-kit__hub-head"
          test-prefix="kit"
          title="Qwen3.5-4B"
          url="https://huggingface.co/"
        />
        <c-hub-files test-prefix="kit" :files="HUB_FILES" />
      </div>
      <div class="p-kit__demo p-kit__demo_flush">
        <c-hub-facts
          test-prefix="kit"
          :parts="['рекомендована', 'перевірено', 'unsloth', '4B', 'до 262k контексту']"
          :marks="2"
          :license="DEMO_CARD_FACTS.license"
        />
      </div>
      <div class="p-kit__demo p-kit__demo_flush">
        <c-hub-empty test-prefix="kit" icon="wifi-off" text="Немає мережі" />
      </div>
      <div class="p-kit__demo p-kit__demo_flush">
        <c-hub-wide test-prefix="kit" text="abliterated" />
      </div>
      <div class="p-kit__demo">
        <c-empty-state
          icon="queue"
          text="Черга порожня"
          hint="Згенерувати"
          :kbd="shortcutKeys('generate.run')"
        />
      </div>
      <div class="p-kit__row p-kit__demo">
        <c-icon name="tune" />
        <c-icon name="server" />
        <c-icon name="restart" />
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Каталог: голова, фільтр і картка</h2>
      <div class="p-kit__demo">
        <c-catalog-head
          v-model:filter-open="catalogOpen"
          :search="catalogSearch"
          :sorts="DEMO_SORTS"
          :sort="catalogSort"
          :fields="DEMO_FIELDS"
          :filters="catalogFilters"
          :facets="catalogFacets"
          @update:search="(text) => (catalogSearch = text)"
          @update:sort="(next) => (catalogSort = next)"
          @update:filters="(next) => (catalogFilters = next)"
          @expand="expandFacet"
        />
      </div>
      <div class="p-kit__demo">
        <c-catalog-head
          v-model:filter-open="quietOpen"
          search=""
          :sorts="DEMO_SORTS"
          sort="popular"
          :fields="DEMO_FIELDS"
          :filters="tagsOnly"
          :facets="DEMO_FACETS"
          @update:filters="(next) => (tagsOnly = next)"
        />
      </div>
      <div class="p-kit__demo">
        <c-catalog-head
          search=""
          :sorts="DEMO_SORTS"
          sort="popular"
          :fields="DEMO_SOURCE_FIELDS"
          :filters="sourceAll"
          :providers="DEMO_PROVIDERS"
          @update:filters="(next) => (sourceAll = next)"
        />
      </div>
      <div class="p-kit__demo">
        <c-catalog-head
          search=""
          :sorts="DEMO_SORTS"
          sort="popular"
          :fields="DEMO_SOURCE_FIELDS"
          :filters="sourceOne"
          :providers="DEMO_PROVIDERS"
          @update:filters="(next) => (sourceOne = next)"
        />
      </div>
      <div class="p-kit__demo">
        <c-catalog-head
          search=""
          :sorts="DEMO_SORTS"
          sort="popular"
          :fields="DEMO_SOURCE_FIELDS"
          :filters="sourceFew"
          :providers="DEMO_PROVIDERS.slice(0, 3)"
          @update:filters="(next) => (sourceFew = next)"
        />
      </div>
      <div class="p-kit__demo">
        <c-catalog-head
          search=""
          :sorts="DEMO_SORTS"
          sort="popular"
          :fields="DEMO_SOURCE_FIELDS"
          :filters="{}"
          :providers="DEMO_PROVIDERS.slice(0, 2)"
        />
      </div>
      <div class="p-kit__demo">
        <c-catalog-head
          search=""
          :sorts="DEMO_SORTS"
          sort="popular"
          :fields="DEMO_SOURCE_FIELDS"
          :filters="{}"
          :providers="DEMO_PROVIDERS.slice(0, 1)"
        />
      </div>
      <div class="p-kit__demo">
        <c-catalog-head
          search="qwen"
          :sorts="DEMO_SORTS"
          sort="new"
          :fields="DEMO_FIELDS"
          :filters="quietHead"
          @update:filters="(next) => (quietHead = next)"
        />
      </div>
      <div class="p-kit__demo p-kit__demo_flush">
        <c-filter-popover
          inline
          :fields="DEMO_FIELDS"
          :filters="inlineFilters"
          :facets="catalogFacets"
          @update:filters="(next) => (inlineFilters = next)"
          @expand="expandFacet"
        />
      </div>
      <div class="p-kit__row p-kit__demo">
        <c-filter-tag text="Розробник: Qwen" remove-label="Прибрати: Розробник" />
        <c-filter-tag text="Квант: 3" hint="Q4_K_M, Q5_K_M, Q6_K" remove-label="Прибрати: Квант" />
        <c-fit-mark tone="full" hint="Влазить у VRAM" :card="DEMO_FIT.full" />
        <c-fit-mark tone="partial" hint="Влазить у VRAM і RAM" :card="DEMO_FIT.partial" />
        <c-fit-mark tone="none" hint="Не влазить" :card="DEMO_FIT.none" />
        <c-fit-mark tone="unknown" />
        <c-shared-mark :holders="['Qwen-Image 2.1', 'Qwen-Image 2.1 Turbo']" />
        <c-shared-mark :holders="[]" />
      </div>
      <div class="p-kit__demo p-kit__demo_flush">
        <ul class="p-kit__hub-rows">
          <c-catalog-card
            v-for="card in DEMO_CARDS"
            :id="card.id"
            :key="card.id"
            test-prefix="kit"
            :name="card.name"
            :title="card.id"
            :stats="card.stats"
            :provider="card.provider"
            :marks="card.marks"
            :hint="card.hint"
            :facts="card.facts"
            :word="card.word"
            :size="card.size"
            :action="card.action"
            :label="card.label"
          />
          <c-catalog-card
            :id="DEMO_DIFFUSION.id"
            test-prefix="kit"
            :name="DEMO_DIFFUSION.name"
            :stats="DEMO_DIFFUSION.stats"
            :provider="DEMO_DIFFUSION.provider"
            :marks="DEMO_DIFFUSION.marks"
            :facts="DEMO_DIFFUSION.facts"
            :word="DEMO_DIFFUSION.word"
            :size="DEMO_DIFFUSION.size"
            :action="DEMO_DIFFUSION.action"
            :label="DEMO_DIFFUSION.label"
            :thumb="THUMB"
            thumb-icon="models"
          />
          <c-catalog-card
            v-for="card in DEMO_OWN"
            :id="card.id"
            :key="card.id"
            test-prefix="kit-own"
            :name="card.name"
            :stats="card.stats"
            :provider="card.provider"
            :marks="card.marks"
            :facts="card.facts"
            :word="card.word"
            :size="card.size"
            :action="card.action"
            :label="card.label"
            thumb-icon="models"
          />
          <c-catalog-card
            id="all-marks"
            test-prefix="kit-marks"
            name="Усі позначки, кожна зі своєю підказкою"
            :marks="DEMO_STATUS_MARKS"
            :facts="[]"
            action="download"
            label="Завантажити"
            size="1GB"
          />
        </ul>
      </div>
      <div class="p-kit__demo p-kit__demo_flush p-kit__narrow">
        <ul class="p-kit__hub-rows">
          <c-catalog-card
            v-for="card in DEMO_CARDS.slice(0, 3)"
            :id="`narrow-${card.id}`"
            :key="card.id"
            test-prefix="kit-narrow"
            :name="card.name"
            :stats="card.stats"
            :provider="card.provider"
            :marks="card.marks"
            :hint="card.hint"
            :facts="card.facts"
            :word="card.word"
            :size="card.size"
            :action="card.action"
            :label="card.label"
          />
        </ul>
      </div>
      <div class="p-kit__demo p-kit__demo_flush">
        <c-catalog-rows
          test-prefix="kit-rows"
          :rows="DEMO_ROWS"
          :list="DEMO_LIST_STATES.rest"
          :none="DEMO_NONE"
        />
      </div>
      <div class="p-kit__demo p-kit__demo_flush">
        <c-catalog-pane
          v-model:search="paneSearch"
          v-model:filters="paneFilters"
          v-model:installed="paneInstalled"
          test-prefix="kit-pane"
          :head="{ sorts: DEMO_SORTS, sort: 'popular', fields: DEMO_FIELDS, facets: DEMO_FACETS }"
          :body="{
            rows: DEMO_ROWS,
            list: DEMO_LIST_STATES.rest,
            status: ['2 моделі', 'оновлено о 14:20'],
            none: DEMO_NONE,
          }"
        />
      </div>
      <div class="p-kit__demo p-kit__demo_flush">
        <c-hub-files test-prefix="kit-two" :files="DEMO_FILES" />
      </div>
      <div class="p-kit__demo p-kit__demo_flush">
        <c-hub-files test-prefix="kit-pick" :files="DEMO_PICKS" />
      </div>
      <div class="p-kit__demo p-kit__demo_flush">
        <c-hub-downloads test-prefix="kit-down" :groups="DEMO_GROUPS" />
      </div>
      <div class="p-kit__demo p-kit__demo_flush">
        <c-menu v-model="variant" :entries="DEMO_VARIANTS" inline />
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Каталог: тіло списку і рамка картки</h2>
      <div class="p-kit__demo p-kit__demo_flush">
        <c-hub-list
          test-prefix="kit-list"
          :count="2"
          v-bind="DEMO_LIST_STATES.rest"
          :none="DEMO_NONE"
        >
          <li class="p-kit__list-row">Рядок списку</li>
          <li class="p-kit__list-row">Ще один рядок, під ним ще сторінка</li>
        </c-hub-list>
      </div>
      <div class="p-kit__demo p-kit__demo_flush">
        <c-hub-list
          test-prefix="kit-next"
          :count="1"
          v-bind="DEMO_LIST_STATES.next"
          :none="DEMO_NONE"
        >
          <li class="p-kit__list-row">Рядок списку, під ним сторінка в дорозі</li>
        </c-hub-list>
      </div>
      <div class="p-kit__demo p-kit__demo_flush">
        <c-hub-list
          test-prefix="kit-wait"
          :count="0"
          v-bind="DEMO_LIST_STATES.wait"
          :none="DEMO_NONE"
        />
        <c-hub-list
          test-prefix="kit-silent"
          :count="0"
          v-bind="DEMO_LIST_STATES.silent"
          :none="DEMO_NONE"
        />
        <c-hub-list
          test-prefix="kit-net"
          :count="0"
          v-bind="DEMO_LIST_STATES.network"
          :none="DEMO_NONE"
        />
        <c-hub-list
          test-prefix="kit-filters"
          :count="0"
          v-bind="DEMO_LIST_STATES.filters"
          :none="DEMO_NONE"
        />
        <c-hub-list
          test-prefix="kit-none"
          :count="0"
          v-bind="DEMO_LIST_STATES.rest"
          empty="none"
          :none="DEMO_NONE"
        />
      </div>
      <div class="p-kit__demo p-kit__demo_flush">
        <c-hub-detail
          :test-prefix="DEMO_CARD.testPrefix"
          :repo="DEMO_CARD.repo"
          :title="DEMO_CARD.title"
          :url="DEMO_CARD.url"
          :pending="false"
          :gap="null"
          icon="llm"
          :facts="DEMO_CARD_FACTS"
          :refusal="DEMO_CARD.refusal"
          :images="[]"
          :description="DEMO_DOC"
        >
          <c-hub-section title="Кванти" :count="22">
            <p class="p-kit__list-row">Рядки файлів стоять під заголовком групи</p>
          </c-hub-section>
        </c-hub-detail>
      </div>
      <div class="p-kit__demo p-kit__demo_flush">
        <c-hub-detail
          test-prefix="kit-locked"
          :repo="DEMO_CARD.repo"
          :title="DEMO_CARD.title"
          :url="DEMO_CARD.url"
          :pending="false"
          :gap="null"
          icon="llm"
          :facts="DEMO_CARD_FACTS"
          :refusal="null"
          :images="[]"
          :description="[]"
          needs-key="huggingface"
          can-add-key
        />
      </div>
      <div class="p-kit__demo p-kit__demo_flush">
        <c-hub-detail
          test-prefix="kit-page"
          :repo="DEMO_DIFFUSION.id"
          :title="DEMO_DIFFUSION.name"
          :url="DEMO_CARD.url"
          :pending="false"
          :gap="null"
          icon="models"
          :facts="DEMO_CARD_FACTS"
          :marks="DEMO_MARKS"
          :refusal="null"
          :images="[]"
          :description="[]"
          :installed="{ size: '17,0GB', folder: true }"
          removable
        >
          <template #card>
            <c-catalog-card
              still
              :id="DEMO_DIFFUSION.id"
              test-prefix="kit-page"
              :name="DEMO_DIFFUSION.name"
              :stats="DEMO_DIFFUSION.stats"
              :marks="DEMO_DIFFUSION.marks"
              :facts="DEMO_DIFFUSION.facts"
              :thumb="THUMB"
              thumb-icon="models"
            />
          </template>
        </c-hub-detail>
      </div>
      <div class="p-kit__demo p-kit__demo_flush">
        <c-hub-detail
          test-prefix="kit-gone"
          repo="owner/gone"
          title="owner/gone"
          :url="undefined"
          :pending="false"
          :gap="{ text: 'Немає мережі', network: true }"
          icon="llm"
          :facts="null"
          :refusal="null"
          :images="[]"
          :description="[]"
        />
      </div>
      <div class="p-kit__demo">
        <c-recommended-slider
          :model-value="steps"
          :spec="{ label: 'Кроки', min: 1, max: 60, step: 1 }"
          :recommended="30"
          @update:model-value="(value) => (steps = value)"
        />
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Опис</h2>
      <div class="p-kit__demo">
        <c-doc :blocks="DEMO_DOC" />
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">
        Перший блок сторінки налаштувань (c-top-block): два рушії, шляхи під рискою
      </h2>
      <c-top-block>
        <div
          class="p-kit__row p-kit__demo"
          data-row-free="an engine row: its logo, name and the path buttons, side by side"
        >
          <c-engine-logo engine="comfy" block /> <c-engine-logo engine="llama" block />
          <c-engine-logo engine="comfy" />
          <c-path-buttons path="E:Onart" change test-id="kit-path" />
          <c-path-buttons path="E:Onart" :change="false" test-id="kit-path-open" />
        </div>
        <c-engine-row engine="comfy" name="ComfyUI" version="v0.40.0" latest />
        <c-engine-row engine="llama" name="llama.cpp" words="Не встановлено" />
        <c-engine-row engine="onart" name="Onart" version="v0.8.1" wrap>
          <template #logo><c-onart-mark variant="o" size="logo" /></template>
          <template #sub>Встановлено останню версію</template>
          <template #end
            ><c-path-buttons path="E:Onart" :change="false" test-id="kit-row"
          /></template>
        </c-engine-row>
        <template #foot>
          <div class="p-kit__row p-kit__demo">Низ блоку: теки моделей і рушія в двох половинах</div>
        </template>
      </c-top-block>
    </section>
    <section class="p-kit__section">
      <h2 class="p-kit__heading">
        Тека, що читається цілою (c-folder-cell): у спокої, з відмовою, довгий шлях і кнопка, що
        дихає
      </h2>
      <div class="p-kit__stack p-kit__demo">
        <c-folder-cell label="Моделі й рушії" path="D:\Studio\local" facts="Вільно 186,4GB">
          <template #trailing
            ><c-path-buttons :path="null" change test-id="kit-folder-cell"
          /></template>
        </c-folder-cell>
        <c-folder-cell
          label="Моделі й рушії"
          path="/run/media/olena/Samsung T7 Shield 2TB/Архів/Генерація зображень на цьому ПК/Моделі та рушії для Onart, версія з робочого ноутбука"
          facts="Вільно 12,0GB"
        >
          <template #trailing
            ><c-path-buttons :path="null" change change-busy test-id="kit-folder-cell-busy"
          /></template>
          <template #note
            ><c-note-line strong role="alert"
              >Не вистачає місця: потрібно 24,2GB</c-note-line
            ></template
          >
        </c-folder-cell>
      </div>
    </section>
    <section class="p-kit__section">
      <h2 class="p-kit__heading">Джерело моделі</h2>
      <div class="p-kit__row p-kit__demo" data-row-free="one logo of each provider, side by side">
        <c-provider-logo provider="huggingface" />
        <c-provider-logo provider="openmodeldb" />
        <c-provider-logo provider="github" />
        <c-provider-logo provider="civitai" />
        <c-provider-logo provider="local" />
        <c-provider-logo provider="fal" />
      </div>
      <div
        class="p-kit__row p-kit__demo"
        data-row-free="the stack of logos «Усі» wears: two, three, five sources"
      >
        <c-provider-stack :providers="['civitai', 'huggingface']" />
        <c-provider-stack :providers="['civitai', 'huggingface', 'github']" />
        <c-provider-stack
          :providers="['civitai', 'huggingface', 'github', 'openmodeldb', 'local']"
        />
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Пошук і блок чужого сервера</h2>
      <div class="p-kit__stack p-kit__demo">
        <c-search-field v-model:search="plainSearch" testid="kit-search" />
        <c-search-field v-model:search="closableSearch" closable testid="kit-search-closable" />
      </div>
      <div class="p-kit__pages">
        <div class="p-kit__rows" data-testid="kit-server-page">
          <c-server-page test-prefix="kit-server" title="Асистент" block>
            <template #actions><c-button compact>Підключитися</c-button></template>
            <c-page-row :cells="1">
              <c-field v-model="pageUrl" cell label="Сервер" />
            </c-page-row>
          </c-server-page>
        </div>
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Картинки моделі</h2>
      <div class="p-kit__row p-kit__demo" data-row-free="one picture at each size, side by side">
        <c-hub-thumb :src="THUMB" />
        <c-hub-thumb />
        <c-hub-thumb src="/broken-picture" icon="image" />
        <c-hub-thumb size="tile" :src="THUMB_BRIGHT" />
      </div>
      <div class="p-kit__demo p-kit__demo_flush">
        <c-hub-strip :images="HUB_STRIP" />
      </div>
      <div class="p-kit__demo p-kit__demo_flush">
        <c-hub-strip :images="HUB_STRIP.slice(0, 2)" />
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Маска правки: порожня, намальована, гумка, телефон, 2048²</h2>
      <div class="p-kit__stack">
        <mask-demo :src="THUMB_BRIGHT" />
        <mask-demo :src="THUMB_BRIGHT" painted />
        <mask-demo :src="THUMB_BRIGHT" painted tool="eraser" />
        <mask-demo :src="THUMB_BRIGHT" painted phone />
        <mask-demo :src="THUMB_BRIGHT" big />
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Переглядач картинок</h2>
      <div class="p-kit__viewer p-kit__demo p-kit__demo_flush">
        <c-image-stage
          item-key="kit"
          :src="THUMB_BRIGHT"
          :size="VIEWER_SIZE"
          counter="2 / 3"
          :has-previous="true"
          :has-next="true"
          :full="stageFull"
          @full-area="(on) => (stageFull = on)"
        />
      </div>
      <div class="p-kit__viewer p-kit__demo p-kit__demo_flush">
        <c-image-stage
          item-key="kit-compare"
          :src="THUMB_BRIGHT"
          :size="VIEWER_SIZE"
          counter=""
          :has-previous="true"
          :has-next="true"
          checker
          :against="AGAINST"
          :mode="compareMode"
          :split="compareSplit"
          @mode="(value) => (compareMode = value)"
          @split="(value) => (compareSplit = value)"
        />
      </div>
      <div class="p-kit__row">
        <c-icon-button
          icon="image"
          :label="viewerOpen ? 'Закрити переглядач' : 'Відкрити легкий переглядач'"
          :pressed="viewerOpen"
          @click="viewerOpen = !viewerOpen"
        />
      </div>
      <div v-if="viewerOpen" class="p-kit__viewer p-kit__demo p-kit__demo_flush">
        <c-image-viewer
          v-model:index="viewing"
          :images="VIEWER_IMAGES"
          title="Qwen Gallery"
          :phone="false"
          @close="viewerOpen = false"
        />
      </div>
      <div
        v-if="viewerOpen"
        class="p-kit__viewer p-kit__viewer_phone p-kit__demo p-kit__demo_flush"
      >
        <c-image-viewer
          v-model:index="viewing"
          :images="VIEWER_IMAGES"
          title="Qwen Gallery"
          phone
          @close="viewerOpen = false"
        />
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Знак Onart</h2>
      <div class="p-kit__row p-kit__demo p-kit__mark" data-testid="kit-mark">
        <c-onart-mark />
        <c-onart-mark variant="o" />
        <c-onart-mark class="p-kit__mark-quiet" />
      </div>
      <div class="p-kit__row p-kit__demo p-kit__mark" data-testid="kit-mark-agent">
        <c-onart-mark :agent-pulse="agentRun" />
        <c-onart-mark variant="o" :agent-pulse="agentRun" />
        <c-icon-button icon="terminal" label="Команда агента" @click="agentRun += 1" />
      </div>
      <div class="p-kit__row p-kit__demo p-kit__mark" data-testid="kit-mark-intro">
        <c-onart-mark :key="introRun" size="splash" intro />
        <c-icon-button icon="retry" label="Показати ще раз" @click="introRun += 1" />
      </div>
    </section>

    <section class="p-kit__section">
      <h2 class="p-kit__heading">Іконки</h2>
      <ul class="p-kit__icons p-kit__demo">
        <li v-for="name in ICON_NAMES" :key="name" class="p-kit__icon">
          <span class="p-kit__glyph" :class="{ 'p-kit__glyph_pressed': name.endsWith('-filled') }">
            <c-icon :name="name" />
          </span>
          <span class="p-kit__icon-name">{{ name }}</span>
        </li>
      </ul>
    </section>
  </div>
</template>

<style lang="sass" scoped>
.p-kit
  max-width: size(page-w)
  margin: 0 auto
  padding: 0 space(4) space(10)

.p-kit__head
  display: flex
  align-items: baseline
  gap: space(3)
  padding: space(6) 0 space(3)

.p-kit__title
  +text(title)

.p-kit__modal-body
  padding: space(4)

// a fit card as the tooltip shows it: on the raised surface, at the tooltip's card width
.p-kit__fit-card
  width: size(tooltip-card-w)
  max-width: 100%
  +squircle(sm)
  +surface(raised)
  box-shadow: shadow()

.p-kit__note
  +text(hint)

// the hover card's demo target: a quiet word the pointer rests on
.p-kit__card-target
  +text(label, 2)
  +squircle(sm)
  &:focus-visible
    +focus-ring(true)

.p-kit__card-body
  margin: 0
  padding: space(2) space(3)

.p-kit__section
  padding: space(4) 0
  +hairline(top)

.p-kit__heading
  margin-bottom: space(3)
  +text(label)

.p-kit__stack
  display: flex
  flex-direction: column
  gap: space(3)

.p-kit__row
  display: flex
  flex-wrap: wrap
  align-items: center
  gap: space(3)
  margin-bottom: space(3)

.p-kit__row_top
  align-items: flex-start

// the mark takes its colour from the parent: the primary tone, and a quiet one
.p-kit__mark
  +tone(1)

.p-kit__mark-quiet
  +tone(3)

// chips sit 4-6 px apart (ui-controls), not at the 12 px of a row of buttons
.p-kit__row_chips
  gap: space(1)

// a demo sits on the surface the component ships on (the panel), not on the page background
.p-kit__on-picture
  display: inline-flex
  padding: space(2)
  background-image: var(--on-picture)
  background-size: cover
  +squircle(lg)

.p-kit__demo
  padding: space(4)
  +surface(panel)
  +squircle(lg)

// the area kinds' brush colours the segments' dots read
.p-kit__brushes
  align-self: flex-start
  +mask-stripes(false)

// the same demo on the bar level, where the top bar and the parameters panel's foot stand
.p-kit__demo_bar
  +surface(bar)

// parameter cells carry their own padding, as in the panel
.p-kit__demo_flush
  padding: 0

// the head row has no padding of its own: the block it stands in gives it
.p-kit__hub-head
  padding: space(3) space(4)

.p-kit__hub-rows
  margin: 0
  padding: 0

// a stand-in for a row of a list or a file group in the frames
.p-kit__list-row
  margin: 0
  padding: space(3) space(4)
  list-style: none
  +text(body, 2)

// a phone-width box that answers to its own width, so the cards show their narrow form
.p-kit__narrow
  container: panel / inline-size
  width: size(drawer)

// a viewer fills the box it stands in
.p-kit__viewer
  +viewer-box

// the phone form in a phone's width, under the PC form
.p-kit__viewer_phone
  width: size(confirm-w)
  max-width: 100%
  margin-top: space(4)

// the popover's content sits on the menu surface with the menu's inner padding
.p-kit__popover
  display: flex
  flex-direction: column
  gap: space(1)
  padding: space(1)

.p-kit__popover-head
  +text(value)

// a navigation list is as wide as the left panel
.p-kit__nav
  gap: space(.5)
  max-width: size(panel-left)

// a count after a name in the field's aside: the row's own look (`c-nav-row__count`)
.p-kit__count
  +text(hint)
  font-variant-numeric: tabular-nums
  white-space: nowrap

.p-kit__title-demo
  padding-top: space(3)

// the parameter grid, as in the panel: a row of cells divided by hairlines BETWEEN cells and rows,
// each cell filling its track, no box around the grid
.p-kit__cells
  display: grid
  grid-template-columns: repeat(2, minmax(0, 1fr))
  min-width: 0

.p-kit__cells + .p-kit__cells
  +hairline(top)

.p-kit__cells_73
  grid-template-columns: minmax(0, 7fr) minmax(0, 3fr)

.p-kit__actions
  display: flex
  align-items: center
  gap: space(2)

.p-kit__cells_1
  grid-template-columns: minmax(0, 1fr)

.p-kit__cell
  min-width: 0

.p-kit__cell + .p-kit__cell
  +hairline(left)

// setting rows on the panel's surface at its real width
.p-kit__pages
  display: flex
  flex-wrap: wrap
  gap: space(4)

.p-kit__rows
  width: size(panel-right)
  max-width: 100%
  +surface(panel)

// the panel at its real width: the surface it is on, full-bleed content, a hairline between zones
.p-kit__panel
  width: size(panel-right)
  max-width: 100%
  +surface(panel)

.p-kit__sec
  display: flex
  flex-direction: column
  gap: space(3)
  padding: space(4)

// a cell that holds a control other than a select: the select cell's own padding
.p-kit__format
  display: flex
  flex-direction: column
  gap: space(1)
  padding: space(3) space(4)

.p-kit__label
  +text(label)

.p-kit__slider
  padding: space(3) space(4)

// «Ширина | Висота»: two sliders with the chain between them, as the panel draws the row
.p-kit__size
  display: grid
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr)
  align-items: center
  column-gap: space(2)
  padding: space(3) space(4)
  +hairline(top)

.p-kit__dividers
  margin-bottom: space(3)

.p-kit__bar
  margin-bottom: space(2)

.p-kit__segments
  height: space(3)
  padding: space(.5)
  border-radius: radius(xs)
  +track

.p-kit__segments :deep([data-kind='ink'])
  background: text-ink(1)

.p-kit__segments :deep([data-kind='grey'])
  background: var(--control)

// the work tiles and the add door ship on the gallery: their own panel-grey surface shows against it
.p-kit__pending-list
  display: flex
  flex-wrap: wrap
  gap: space(4)
  padding: space(3) space(4)
  +surface(gallery)

.p-kit__figure
  display: flex
  flex-direction: column
  gap: space(2)
  width: var(--p-kit-width, #{size(panel-left)})

// the gallery row places a tile like this: a box of the frame's proportion
.p-kit__pending
  position: relative
  width: 100%
  aspect-ratio: 4 / 5

// the add door keeps its own width in the figure's column
.p-kit__add-door
  align-self: flex-start

// the zone line runs full-bleed through the demo's side padding; the inset one stays as wide as the content
.p-kit__zone
  margin: space(3) (-(space(4)))

.p-kit__inset
  margin: space(3) 0

.p-kit__light
  padding: space(2) space(3)
  +squircle(sm)
  background: accent()

.p-kit__button
  padding: space(2) space(3)
  +squircle(sm)
  +text(label, 1)
  +transition(background-color)
  +hover-layer

.p-kit__icons
  display: grid
  grid-template-columns: repeat(auto-fill, minmax(size(icon-cell-w), 1fr))
  gap: space(1) space(2)

.p-kit__icon
  display: flex
  flex-direction: column
  align-items: center
  gap: space(1)
  padding: space(3) space(1)
  text-align: center
  +text(label)

.p-kit__glyph
  display: flex
  align-items: center
  justify-content: center
  width: size(icon-btn)
  height: size(icon-btn)
  +tone(2, icon)

// a pressed form is drawn as a pressed toggle shows it: the brighter tone
.p-kit__glyph_pressed
  +tone(1, icon)

.p-kit__icon-name
  overflow-wrap: anywhere
</style>
