<script setup lang="ts">
import { computed, watch } from 'vue';

import {
  heldToRange,
  offersChoice,
  profileCells,
  samplingEntries,
} from '../../../../entities/diffusion/index.ts';
import { useLoraCatalog } from '../../../../entities/lora/index.ts';
import {
  cfgWithNegative,
  knobCellsOf,
  LORA_STRENGTH,
  loraStem,
  useComposer,
  useProfilePage,
} from '../../../../features/compose/index.ts';
import { w } from '../../../../shared/i18n/index.ts';
import { CCellSelect, CIconButton, CSlider } from '../../../../shared/ui/index.ts';
import CKnobCell from '../../c-knob-cell/index.vue';

import type { SamplingKind } from '../../../../entities/diffusion/index.ts';
import type { IconName, MenuEntry } from '../../../../shared/ui/index.ts';
import type { KnobValue } from '@onart/contracts';
const t = () => w().web.widgets.cParamsPanel;

/**
 * An own profile's page, drawn in the profile menu under its back row (the row holds the name field): four
 * icon buttons and the profile's values on the panel's own controls. The page's blocks stand between the list rows' content edges: the
 * leading icon's x on the left and the end square's right edge on the right (`--menu-end-inset`). The buttons share the page's width
 * equally, each with its icon centred on the control fill, the sheet's touch size on the phone: «Застосувати» (`applied`, the owner closes
 * the menu), «Дублювати» (the copy's page opens: `open` with its key), «Перейменувати» (`rename`: the owner focuses the name in the back
 * row) and «Видалити» (`back` to the list; it takes the danger backing under the pointer; «Скасувати» is the delete's toast). The values
 * are a block of sliders, each at the full width one after another with no hairline between them — «Розмір» (when the model has size limits),
 * «Кроки», «Сила промту» and «Сила з негативом» — then «Семплер» | «Планувальник» (a value the profile holds and the model offers a
 * choice of) and a slider per LoRA of the profile. A cell is drawn only where the panel would draw it (`profileCells`: a fixed range, a
 * model with no negative or no LoRAs has none), and a typed number takes the nearest end of the model's range. The count is the panel's own, not the profile's. Each slider's
 * notch and reset is the built-in profile's own number the profile was based on when the page opened. The values are a draft
 * (`useProfilePage`): `dirty` tells the owner whether it differs from the stored profile, `save` (exposed) writes it, the back row's ✓ and
 * «Застосувати» call it, «Дублювати» copies it, and leaving with it unsaved writes nothing and offers «Зберегти» in a toast.
 */
const props = defineProps<{ profileKey: string }>();

const emit = defineEmits<{
  /** The profile is gone: the owner shows the list again. */
  back: [];
  /** «Перейменувати»: the owner focuses the name. */
  rename: [];
  /** The profile was put to use. */
  applied: [];
  /** A copy was made: the owner shows its page. */
  open: [key: string];
  /** The draft now differs from the stored profile, or no longer does. */
  dirty: [dirty: boolean];
}>();

const composer = useComposer();
const page = useProfilePage(props.profileKey);
const { values, base } = page;

watch(page.dirty, (now) => {
  emit('dirty', now);
});

defineExpose({
  /** Writes the draft: true when there was nothing to write or it was written. */
  save: page.save,
});

const info = computed(() => composer.info.value);
const choice = computed(() => composer.choices.value.find((one) => one.key === props.profileKey));
/** The cells the panel would draw for this model: a range with no choice, or a part the model lacks, has none. */
const cells = computed(() => (info.value === undefined ? null : profileCells(info.value)));

/** One slider of the page: what it shows and the change a move writes. */
interface PageSlider {
  readonly key: string;
  readonly label: string;
  readonly unit: string;
  readonly range: { readonly min: number; readonly max: number; readonly step: number };
  readonly value: number;
  readonly notch: number;
  readonly change: (value: number) => void;
}

