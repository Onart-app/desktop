import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { isAltKey, isEditable, useAltHeld } from '../../shared/lib/index.ts';
import { spaceHeld, toolInForce, wheelHeld } from './mask-keys.ts';

import type { MaskTool } from '../../shared/ui/index.ts';
import type { AreaLayer } from './area-layer.ts';
import type { AreaTool } from './mask-keys.ts';
import type { Ref } from 'vue';

/** What the tool in force reads of the area mode. */
export interface ToolInForceSource {
  /** The tool the user chose (the bar's well, B, E and H). */
  tool: Ref<AreaTool>;
  /** The area mode is on: Alt, Space and the wheel's button turn nothing outside it. */
  on: Ref<boolean>;
  /** The mask layer, whose `drawing` flag says a stroke has begun. */
  layer: Ref<AreaLayer | null>;
}

/** Whether a key press belongs to the focused element, not to the hand: a text field keeps its space, a button presses itself. */
function keepsSpace(target: EventTarget | null): boolean {
  return isEditable(target) || target instanceof HTMLButtonElement;
}

/** Whether a pointer event lands on the viewer's stage (the wheel's button pans there; elsewhere it is nothing of ours). */
function onStage(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[data-zoom-stage]') !== null;
}

/**
 * The tool that works in the area mode (`toolInForce`): the chosen one, turned the other way while Alt (Option) is held, the hand while Space
 * or the wheel's button is held, and fixed for the stroke that began with it. The bar, the cursor and the layer show and use this one. A lone Alt
 * press is the window's menu key: while the mode is on its default is shut, outside a text field, on the press and on the release. The holds
 * end with the window's focus (a release seen elsewhere is never heard) and with the mode. Answers `inForce`, `handing` and `paintTool`.
 */
export function useToolInForce({ tool, on, layer }: ToolInForceSource) {
  const altHeld = useAltHeld();
  const space = ref(false);
  const wheel = ref(false);
  const stroking = ref<MaskTool | null>(null);
  const handHeld = computed(() => on.value && (space.value || wheel.value));
  const turned = computed(() =>
    toolInForce(tool.value, on.value && altHeld.value, null, handHeld.value),
  );
  // `sync`: the tool is fixed the instant the press begins, before Alt or Space can move
  watch(
    () => layer.value?.drawing === true,
    (drawing) => {
      stroking.value =
        drawing && (turned.value === 'brush' || turned.value === 'eraser') ? turned.value : null;
    },
    { flush: 'sync' },
  );

  function shutMenu(event: KeyboardEvent): void {
    if (on.value && isAltKey(event) && !isEditable(event.target)) {
      event.preventDefault();
    }
  }
  function followSpace(event: KeyboardEvent): void {
    space.value = spaceHeld(space.value, event, keepsSpace(event.target));
  }
  function followWheel(event: PointerEvent): void {
    wheel.value = wheelHeld(wheel.value, event, onStage(event.target));
  }
  function letGo(): void {
    space.value = false;
    wheel.value = false;
  }
  const POINTER = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const;
  onMounted(() => {
    window.addEventListener('keydown', shutMenu, true);
    window.addEventListener('keyup', shutMenu, true);
    window.addEventListener('keydown', followSpace, true);
    window.addEventListener('keyup', followSpace, true);
    POINTER.forEach((name) => {
      window.addEventListener(name, followWheel, true);
    });
    window.addEventListener('blur', letGo);
  });
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', shutMenu, true);
    window.removeEventListener('keyup', shutMenu, true);
    window.removeEventListener('keydown', followSpace, true);
    window.removeEventListener('keyup', followSpace, true);
    POINTER.forEach((name) => {
      window.removeEventListener(name, followWheel, true);
    });
    window.removeEventListener('blur', letGo);
  });

  const inForce = computed(() =>
    toolInForce(tool.value, on.value && altHeld.value, stroking.value, handHeld.value),
  );
  /** The hand is in force: a drag moves the picture and paints nothing. */
  const handing = computed(() => on.value && inForce.value === 'hand');
  /** The tool the layer wears: the brush or the eraser in force, or, under the hand or the boxes, the one the user chose (its strokes wait). */
  const paintTool = computed<MaskTool>(() => {
    if (inForce.value === 'brush' || inForce.value === 'eraser') {
      return inForce.value;
    }
    return tool.value === 'eraser' ? 'eraser' : 'brush';
  });
  /** The boxes tool is in force: a press on the picture draws or grabs a box. */
  const boxing = computed(() => on.value && inForce.value === 'boxes');
  return { inForce, handing, paintTool, boxing };
}
