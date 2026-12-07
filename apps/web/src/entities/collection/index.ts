// The collection entity: the SPA's view of the user's named selections of frames — the list and its counts, how the
// foot splits them, the request to name a new one, and the acts (put, take, make, rename, delete) with their words.

export { collectionNameTaken, collectionsOf, footRows } from './collection-rows.ts';
export { useCollectionStore } from './collection-store.ts';
export { useCollection, useCollections } from './queries.ts';
export { alreadyInText, useCollectionActs } from './use-collection-acts.ts';
