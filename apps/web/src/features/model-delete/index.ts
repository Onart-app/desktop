// The model-delete feature: «Видалити» of «Моделі зображень», «Асистент» and «LoRA» — why it is disabled, the delete with its toast and undo, and the
// line that says what stayed because another model needs it.

export {
  blockOf,
  removeAt,
  removeVision,
  useModelDelete,
  useRepoDelete,
} from './use-model-delete.ts';
export {
  deleteMenuEntry,
  brokenNote,
  fateHint,
  fateToast,
  quantFate,
  refusedToast,
  undoRefusalText,
} from './delete-words.ts';
export type { QuantFate } from './delete-words.ts';
export { deleteCall, deleteFileCall, removeBuildCall, undoCall } from './delete-calls.ts';
export { recycleRefusal, useForGoodAsk, useSharedAsk } from './delete-asks.ts';
export { tellChoiceNotBack, UNDO_TOAST_MS } from './delete-rows.ts';
export { default as CDeleteAsks } from './c-delete-asks/index.vue';
