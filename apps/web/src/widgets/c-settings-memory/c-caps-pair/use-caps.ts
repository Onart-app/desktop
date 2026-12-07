import { w } from '../../../shared/i18n/index.ts';
import { computed } from 'vue';

import { useMemoryStatus } from '../../../entities/memory/index.ts';
import { useSettings } from '../../../entities/settings/index.ts';
import { useSettingActs } from '../../../shared/api/index.ts';
import { showToast } from '../../../shared/ui/index.ts';
import { CAP_CELLS, capDrawn, capGb, capMaxMb, capOfGb, capWord } from './caps-view.ts';

import type { CapKind } from './caps-view.ts';

const t = () => w().web.widgets.cSettingsMemory;

/** The two kinds in the pair's order. */
const KINDS: readonly CapKind[] = ['ram', 'vram'];

/**
 * The state of the memory ceilings (`memory.ramCapMb`, `memory.vramCapMb`): what the settings hold, the PC's totals (the model memory's
 * reading: the slider's end), and the pick. A kind the PC has no reading of, or too little of, is not drawn. A pick is ONE `settings.set` with
 * only its key, in the action history; a refusal says «Не збережено» and the slider goes back to the setting.
 */
export function useCaps() {
  const settings = useSettings();
  const status = useMemoryStatus(computed(() => false));
  const acts = useSettingActs();

  const totals = computed<Record<CapKind, number | null>>(() => ({
    ram: status.data.value?.ram?.totalMb ?? null,
    vram: status.data.value?.gpu?.totalMb ?? null,
  }));
  const stored = computed(() => settings.data.value?.memory);

  /** The ceilings that can be drawn now: the setting, its slider's range and its read-only word. */
  const cells = computed(() =>
    KINDS.flatMap((kind) => {
      const totalMb = totals.value[kind];
      const memory = stored.value;
      if (memory === undefined || !capDrawn(kind, totalMb)) {
        return [];
      }
      const cell = CAP_CELLS[kind];
      return [
        {
          kind,
          label: cell.label,
          gb: capGb(kind, memory[cell.key], totalMb),
          minGb: cell.floorMb / 1024,
          maxGb: capMaxMb(totalMb) / 1024,
          word: capWord(memory[cell.key], totalMb),
        },
      ];
    }),
  );

  /** A slider's pick: the setting it means (`null`, the whole amount, at the end). */
  async function pick(kind: CapKind, gb: number): Promise<void> {
    const totalMb = totals.value[kind];
    if (totalMb === null) {
      return;
    }
    const cell = CAP_CELLS[kind];
    const cap = capOfGb(kind, gb, totalMb);
    if (cap === (stored.value?.[cell.key] ?? null)) {
      return;
    }
    try {
      await acts.act(
        { memory: { [cell.key]: cap } },
        t().actValue(cell.label, capWord(cap, totalMb)),
        {
          absent: () => null,
        },
      );
    } catch {
      showToast({ text: t().notSaved, failed: true });
    }
  }

  return { settings, cells, pick };
}
