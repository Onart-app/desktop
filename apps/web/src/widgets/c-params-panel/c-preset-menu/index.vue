<script setup lang="ts">
import { useQueryClient } from '@tanstack/vue-query';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { changedBuiltinNegatives } from '@onart/contracts';

import { useScopeAnonymous } from '../../../entities/project/index.ts';
import {
  chipFollowFlips,
  errorToast,
  presetDeleteFlips,
  presetRenameFlips,
  presetSaveFlips,
  presetUpdateFlips,
  useDraftStore,
  quiet,
  usePresetScope,
} from '../../../features/compose/index.ts';
import { useStudioApi } from '../../../shared/api/index.ts';
import { presetName, recordAct } from '../../../shared/lib/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { CIconButton, CMenu, showToast } from '../../../shared/ui/index.ts';
import { itemIdOf, presetMenuEntries, ROW, sessionSaveReason, wordOf } from './entries.ts';
import { duplicateHolder, isBuiltinRefusal } from './preset-refusal.ts';

import type { TriggerFolder } from '../../../features/compose/index.ts';
import type { PresetMenuView } from './entries.ts';
import type { Preset, PresetId, PresetKind } from '@onart/contracts';
const t = () => w().web.widgets.cParamsPanel;

/** The toast or history row of an act on a saved text of `kind`. */
const said = (
  act: 'saved' | 'renamed' | 'updated' | 'deleted',
  kind: PresetKind,
  name: string,
): string => t().presets[act]({ noun: t().presets.toastNoun[kind], name });

/** How long a saved row keeps flashing: the animation runs twice, 700 ms each. */
const PULSE_MS = 1500;

/**
 * The saved texts' button (`prompt-library`) of a text field's head and the menu behind it (it replaces the row of saved-prompt chips of
 * 3.5 / 3.43): `kind` `prompt` for the prompt, `negative` for the negative presets. The bookmark is drawn in every state, an
 * empty field included; a press opens one `c-menu` (action rows, a bottom sheet on the phone). Its rows: «Зберегти промт»
 * [Ctrl+S] (disabled over an empty field; it keeps the menu open, and the new row's name is typed in place, the automatic name
 * selected — Enter keeps the typed one, Esc the automatic one), a row per chosen LoRA with trigger words (`folders`, the
 * prompt's only; a press drills into its words, `insert-text` puts one in at the caret), then the saved texts (icon `prompt-insert`): a press
 * inserts (`insert`), the row's `c-tooltip` is its text. A right click, a long press, the trailing «⋯» (hover or focus) or → turn
 * the menu into that item's own actions — «Вставити», «Замінити» (`insert` with `replace`), «Зберегти сюди» (the field's text
 * goes into the item, the toast has «Скасувати»), «Перейменувати» [F2], «Видалити» [Del] with «Скасувати» (the text
 * comes back at its old place) — under a back row (`back` icon); F2 and Del work on a row too, a built-in negative's included. The negative's list ends with «Повернути вбудовані» (shown only while a built-in one is changed or deleted), which writes the seven originals back.
 * The prompt's menu has a «Стиль» folder that opens the saved styles in place (a press chooses: `choose`, the chip of
 * `c-prompt-fields`; «Зберегти стиль» saves the prompt field's text); in a project every kind's save row has a twin «… у колекції», and the
 * project's own rows come first, a divider before the global ones; `openStyles()` opens the menu on the styles. `kind` is the bookmark's own.
 * The folders (styles, LoRAs) are the menu's own (`children`); an item's actions are the one view this component swaps in, Esc steps up from
 * it and closes the menu at the list; a press on a toast (its «Скасувати») does not close it. `save()` is Ctrl+S: it stores the field at once without opening the
 * menu and says so in a toast («Скасувати» deletes it); a text that is already saved is named instead.
 */
const props = withDefaults(
  defineProps<{ kind: PresetKind; folders?: readonly TriggerFolder[] }>(),
  {
    folders: () => [],
  },
);