/** The page's sliders in the panel's order (size, steps, cfg, cfg with the negative): only the cells the panel draws for the model. */
const sliders = computed((): PageSlider[] => {
  const drawn = cells.value;
  if (drawn === null || base === undefined) {
    return [];
  }
  const now = values.value;
  const words = w().web.entities.frame.params;
  /** A slider before its cell is judged: the range the panel draws (none: no cell) and the value the profile holds. */
  type Row = Omit<PageSlider, 'range' | 'value'> & {
    range: PageSlider['range'] | null;
    held: number;
  };
  const rows: Row[] = [
    {
      key: 'size',
      label: words.size,
      unit: ' px',
      range: drawn.side,
      held: now.longSide ?? base.longSide,
      notch: base.longSide,
      change: (value) => {
        page.change('size', { longSide: value });
      },
    },
    {
      key: 'steps',
      label: words.steps,
      unit: '',
      range: drawn.steps,
      held: now.steps,
      notch: base.steps,
      change: (value) => {
        page.change('steps', { steps: value });
      },
    },
    {
      key: 'cfg',
      label: words.cfg,
      unit: '',
      range: drawn.cfg,
      held: now.cfg,
      notch: base.cfg,
      change: (value) => {
        page.change('cfg', { cfg: value });
      },
    },
    {
      key: 'cfgWithNegative',
      label: cfgWithNegative(),
      unit: '',
      range: drawn.cfgWithNegative ? drawn.cfg : null,
      held: now.cfgWithNegative,
      notch: base.cfgWithNegative,
      change: (value) => {
        page.change('cfg', { cfgWithNegative: value });
      },
    },
  ];
  return rows.flatMap(({ range, held, ...row }) =>
    range === null ? [] : [{ ...row, range, value: heldToRange(range, held) }],
  );
});

const loras = useLoraCatalog(() =>
  info.value?.supports.loras === true ? info.value.id : undefined,
);
const loraLabel = (name: string): string =>
  loras.data.value?.find((entry) => entry.name === name)?.label ?? loraStem(name);

/** The menu of a cell: the model's names as the panel's own menu reads them, only where the profile holds a name the model lists. */
function entriesOf(kind: SamplingKind): MenuEntry[] {
  const offered = (kind === 'sampler' ? info.value?.samplers : info.value?.schedulers) ?? [];
  const kept = values.value[kind];
  return info.value !== undefined &&
    kept !== undefined &&
    offersChoice(offered) &&
    offered.includes(kept)
    ? samplingEntries(info.value, kind)
    : [];
}
const samplers = computed(() => entriesOf('sampler'));
const schedulers = computed(() => entriesOf('scheduler'));

/** The model's own knobs the profile holds: only those it already sets, each on its own control. */
const knobs = computed(() =>
  info.value === undefined
    ? []
    : knobCellsOf(info.value, values.value.params ?? {}).filter(
        ({ knob }) => knob.name in (values.value.params ?? {}),
      ),
);

function setKnob(name: string, value: KnobValue): void {
  page.change('params', { params: { ...values.value.params, [name]: value } });
}

/** A strength to the 0.05 grid it moves on (a drag gives binary fractions). */
const roundStrength = (strength: number): number => Number(strength.toFixed(2));

function setStrength(name: string, strength: number): void {
  page.change('loras', {
    loras: (values.value.loras ?? []).map((lora) =>
      lora.name === name ? { name, strength: roundStrength(strength) } : { ...lora },
    ),
  });
}

function pickEngine(kind: 'sampler' | 'scheduler', value: string | readonly string[] | null): void {
  if (typeof value === 'string') {
    page.change(kind, { [kind]: value });
  }
}

async function apply(): Promise<void> {
  if (await page.save()) {
    composer.selectProfile(props.profileKey);
    emit('applied');
  }
}

async function duplicate(): Promise<void> {
  const key = await composer.duplicateProfile(props.profileKey, page.draft());
  if (key !== null) {
    emit('open', key);
  }
}

async function remove(): Promise<void> {
  // the profile is going: its draft goes with it, and leaving says nothing
  page.drop();
  await composer.deleteProfile(props.profileKey);
  if (!composer.choices.value.some((one) => one.key === props.profileKey)) {
    emit('back');
  }
}

/** The four buttons in their order; the delete is red. */
const actions = (): readonly {
  icon: IconName;
  label: string;
  danger?: boolean;
  run: () => void;
}[] => [
  { icon: 'params-apply', label: w().common.apply, run: () => void apply() },
  { icon: 'duplicate', label: w().common.duplicate, run: () => void duplicate() },
  { icon: 'rename', label: t().profile.rename, run: () => emit('rename') },
  { icon: 'trash', label: w().common.delete, danger: true, run: () => void remove() },
];
</script>

