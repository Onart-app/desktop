import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { zoomShellBridge } from '../../shared/lib/index.ts';

import type { ShellZoom, ShellZoomAction } from '../../shared/lib/index.ts';

/**
 * The row «Масштаб» of the «Застосунок» section: the window's zoom as the desktop shell keeps it. The shell owns the factor and
 * remembers it; the row reads it when the section opens, steps it through the bridge and follows every change the shell pushes
 * (Ctrl+=, Ctrl+−, Ctrl+0 are heard by the shell, not by the page). Where the shell does not zoom (a browser, an app instance)
 * `available` stays false and the row is not drawn. The stepper works in percent and rests on the shell's steps (`stops`): a move of
 * it is that many shell steps in one direction, one after the other, and `percent` holds the stepper's value (the shell's answer once the steps are done).
 */
export function useZoom() {
  const zoom = ref<ShellZoom | undefined>(undefined);
  /** The first read has not answered yet. */
  const pending = ref(zoomShellBridge() !== undefined);
  let stop: (() => void) | undefined;

  const available = computed(() => zoom.value?.available === true);
  /** The zoom factor on the screen (1 is 100%). */
  const factor = computed(() => zoom.value?.factor ?? 1);
  /** The steps in percent (1.1 is 110), smallest first: where the stepper rests. */
  const stops = computed(() => (zoom.value?.steps ?? []).map((one) => Math.round(one * 100)));
  /** The window's zoom in percent (the stepper lands only on `stops`, so it compares with them as is). */
  const here = (): number => Math.round(factor.value * 100);
  /** The stepper's value, in percent. */
  const percent = ref(100);
  /** The percent the stepper was moved to while the shell is still stepping towards it. */
  let target: number | undefined;
  let driving = false;

  /** Steps the zoom; the shell's answer is what the row shows (a push arrives as well, with the same value). */
  async function step(action: ShellZoomAction): Promise<void> {
    try {
      zoom.value = await zoomShellBridge()?.zoomAction(action);
    } catch {
      // The shell did not answer: the row keeps the zoom it showed, which a later push corrects.
    }
  }

  onMounted(() => {
    const bridge = zoomShellBridge();
    if (bridge === undefined) {
      return;
    }
    stop = bridge.onZoom((next) => {
      zoom.value = next;
    });
    void bridge
      .getZoom()
      .then((read) => {
        zoom.value ??= read;
      })
      .catch(() => undefined)
      .finally(() => {
        pending.value = false;
      });
  });
  onBeforeUnmount(() => {
    stop?.();
  });

  /** Steps the shell towards the stepper's step, one shell step at a time; a move made meanwhile only changes where it is going. */
  async function drive(): Promise<void> {
    driving = true;
    try {
      while (target !== undefined && target !== here()) {
        const before = factor.value;
        await step(target > here() ? 'in' : 'out');
        if (factor.value === before) {
          break;
        }
      }
    } finally {
      driving = false;
      target = undefined;
      percent.value = here();
    }
  }

  watch(
    here,
    (now) => {
      if (!driving) {
        percent.value = now;
      }
    },
    { immediate: true },
  );
  watch(percent, (now) => {
    target = now;
    if (!driving && target !== here()) {
      void drive();
    }
  });

  return { pending, available, percent, stops };
}