const emit = defineEmits<{
  /** A saved text was chosen: put it into the field (`replace`: over everything). */
  insert: [preset: Preset, replace: boolean];
  /** A style was chosen: it becomes the chip beside the bookmark. */
  choose: [preset: Preset];
  /** A trigger word was chosen: put it into the field at the caret. */
  'insert-text': [text: string];
}>();

const { orpc, client } = useStudioApi();
const queryClient = useQueryClient();
const draft = useDraftStore();
const inSession = useScopeAnonymous();
const place = usePresetScope();
const presets = place.list(() => props.kind);
/** The saved styles: the prompt's menu only (another bookmark asks for its own list again, which the cache already holds). */
const styles = place.list(() => (props.kind === 'prompt' ? 'style' : props.kind));
const button = ref<InstanceType<typeof CIconButton> | null>(null);
const menu = ref<InstanceType<typeof CMenu> | null>(null);
const anchor = ref<HTMLElement | null>(null);
const open = ref(false);
const view = ref<PresetMenuView>({ kind: 'root' });
const renamingId = ref<PresetId | null>(null);
const pulsingId = ref<PresetId | null>(null);
/** The name just typed for a row, shown until the studio's list has it (no flicker back to the old one). */
const typedNames = ref<ReadonlyMap<PresetId, string>>(new Map());
let pulseTimer = 0;

/** The field the list's texts are saved from and go into: the negative's own, else the prompt (a style is written there and kept apart once chosen). */
const text = computed(() => (props.kind === 'negative' ? draft.negative : draft.prompt));
const fieldText = computed(() => text.value.trim());
/** The list with the names typed so far laid over it. */
const named = (list: readonly Preset[] | undefined): Preset[] =>
  (list ?? []).map((one) => {
    const name = typedNames.value.get(one.id);
    return name === undefined ? one : { ...one, name };
  });
const savedPresets = computed(() => named(presets.data.value));
const savedStyles = computed(() => (props.kind === 'prompt' ? named(styles.data.value) : []));
const entries = computed(() =>
  presetMenuEntries({
    host: props.kind,
    inProject: place.projectId.value !== undefined,
    view: view.value,
    presets: savedPresets.value,
    styles: savedStyles.value,
    folders: props.folders,
    fieldText: fieldText.value,
    inSession: inSession.value,
    renamingId: renamingId.value,
    pulsingId: pulsingId.value,
    // a list still on its way is not a list with the originals gone
    builtinChanged:
      props.kind === 'negative' &&
      presets.data.value !== undefined &&
      changedBuiltinNegatives(savedPresets.value).length > 0,
  }),
);
/** The menu shows its list (no item's actions): Esc then closes it, or steps out of an open folder. */
const atRoot = computed(() => view.value.kind === 'root');
const label = computed(() =>
  props.kind === 'prompt' ? t().presets.label.prompt : t().presets.label.negative,
);

onMounted(() => {
  anchor.value = button.value?.$el as HTMLElement | null;
});
onBeforeUnmount(() => {
  clearTimeout(pulseTimer);
});

// a menu that is closed starts at the list next time
watch(open, (isOpen) => {
  if (!isOpen) {
    view.value = { kind: 'root' };
    renamingId.value = null;
  }
});

/** Shows `next` and puts the focus on the row `value` (the first usable one when it is gone). */
async function show(next: PresetMenuView, value?: string): Promise<void> {
  view.value = next;
  await nextTick();
  if (value === undefined) {
    menu.value?.focusInitial();
  } else {
    menu.value?.focusRow(value);
  }
}

async function refresh(): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: orpc.presets.key() });
}

/** What the flips of this menu's history rows need. */
const io = { client, refresh };

function pulse(id: PresetId): void {
  pulsingId.value = id;
  clearTimeout(pulseTimer);
  pulseTimer = window.setTimeout(() => {
    pulsingId.value = null;
  }, PULSE_MS);
}

