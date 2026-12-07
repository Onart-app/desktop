import { apiContract, CollectionSchema, MAIN_WORKSPACE_ID, sameName } from '@onart/contracts';

import { fakeId } from './fake-ids.ts';
import { refusal } from './fake-refusal.ts';

import type { Collection } from '@onart/contracts';
import type { FakeStudio } from './fake-studio.ts';

let serial = 0;
let eventSerial = 90_000;

/** A collection as `collections.list` returns it (count 0: the fake counts the members it holds), built through the contract's schema. */
export const fakeCollection = (
  name: string,
  workspaceId: string = MAIN_WORKSPACE_ID,
): Collection => {
  serial += 1;
  return CollectionSchema.parse({
    id: fakeId('col', serial),
    workspaceId,
    name,
    count: 0,
    createdAt: '2026-10-17T10:00:00.000Z',
  });
};

/** What the fake studio keeps of collections: the list `collections.list` answers, who is in each, and the calls made. */
export const collectionState = () => ({
  collections: [] as Collection[],
  /** The frame ids in each collection by its id. */
  collectionMembers: {} as Record<string, string[]>,
  collectionCalls: {
    added: [] as { name: string; workspaceId?: string }[],
    renamed: [] as { id: string; name: string }[],
    deleted: [] as { id: string }[],
    put: [] as { id: string; frameIds: string[] }[],
    take: [] as { id: string; frameIds: string[] }[],
  },
});

/** Whether frame `frameId` is in collection `id` (what `frames.list { collection }` keeps). */
export const inFakeCollection = (studio: FakeStudio, frameId: string, id: string): boolean =>
  studio.collectionMembers[id]?.includes(frameId) ?? false;

const announce = (studio: FakeStudio, id: string): void => {
  eventSerial += 1;
  studio.emit({
    id: eventSerial,
    type: 'collection.changed',
    at: '2026-10-17T10:00:00.000Z',
    data: { id },
  });
};

const withCount = (studio: FakeStudio, collection: Collection): Collection => ({
  ...collection,
  // every member counts: the fake does not model a trashed member
  count: (studio.collectionMembers[collection.id] ?? []).length,
});

const find = (studio: FakeStudio, id: string): Collection | undefined =>
  studio.collections.find((one) => one.id === id);

/** `put` (true) or `take` (false): the answer names the frames that changed. */
function change(studio: FakeStudio, input: { id: string; frameIds: string[] }, put: boolean) {
  studio.collectionCalls[put ? 'put' : 'take'].push(structuredClone(input));
  const found = find(studio, input.id);
  if (found === undefined) {
    return Promise.reject(refusal({ code: 'NOT_FOUND' }));
  }
  const held = studio.collectionMembers[input.id] ?? [];
  const changed = input.frameIds.filter((id) => held.includes(id) !== put);
  studio.collectionMembers[input.id] = put
    ? [...held, ...changed]
    : held.filter((id) => !changed.includes(id));
  announce(studio, input.id);
  return Promise.resolve({ collection: withCount(studio, found), changed });
}

/** The `collections` group of the fake studio: a stateful list over `studio.collections`, so a flow can be followed to its end. */
function collectionsApi(studio: FakeStudio): object {
  return {
    list: () =>
      Promise.resolve(structuredClone(studio.collections.map((one) => withCount(studio, one)))),
    add: (input: { name: string; workspaceId?: string }) => {
      studio.collectionCalls.added.push(input);
      const workspaceId = input.workspaceId ?? MAIN_WORKSPACE_ID;
      if (
        studio.collections.some(
          (one) => one.workspaceId === workspaceId && sameName(one.name, input.name),
        )
      ) {
        return Promise.reject(refusal({ code: 'CONFLICT', reason: 'name-taken' }));
      }
      const made = fakeCollection(input.name, input.workspaceId);
      studio.collections.push(made);
      announce(studio, made.id);
      return Promise.resolve(structuredClone(made));
    },
    rename: (input: { id: string; name: string }) => {
      studio.collectionCalls.renamed.push(input);
      const at = studio.collections.findIndex((one) => one.id === input.id);
      const found = studio.collections[at];
      if (found === undefined) {
        return Promise.reject(refusal({ code: 'NOT_FOUND' }));
      }
      if (
        studio.collections.some(
          (one) =>
            one.id !== input.id &&
            one.workspaceId === found.workspaceId &&
            sameName(one.name, input.name),
        )
      ) {
        return Promise.reject(refusal({ code: 'CONFLICT', reason: 'name-taken' }));
      }
      studio.collections[at] = { ...found, name: input.name };
      announce(studio, input.id);
      return Promise.resolve(structuredClone(studio.collections[at]));
    },
    delete: (input: { id: string }) => {
      studio.collectionCalls.deleted.push(input);
      if (find(studio, input.id) === undefined) {
        return Promise.reject(refusal({ code: 'NOT_FOUND' }));
      }
      studio.collections = studio.collections.filter((one) => one.id !== input.id);
      studio.collectionMembers = Object.fromEntries(
        Object.entries(studio.collectionMembers).filter(([id]) => id !== input.id),
      );
      announce(studio, input.id);
      return Promise.resolve(input);
    },
    put: (input: { id: string; frameIds: string[] }) => change(studio, input, true),
    take: (input: { id: string; frameIds: string[] }) => change(studio, input, false),
  };
}

/** Gives `studio`'s client its `collections` group, the contract's other procedures kept; returns `studio`. */
export const withCollections = (studio: FakeStudio): FakeStudio => {
  const stubs = Object.fromEntries(
    Object.keys(apiContract.collections).map((one) => [
      one,
      () => Promise.reject(new Error(`not faked: collections.${one}`)),
    ]),
  );
  studio.client = {
    ...(studio.client as unknown as Record<string, unknown>),
    collections: { ...stubs, ...collectionsApi(studio) },
  } as unknown as FakeStudio['client'];
  return studio;
};