<template>
  <div v-if="info && choice && cells" class="c-profile-page">
    <div class="c-profile-page__actions" role="group" :aria-label="t().profile.actions">
      <c-icon-button
        v-for="act in actions()"
        :key="act.icon"
        class="c-profile-page__action"
        :icon="act.icon"
        :label="act.label"
        filled
        :danger="act.danger === true"
        @click="act.run"
      />
    </div>
    <div class="c-profile-page__values">
      <div v-if="sliders.length > 0" class="c-profile-page__sliders">
        <c-slider
          v-for="slider in sliders"
          :key="slider.key"
          :model-value="slider.value"
          :label="slider.label"
          :unit="slider.unit"
          :min="slider.range.min"
          :max="slider.range.max"
          :step="slider.range.step"
          :default-value="slider.notch"
          :notch="slider.notch"
          @update:model-value="slider.change"
        />
      </div>
      <div
        v-if="samplers.length > 0 || schedulers.length > 0"
        class="c-profile-page__row"
        :class="{ 'c-profile-page__row_wide': samplers.length === 0 || schedulers.length === 0 }"
      >
        <div v-if="samplers.length > 0" class="c-profile-page__cell c-profile-page__cell_own">
          <c-cell-select
            :label="t().sampler"
            :entries="samplers"
            :model-value="values.sampler ?? null"
            @update:model-value="pickEngine('sampler', $event)"
          />
        </div>
        <div
          v-if="schedulers.length > 0"
          class="c-profile-page__cell c-profile-page__cell_own"
          :class="{ 'c-profile-page__cell_next': samplers.length > 0 }"
        >
          <c-cell-select
            :label="t().scheduler"
            align="end"
            :entries="schedulers"
            :model-value="values.scheduler ?? null"
            @update:model-value="pickEngine('scheduler', $event)"
          />
        </div>
      </div>
      <div v-if="knobs.length > 0" class="c-profile-page__sliders">
        <c-knob-cell
          v-for="cell in knobs"
          :key="cell.knob.name"
          :knob="cell.knob"
          :label="cell.label"
          :value="cell.value"
          @set="(value) => setKnob(cell.knob.name, value)"
        />
      </div>
      <div
        v-for="lora in cells.loras ? (values.loras ?? []) : []"
        :key="lora.name"
        class="c-profile-page__row c-profile-page__row_wide"
      >
        <div class="c-profile-page__cell">
          <c-slider
            :model-value="lora.strength"
            :label="loraLabel(lora.name)"
            :min="LORA_STRENGTH.min"
            :max="LORA_STRENGTH.max"
            :step="LORA_STRENGTH.step"
            :default-value="LORA_STRENGTH.start"
            @update:model-value="(value) => setStrength(lora.name, value)"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<style lang="sass" scoped>
// the page's content edges are the list rows': the leading icon's x on the left, the end square's right edge on the right (the menu sets the inset;
// on the sheet it is negative, a square wider than its icon's room). No hairline under the back row: the buttons stand a gap below it
.c-profile-page
  display: flex
  flex-direction: column
  min-width: 0
  margin: 0 var(--menu-end-inset) 0 space(3)

// four filled buttons (`c-icon-button` `filled`, the menu strip's too) sharing the width equally, each the menu's square tall (32 px; the
// sheet's 48 px row token on the phone: the icon buttons read `--row-h`)
.c-profile-page__actions
  --row-h: var(--menu-square)
  display: grid
  grid-template-columns: repeat(4, minmax(0, 1fr))
  gap: space(2)
  padding: space(3) 0 0

.c-profile-page__actions .c-profile-page__action
  width: auto

// the first row's hairline is the one above the values
.c-profile-page__values
  min-width: 0

// the page's sliders stand as one block under the buttons (no hairline between), the next block's hairline below
.c-profile-page__sliders
  display: grid
  gap: space(2)
  padding: space(3) 0
  min-width: 0

// a row of cells in the panel's own column lines; a cell fills its track (the column line runs the row's height) and centres its
// control both ways
.c-profile-page__row
  display: grid
  +cell-tracks
  +hairline(top)

.c-profile-page__row_wide
  grid-template-columns: minmax(0, 1fr)

// one control per cell, as wide as the cell and centred in the row's height; the room to the column line is the cell's, none at the page's edges
.c-profile-page__cell
  display: grid
  grid-template-columns: minmax(0, 1fr)
  align-content: center
  min-width: 0
  padding: space(3) 0

// the first of two cells keeps its distance from the column line, the second from its own side of it
.c-profile-page__cell:not(:last-child)
  padding-right: space(4)

.c-profile-page__cell_next
  position: relative
  padding-left: space(4)
  // the column line is a layer of the cell, not its paint, so the cell's box stays the control's
  &::before
    content: ''
    position: absolute
    top: 0
    bottom: 0
    left: 0
    width: size(hairline)
    background: var(--line)

// a select is a cell of its own (its padding, its hover layer to the track's edges), as in the panel's engine row
.c-profile-page__cell_own.c-profile-page__cell
  padding: 0
</style>