/** The name of the saved text `id` of this kind, for a toast. */
const nameOf = (id: PresetId): string => presetOf(id)?.name ?? '';

/**
 * Stores the field's text under its automatic name, as a text of the project (`inProject`) or a global one. Resolves the
 * saved preset and whether the text was new; null when the field is empty or the studio refused (the toast has said why).
 */
async function store(
  kind: PresetKind,
  inProject = false,
): Promise<{ preset: Preset; duplicate: boolean } | null> {
  if (fieldText.value === '') {
    return null;
  }
  const projectId = inProject ? place.projectId.value : undefined;
  try {
    const saved = await client.presets.save({
      kind,
      ...(projectId === undefined ? {} : { projectId }),
      text: text.value,
      fallback: t().presets.fallback[kind],
    });
    await refresh();
    return { preset: saved.preset, duplicate: saved.duplicate };
  } catch (error) {
    showToast(errorToast(error, w().web.entities.workspace.look.notSaved));
    return null;
  }
}

/** Ctrl+S: stores the field at once, the menu stays shut; the toast names the row, «Скасувати» takes it away again. */
async function save(): Promise<void> {
  if (inSession.value) {
    showToast({ text: sessionSaveReason() });
    return;
  }
  const saved = await store(props.kind);
  if (saved === null) {
    return;
  }
  if (saved.duplicate) {
    showToast({ text: t().presets.duplicate(presetName(saved.preset)) });
    return;
  }
  const { preset } = saved;
  showToast({
    text: said('saved', preset.kind, presetName(preset)),
    mark: 'preset' as const,
    ...presetSaveFlips(io, preset),
  });
}

/** The menu's «Зберегти промт» («… у колекції»): the new row appears with its automatic name selected; a copy only flashes its holder. */
async function saveFromMenu(kind: PresetKind, inProject: boolean): Promise<void> {
  const saved = await store(kind, inProject);
  if (saved === null) {
    return;
  }
  await nextTick();
  if (saved.duplicate) {
    pulse(saved.preset.id);
    menu.value?.focusRow(`${ROW.item}${saved.preset.id}`);
    return;
  }
  recordAct({
    label: said('saved', kind, presetName(saved.preset)),
    mark: 'prompt',
    ...presetSaveFlips(io, saved.preset),
  });
  renamingId.value = saved.preset.id;
}

async function rename(id: PresetId, name: string): Promise<void> {
  const was = presetOf(id);
  typedNames.value = new Map(typedNames.value).set(id, name);
  try {
    await client.presets.rename({ id, name });
    await refresh();
    if (was !== undefined && was.name !== name) {
      recordAct({
        label: said('renamed', was.kind, name),
        mark: 'prompt',
        ...presetRenameFlips(io, was),
      });
    }
  } catch (error) {
    showToast(errorToast(error, t().presets.notRenamed));
  } finally {
    const next = new Map(typedNames.value);
    next.delete(id);
    typedNames.value = next;
  }
}

/** The row's name was typed and confirmed. */
function onRename(value: string, name: string): void {
  const id = itemIdOf(value);
  if (id !== null) {
    void rename(id, name);
  }
}

/** The name field of a row ended: the focus goes back to the row. */
async function onRenameEnd(value: string): Promise<void> {
  renamingId.value = null;
  await nextTick();
  menu.value?.focusRow(value);
}

/** The style chip as the update's row moves it: a programmatic write, not a row of the panel's history of its own. */
const chip = {
  read: () => draft.style,
  write: (text: string) => {
    quiet(() => {
      draft.style = text;
    });
  },
};

/** Writes `next` into a saved text; the name stays. Returns the refusal's holder id on a copy, true on success. */
async function write(preset: Preset, next: string, failure: string): Promise<boolean | PresetId> {
  try {
    await client.presets.update({ id: preset.id, text: next });
    await refresh();
    return true;
  } catch (error) {
    const holder = duplicateHolder(error);
    if (holder === null) {
      showToast(
        isBuiltinRefusal(error) ? { text: t().presets.builtinKept } : errorToast(error, failure),
      );
      return false;
    }
    return holder;
  }
}

