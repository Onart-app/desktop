import { DIFFUSION_CAUSE_CODES } from '@onart/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import { setLanguage } from '../../shared/i18n/index.ts';
import { causeWord, needsEngineUpdate } from './cause-words.ts';

import type { DiffusionCause, DiffusionCauseCode } from '@onart/contracts';

/** What each code read in Ukrainian before the studio sent codes: the reasons must stay word for word. */
const TODAY: Readonly<Record<DiffusionCauseCode, string>> = {
  'engine-update': 'Потрібне оновлення рушія: немає вузла X1',
  shape: 'Цей шаблон ще не вміємо зібрати у модель (вузол X1)',
  'two-samplers':
    'Шаблон готує допоміжну картинку власною моделлю (у ньому два семплери): так ще не вміємо',
  'no-text': 'У шаблоні немає тексту для запиту: умови беруться з файла чи окремої моделі',
  'no-sampler': 'Це не створення зображення: у шаблоні немає семплера',
  gated: 'Файли моделі закриті на Hugging Face: потрібен вхід із дозволом автора',
  'file-missing': 'Файл моделі зник з Hugging Face або змінив назву',
  'no-hash': 'Hugging Face не дає розмір і хеш файла моделі',
  'foreign-url': 'Файл моделі лежить не на Hugging Face',
  'ambiguous-repo': 'Файл моделі є у кількох сховищах Hugging Face',
  hashing: 'Рахую відбиток файлу',
  unread: 'Родину не прочитано',
  'bare-in-checkpoints': 'Лише дифузійна частина: її місце в diffusion_models',
  half: 'У файлі бракує кодувальника або VAE',
  format: 'У цьому форматі родину не прочитати',
  shard: 'Частина багатофайлової моделі',
  lora: 'Це LoRA',
  foreign: 'Формат файлу, який рушій не читає',
  part: 'Це частина моделі: текстовий кодувальник',
  'needs-parts': 'Для цієї родини бракує окремих кодувальників і VAE',
  'two-folders': 'Файл із такою назвою лежить у двох теках',
  unreadable: 'Заголовок файлу не прочитано',
  similar: 'Схоже на FLUX.1 dev, але форма файлу інша',
  diffusers: 'Лише формат Diffusers',
  'no-file': 'Немає файлу моделі, який рушій читає',
};

const causeOf = (code: DiffusionCauseCode): DiffusionCause => ({
  code,
  node: 'X1',
  part: 'encoder',
  label: 'FLUX.1 dev',
});

afterEach(async () => {
  await setLanguage('uk', ['uk-UA']);
});

describe('the words of a cause', () => {
  it('read in Ukrainian exactly as the studio’s texts did, one per code', () => {
    for (const code of DIFFUSION_CAUSE_CODES) {
      expect(causeWord(causeOf(code))).toBe(TODAY[code]);
    }
  });

  it('read in English with no Ukrainian left', async () => {
    await setLanguage('en', ['en-US']);
    for (const code of DIFFUSION_CAUSE_CODES) {
      expect(causeWord(causeOf(code))).not.toMatch(/\p{Script=Cyrillic}/u);
    }
  });

  it('read a cause that is missing or unknown as a template the studio cannot build', () => {
    const shape = causeWord({ code: 'shape' });
    expect(causeWord(undefined)).toBe(shape);
    expect(causeWord({ code: 'from-the-future' } as unknown as DiffusionCause)).toBe(shape);
    expect(needsEngineUpdate({ code: 'engine-update' })).toBe(true);
  });
});
