import { computed, onScopeDispose, ref } from 'vue';

import { carryView, forgetHanded, handedFrames } from './pointer-drag.ts';

import type { FrameId } from '@onart/contracts';
import type { Ref } from 'vue';
import type { DragKind } from './pointer-drag.ts';

export type { DragKind } from './pointer-drag.ts';

/**
 * The frame ids of the OS drag the shell took over, coming back into the window (the drop carries only «Files», so
 * the ids are remembered from the hand-over, `pointer-drag.ts`); empty when no such drag is out. A carry by the pointer
 * needs no reading: its target gets the ids from the carry itself.
 */
export function readFrameDrag(): FrameId[] {
  return [...handedFrames.value];
}

const htmlKind = ref<DragKind | null>(null);
/** How many files the browser drag carries (its `items`, readable before the drop; `files` is empty until then); 0 when it cannot tell. */
const htmlFiles = ref(0);
let users = 0;
let depth = 0;

/** The kind of the browser drag over the window: a «Files» drag is the studio's own frames while the shell's drag is out. */
function kindOf(event: DragEvent): DragKind | null {
  const kind = [...(event.dataTransfer?.types ?? [])].includes('Files') ? 'file' : null;
  return kind === 'file' && handedFrames.value.length > 0 ? 'frame' : kind;
}

function onDragEnter(event: DragEvent): void {
  depth += 1;
  htmlKind.value = kindOf(event);
  htmlFiles.value = [...(event.dataTransfer?.items ?? [])].filter(
    (item) => item.kind === 'file',
  ).length;
}

function onDragLeave(): void {
  depth = Math.max(0, depth - 1);
  if (depth === 0) {
    htmlKind.value = null;
    htmlFiles.value = 0;
  }
}

/**
 * Over the window an OS drag never shows the red sign where it can be helped. A file dragged from Explorer that no zone
 * took is cancelled with the drop effect «none» (the browser would open it and leave the studio; the zones that take
 * files stop the event before it gets here and answer «copy»; Q1: an answer of «copy» elsewhere would make a drop that
 * does nothing look accepted). The studio's own frames, handed to the shell and coming back, answer «copy» everywhere.
 */
function onDragOver(event: DragEvent): void {
  const kind = kindOf(event);
  if (kind === null) {
    return;
  }
  event.preventDefault();
  if (event.dataTransfer !== null) {
    event.dataTransfer.dropEffect = kind === 'frame' ? 'copy' : 'none';
  }
}

/** A drop the window sees that no zone took: cancelled, so a file (or the handed frames' file) is never opened by the browser. */
function onDrop(event: DragEvent): void {
  if (kindOf(event) !== null) {
    event.preventDefault();
  }
  onDragEnd();
}

function onDragEnd(): void {
  forgetHanded();
  depth = 0;
  htmlKind.value = null;
  htmlFiles.value = 0;
}

const kind = computed<DragKind | null>(() => (carryView.value === null ? htmlKind.value : 'frame'));

/**
 * What the user is dragging over the window right now (`null` when nothing), so drop targets can
 * show their labels the moment a drag starts anywhere: `'frame'` while the pointer carries frames
 * (`pointer-drag.ts`) or the shell's OS drag of them is back over the window, `'file'` for files from Explorer.
 * One set of window listeners serves every caller and goes away with the last one's scope.
 */
export function useDragKind(): Readonly<Ref<DragKind | null>> {
  if (users === 0) {
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    window.addEventListener('dragend', onDragEnd);
  }
  users += 1;
  onScopeDispose(() => {
    users -= 1;
    if (users === 0) {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('dragend', onDragEnd);
      onDragEnd();
    }
  });
  return kind;
}

const count = computed(() => {
  if (carryView.value !== null) {
    return carryView.value.count;
  }
  if (htmlKind.value === 'frame') {
    return handedFrames.value.length;
  }
  return htmlKind.value === 'file' ? htmlFiles.value : 0;
});

/**
 * How many pictures the drag over the window carries right now (0 when none, or when it cannot tell): the frames of the pointer
 * carry (the drag badge's count), the frames of the shell's OS drag that came back, or the files of a browser drag, which the
 * browser lists as `items` before the drop. A zone that offers a choice for one picture reads this; the window
 * listeners are {@link useDragKind}'s.
 */
export function useDragCount(): Readonly<Ref<number>> {
  useDragKind();
  return count;
}
