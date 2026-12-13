import { w } from '../../shared/i18n/index.ts';
import { memoryShare } from './memory-share.ts';
import { memorySize } from './memory-rows.ts';

import type { ModelMemory } from '@onart/contracts';

/** How many programs the card names while every process is not asked for. */
export const CARD_TOP = 5;

/** Whose a row is: Onart's, another program's, or the RAM no program holds. */
type Whose = 'onart' | 'other' | 'none';

/** One row of the card's table: the swatch's owner, the name, what follows it (`×N`, `PID n`) and the size ('' when no figure exists). */
export interface CardRow {
  key: string;
  whose: Whose;
  name: string;
  meta: string;
  size: string;
}

/** One part of the card's bar and its legend: the measured totals, never the sum of the rows below. */
interface CardBarPart {
  kind: 'onart' | 'other' | 'free';
  share: number;
  word: string;
  size: string;
}

/** What a memory ring's card shows: the bar of the measured totals, the table of who takes it, and how many processes exist. */
export interface MemoryCard {
  bar: CardBarPart[];
  rows: CardRow[];
  /** The processes the table lists with every process asked for (the foot says it). */
  count: number;
}

/** One process as the card counts it: `mb` is absent where the OS gave no figure. */
interface Process {
  pid: number | null;
  name: string;
  mb: number | undefined;
  ours: boolean;
}

const words = () => w().web.entities.memory.card;

/** The processes of one memory: RAM's own and the others' private sets; VRAM's the studio as one row and the programs the status names. */
function processesOf(which: 'ram' | 'vram', status: ModelMemory): Process[] {
  if (which === 'ram') {
    const ram = status.ram;
    return [
      ...(ram?.processes ?? []).map((one) => ({
        pid: one.pid,
        name: one.name,
        mb: one.mb,
        ours: true,
      })),
      ...(ram?.others ?? []).map((one) => ({
        pid: one.pid,
        name: one.name,
        mb: one.mb,
        ours: false,
      })),
    ];
  }
  const gpu = status.gpu;
  const onart: Process[] =
    gpu !== null && gpu.onartMb > 0
      ? [{ pid: null, name: w().web.entities.storage.onartPart, mb: gpu.onartMb, ours: true }]
      : [];
  return [
    ...onart,
    ...(gpu?.foreign ?? []).map((one) => ({
      pid: one.pid,
      name: one.name,
      mb: one.mb,
      ours: false,
    })),
  ];
}

/** The biggest first; a process with no figure after those that have one, in the order given. */
const biggestFirst = <T extends { mb: number | undefined }>(list: readonly T[]): T[] =>
  [...list].sort((a, b) => (b.mb ?? -1) - (a.mb ?? -1));

const sizeOf = (mb: number | undefined): string => (mb === undefined ? '' : memorySize(mb));

/** The processes of one program (its image name and whose it is) as one row: «chrome.exe ×24» and their sum. */
function programRows(list: readonly Process[]): CardRow[] {
  const by = new Map<
    string,
    { name: string; ours: boolean; count: number; mb: number | undefined }
  >();
  for (const one of list) {
    const key = `${one.ours ? 'o' : 'x'}:${one.name}`;
    const row = by.get(key) ?? { name: one.name, ours: one.ours, count: 0, mb: undefined };
    row.count += 1;
    row.mb = one.mb === undefined ? row.mb : (row.mb ?? 0) + one.mb;
    by.set(key, row);
  }
  return biggestFirst([...by.entries()].map(([key, row]) => ({ key, ...row }))).map((row) => ({
    key: row.key,
    whose: row.ours ? 'onart' : 'other',
    name: row.name,
    meta: row.count > 1 ? words().times(row.count) : '',
    size: sizeOf(row.mb),
  }));
}

/** Every process as its own row, with its PID where the OS gave one. */
const processRows = (list: readonly Process[]): CardRow[] =>
  biggestFirst(list).map((one, index) => ({
    key: `${String(one.pid ?? 'onart')}:${String(index)}`,
    whose: one.ours ? 'onart' : 'other',
    name: one.name,
    meta: one.pid === null ? '' : words().pid(one.pid),
    size: sizeOf(one.mb),
  }));

/** The bar's parts and legend: Onart's, the other programs' and the free memory, each from the measured totals of the status. */
function barOf(memory: { totalMb: number; freeMb: number }, onartMb: number): CardBarPart[] | null {
  const share = memoryShare(memory, onartMb);
  if (share === null) {
    return null;
  }
  const freeMb = Math.max(0, memory.totalMb - share.usedMb);
  const part = (kind: CardBarPart['kind'], word: string, mb: number): CardBarPart => ({
    kind,
    share: mb / memory.totalMb,
    word,
    size: memorySize(mb),
  });
  return [
    part('onart', w().web.entities.storage.onartPart, share.oursMb),
    part('other', words().othersPart, share.othersMb),
    part('free', w().web.entities.storage.freePart, freeMb),
  ];
}

/**
 * The card a memory ring opens, null while that memory has no reading (the ring then has its plain tooltip). The bar is the measured
 * totals (used less the free, Onart's share of it); the table is the five biggest programs of all, processes grouped by name, or with
 * `all` every process with its PID; RAM ends with the used memory no program holds. A program's figure is its own: the figures may
 * sum past the measured used total (a VRAM counter counts memory a program committed) and none is derived from another.
 */
export function memoryCardOf(
  which: 'ram' | 'vram',
  status: ModelMemory,
  all: boolean,
): MemoryCard | null {
  const memory = which === 'ram' ? status.ram : status.gpu;
  const bar = memory === null ? null : barOf(memory, memory.onartMb);
  if (bar === null) {
    return null;
  }
  const list = processesOf(which, status);
  const unclaimedMb = which === 'ram' ? (status.ram?.unclaimedMb ?? 0) : 0;
  const unclaimed: CardRow[] =
    unclaimedMb > 0
      ? [
          {
            key: 'none',
            whose: 'none',
            name: words().noProgram,
            meta: '',
            size: memorySize(unclaimedMb),
          },
        ]
      : [];
  const rows = all ? processRows(list) : programRows(list).slice(0, CARD_TOP);
  return { bar, rows: [...rows, ...unclaimed], count: list.length };
}
