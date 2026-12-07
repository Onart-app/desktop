// The gallery widget: the grid of frames and notes: its groups, the tile layout, the keys that move in it and
// the mark a tile carries.

export { default as CGallery } from './index.vue';
export { useGalleryView } from './view-store.ts';
export { hidesVote, litSegments, pressedRun, pressVoteSegment } from './vote-view.ts';
export type { VoteSegment, VoteView } from './vote-view.ts';
// the component showcase draws the tile of a job in every state
export { default as CGalleryPending } from './c-gallery-pending/index.vue';
export { default as CGalleryTile } from './c-gallery-tile/index.vue';
export { default as CGalleryTileCard } from './c-gallery-tile-card/index.vue';
// ...and the «Додати зображення» bar in its states
export { default as CGalleryAddDoor } from './c-gallery-add-door/index.vue';
export type { FrameEntry, PendingEntry } from './sections.ts';