/**
 * «Зберегти промт» of an item's actions: the field's whole text goes into the item, its name stays; the list
 * comes back with the row flashing, and the toast's «Скасувати» writes the old text back — or says why it cannot when another
 * item took that text meanwhile. A copy of another item's text flashes that holder and toasts nothing, as a second save does.
 */
async function update(preset: Preset): Promise<void> {
  const next = fieldText.value;
  if (next === '' || next === preset.text) {
    return;
  }
  // the chosen style's chip follows its text; a chip with another text stays as it is
  const follows = preset.kind === 'style' && draft.style.trim() === preset.text.trim();
  const done = await write(preset, next, w().web.entities.workspace.look.notSaved);
  if (done !== true) {
    if (done !== false) {
      await show({ kind: 'root' }, `${ROW.item}${done}`);
      pulse(done);
    }
    return;
  }
  await show({ kind: 'root' }, `${ROW.item}${preset.id}`);
  pulse(preset.id);
  const flips = presetUpdateFlips(io, preset, (error) => {
    const holder = duplicateHolder(error);
    return holder === null ? null : t().presets.notRestored(nameOf(holder));
  });
  if (follows) {
    chip.write(next);
  }
  showToast({
    text: said('updated', preset.kind, presetName(preset)),
    mark: 'preset' as const,
    ...(follows ? chipFollowFlips(flips, chip, preset.text, next) : flips),
  });
}

/**
 * Deletes a saved text. The focus goes to the next row (the previous one for the last), so Del can be pressed again;
 * «Скасувати» puts the text back at the place it had (a new id, one `presets.save` with its `index`).
 */
async function remove(preset: Preset): Promise<void> {
  // a text's place in its own list (the project's, or the global one): the undo saves it back there
  const order = (preset.kind === 'style' ? savedStyles : savedPresets).value
    .filter((one) => one.projectId === preset.projectId)
    .map((one) => one.id);
  const at = order.indexOf(preset.id);
  const neighbour = order[at + 1] ?? order[at - 1];
  try {
    await client.presets.delete({ id: preset.id });
    await refresh();
  } catch (error) {
    showToast(errorToast(error, t().presets.notDeleted));
    return;
  }
  if (open.value) {
    await show({ kind: 'root' }, neighbour === undefined ? ROW.save : `${ROW.item}${neighbour}`);
  }
  showToast({
    text: said('deleted', preset.kind, presetName(preset)),
    mark: 'preset' as const,
    ...presetDeleteFlips(io, preset, at),
  });
}

/** «Повернути вбудовані»: the studio writes the seven original negatives back; the toast says how many. */
async function restoreBuiltin(): Promise<void> {
  try {
    const { restored } = await client.presets.restoreBuiltin();
    await refresh();
    showToast({ text: t().presets.builtinRestored(restored.length) });
  } catch (error) {
    showToast(errorToast(error, t().presets.notBuiltinRestored));
  }
}

/** Starts typing the name of a row, in the list. */
async function startRename(preset: Preset): Promise<void> {
  view.value = { kind: 'root' };
  await nextTick();
  renamingId.value = preset.id;
}

const presetOf = (id: PresetId): Preset | undefined =>
  [...savedPresets.value, ...savedStyles.value].find((one) => one.id === id);

/** A row of the open item's own actions was picked. */
function onItemRow(value: string, id: PresetId): void {
  const preset = presetOf(id);
  if (preset === undefined) {
    return;
  }
  if (value === 'insert' || value === 'replace') {
    emit('insert', preset, value === 'replace');
  } else if (value === 'choose') {
    emit('choose', preset);
  } else if (value === 'update') {
    void update(preset);
  } else if (value === 'rename') {
    void startRename(preset);
  } else if (value === 'delete') {
    void remove(preset);
  }
}

