import type { SlotView } from '../../shared/lib/index.ts';
import type { StarterProgress } from '../../shared/ui/index.ts';

/** One state of a starter row in the kit. */
export interface StarterDemo {
  note: string;
  tile: 'orange' | 'teal';
  icon: 'image' | 'comment';
  title: string;
  facts: readonly string[];
  state: SlotView;
  caption: string;
  progress: StarterProgress | null;
  refusal: string | null;
  hint?: string;
}

const NONE: SlotView = {
  word: null,
  title: undefined,
  action: 'download',
  label: 'Встановити',
  running: false,
};
const IMAGE = {
  tile: 'orange',
  icon: 'image',
  facts: ['Зображення', 'з VAE і текстовим енкодером'],
} as const;
const CHAT = {
  tile: 'teal',
  icon: 'comment',
  facts: ['Асистент', 'допомагає з промтами'],
} as const;

/** The states the kit draws the starter row in: nothing installed, one on its way, installed, a refusal and a stand-in for a model that cannot run. */
export const STARTER_DEMOS: readonly StarterDemo[] = [
  {
    note: 'нічого не встановлено',
    ...IMAGE,
    title: 'Qwen-Image 2.1 Turbo',
    state: NONE,
    caption: '16,6GB',
    progress: null,
    refusal: null,
  },
  {
    note: 'завантажується: частина, байти й відсоток',
    ...IMAGE,
    title: 'Qwen-Image 2.1 Turbo',
    state: { ...NONE, action: 'cancel', label: 'Зупинити', running: true, word: '37%' },
    caption: '37%',
    progress: {
      part: 'Кодувальник тексту',
      amount: '6,1 з 16,6GB',
      percent: '37 %',
      fraction: 0.37,
    },
    refusal: null,
  },
  {
    note: 'встановлено',
    ...CHAT,
    title: 'Qwen3.5-4B',
    state: { ...NONE, action: 'installed', label: 'Встановлено' },
    caption: 'Встановлено',
    progress: null,
    refusal: null,
  },
  {
    note: 'відмова на своєму рядку; підказка назви — модель-замінник',
    ...CHAT,
    title: 'Qwen3.5-4B',
    state: NONE,
    caption: '2,7GB',
    progress: null,
    refusal: 'Не вистачає місця',
    hint: 'Модель за замовчуванням не запуститься на цьому ПК, тому запропоновано ту, що запуститься',
  },
];
