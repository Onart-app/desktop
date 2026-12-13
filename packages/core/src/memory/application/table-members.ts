import { mergeMemoryParts } from '@onart/contracts';

import type { MemoryActResult, MemoryPart, MemoryPartKey } from '@onart/contracts';
import type { UnloadRequest } from './acts.ts';
import type { LoadRequest } from './load-plan.ts';
import type { Tracked } from './table-types.ts';

// The parts of the table that stand in another part's row (one memory row per file, whatever reports it): a helper's companion
// file (SeedVR2's VAE beside its diffusion model), and a twin of a chosen part's file under another key (the encoder's key on the
// other processor, still held after its switch). The table keeps a part per key, as the engine holds them; the status lists the
// row's part alone, its figures counting its members', and an act on the row reaches its members.

/** How a member stands in its row: a companion file the row needs, or another key of the row's own file. */
type MemberKind = 'companion' | 'twin';

/** One member of a row, with how it stands there. */
interface Member {
  readonly part: Tracked;
  readonly kind: MemberKind;
}

/** Whether a part holds memory or is on its way in or out: a twin that holds none is no part of its row. */
const holdsMemory = (part: Tracked): boolean =>
  part.res.state !== 'absent' && part.res.state !== 'failed';

/** Whether `part` is another key of the chosen `head`'s file: the same role and file, not chosen itself. */
const isTwinOf = (part: Tracked, head: Tracked): boolean =>
  head.chosen &&
  !part.chosen &&
  head.key !== part.key &&
  head.role !== 'llm' &&
  head.partOf === undefined &&
  part.partOf === undefined &&
  head.file !== undefined &&
  head.role === part.role &&
  head.file === part.file;

/** The row a part stands in when it is a member: its helper's for a companion, the chosen part of its file for a twin. */
const headOf = (
  part: Tracked,
  all: readonly Tracked[],
): { readonly head: Tracked; readonly kind: MemberKind } | undefined => {
  if (part.partOf !== undefined) {
    const helper = all.find((one) => one.key === part.partOf && one.partOf === undefined);
    return helper === undefined ? undefined : { head: helper, kind: 'companion' };
  }
  const head = all.find((one) => isTwinOf(part, one));
  return head === undefined ? undefined : { head, kind: 'twin' };
};

/** The members of every row by the row's key, in the table's order. */
const membersOf = (all: readonly Tracked[]): Map<MemoryPartKey, Member[]> => {
  const rows = new Map<MemoryPartKey, Member[]>();
  for (const part of all) {
    const found = headOf(part, all);
    if (found !== undefined) {
      rows.set(found.head.key, [...(rows.get(found.head.key) ?? []), { part, kind: found.kind }]);
    }
  }
  return rows;
};

/**
 * The keys an act on `keys` reaches: each key and its row's members. A load takes a helper's companions with it (a helper is
 * held only with every file of it); an unload or a cancel takes the twins too, so the row leaves memory whole. A twin is never
 * loaded: its file is the row's own.
 */
const actKeysOf = (
  all: readonly Tracked[],
  keys: readonly MemoryPartKey[],
  act: 'load' | 'unload',
): MemoryPartKey[] => {
  const rows = membersOf(all);
  const reached = keys.flatMap((key) => [
    key,
    ...(rows.get(key) ?? [])
      .filter((member) => act === 'unload' || member.kind === 'companion')
      .map((member) => member.part.key),
  ]);
  return [...new Set(reached)];
};

/** The memory service's acts on keys (`MemoryService`'s own members of these names): a load or an unload, now or at the lane's turn. */
interface KeyActs {
  readonly load: (request: LoadRequest) => Promise<MemoryActResult>;
  readonly unload: (request: UnloadRequest) => Promise<MemoryActResult>;
  readonly loadAtTurn: (request: LoadRequest) => Promise<MemoryActResult>;
  readonly unloadAtTurn: (request: UnloadRequest) => Promise<MemoryActResult>;
}

/**
 * The service's acts, with the four acts on keys and the lane's cancel of one part's load each reaching the whole row of the keys it is
 * asked on (`actKeysOf`): a helper with its companion files, a file held under another key.
 */
export const actsOnRows = <R extends object>(
  table: { readonly all: () => readonly Tracked[] },
  lane: { readonly cancel: (key: MemoryPartKey) => boolean },
  acts: KeyActs & R,
): KeyActs & R & { readonly cancel: (key: MemoryPartKey) => boolean } => {
  const reach = <R extends { readonly keys: readonly MemoryPartKey[] }>(
    request: R,
    act: 'load' | 'unload',
  ): R => ({ ...request, keys: actKeysOf(table.all(), request.keys, act) });
  return {
    ...acts,
    load: (request) => acts.load(reach(request, 'load')),
    unload: (request) => acts.unload(reach(request, 'unload')),
    loadAtTurn: (request) => acts.loadAtTurn(reach(request, 'load')),
    unloadAtTurn: (request) => acts.unloadAtTurn(reach(request, 'unload')),
    // every key of the row is cancelled, not only up to the first that had a load to stop
    cancel: (key) =>
      actKeysOf(table.all(), [key], 'unload')
        .map((one) => lane.cancel(one))
        .some(Boolean),
  };
};

/**
 * The parts as the status lists them: a part that stands in another's row is no part of its own, and a row's part reads its own and
 * its members' (a twin only while it holds memory) as one, under the row's key, name and models (`mergeMemoryParts`).
 */
export const rowsOf = (
  all: readonly Tracked[],
  shown: (part: Tracked) => MemoryPart,
): MemoryPart[] => {
  const rows = membersOf(all);
  const members = new Set([...rows.values()].flatMap((row) => row.map((one) => one.part.key)));
  return all
    .filter((part) => !members.has(part.key))
    .map((head) => {
      const own = shown(head);
      const parts = (rows.get(head.key) ?? [])
        .filter((member) => member.kind === 'companion' || holdsMemory(member.part))
        .map((member) => shown(member.part));
      return parts.length === 0 ? own : mergeMemoryParts(own, [own, ...parts]);
    });
};