/** A trigger word of a LoRA folder was picked: it goes in at the caret. */
function onWordRow(value: string): void {
  const word = wordOf(value);
  const text =
    word === null
      ? undefined
      : props.folders.find((one) => one.name === word.folder)?.words[word.index];
  if (text !== undefined) {
    emit('insert-text', text);
  }
}

/** The kind a save row saves as: the styles folder's rows are the styles', the others the bookmark's own. */
const SAVE_ROWS: Readonly<Record<string, readonly [kind: 'own' | 'style', inProject: boolean]>> = {
  [ROW.save]: ['own', false],
  [ROW.saveProject]: ['own', true],
  [ROW.saveStyle]: ['style', false],
  [ROW.saveStyleProject]: ['style', true],
};

/** A row of the list (or of a folder in it) was picked: save, a trigger word, or a saved text (it goes in; a style is chosen). */
function onListRow(value: string): void {
  const id = itemIdOf(value);
  const picked = id === null ? undefined : presetOf(id);
  const save = SAVE_ROWS[value];
  if (value === ROW.restore) {
    void restoreBuiltin();
  } else if (save !== undefined) {
    void saveFromMenu(save[0] === 'style' ? 'style' : props.kind, save[1]);
  } else if (picked?.kind === 'style') {
    emit('choose', picked);
  } else if (picked !== undefined) {
    emit('insert', picked, false);
  } else {
    onWordRow(value);
  }
}

/** A row was picked, whichever view the menu shows. */
function onAction(value: string): void {
  const current = view.value;
  if (current.kind === 'item') {
    if (value === ROW.back) {
      void show({ kind: 'root' }, `${ROW.item}${current.id}`);
    } else {
      onItemRow(value, current.id);
    }
  } else {
    onListRow(value);
  }
}

/** A saved row asked for its own actions (right click, long press, «⋯»); one menu shows them whoever asked. */
function onAsk(value: string): void {
  const id = itemIdOf(value);
  if (id !== null) {
    void show({ kind: 'item', id });
  }
}

/** F2 and Del on a saved row (the table's `generate.chip-rename` and `generate.chip-remove`), → into its actions, ← back out of a view. */
function onRowKey(key: string, value: string): void {
  const id = itemIdOf(value);
  const preset = id === null ? undefined : presetOf(id);
  if (key === 'left') {
    if (!atRoot.value) {
      onAction(ROW.back);
    }
  } else if (preset === undefined) {
    return;
  } else if (key === 'generate.chip-rename') {
    void startRename(preset);
  } else if (key === 'generate.chip-remove') {
    void remove(preset);
  } else if (key === 'right') {
    void show({ kind: 'item', id: preset.id });
  }
}

function toggle(): void {
  open.value = !open.value;
}

/** The chip beside the bookmark was pressed: the menu opens on the styles, to choose another one. */
async function openStyles(): Promise<void> {
  view.value = { kind: 'root' };
  open.value = true;
  await nextTick();
  menu.value?.enterFolder(ROW.styles);
}

defineExpose({ save, openStyles });
</script>

<template>
  <span class="c-preset-menu">
    <c-icon-button
      ref="button"
      icon="prompt-library"
      :label="label"
      aria-haspopup="menu"
      :aria-expanded="open"
      @click="toggle"
    />
    <c-menu
      ref="menu"
      v-model:open="open"
      mode="action"
      :anchor="anchor"
      align="end"
      :entries="entries"
      :step-back="!atRoot"
      keep=".c-toast"
      @back="onAction(ROW.back)"
      @action="onAction"
      @ask="onAsk"
      @rowkey="onRowKey"
      @rename="onRename"
      @rename-end="(value) => void onRenameEnd(value)"
    />
  </span>
</template>

<style lang="sass" scoped>
.c-preset-menu
  display: inline-flex
</style>
