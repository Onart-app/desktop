<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed } from 'vue';

import { useModelFilesOf } from '../../../entities/model-files/index.ts';
import { CDeleteAsks, useModelDelete } from '../../../features/model-delete/index.ts';
import { CHubFiles, CHubSection, CSettingsGate } from '../../../shared/ui/index.ts';
import { useModelsView } from '../use-models-view.ts';

import type { FileRow, RoleGroup } from '../../../entities/model-files/index.ts';
import type { HubFileRow } from '../../../shared/ui/index.ts';

/**
 * `<c-diffusion-files :id="id" />` — «Файли» on a catalog model's page: one title, a group per role (the role's name as a head, «Модель», «Кодувальник тексту», «VAE»), and in it a row for
 * every variant the manifest lists, here or not, in the manifest's order, so a pick moves nothing. The row is the choice: a press picks that variant (one `settings.set`, loads and
 * downloads nothing) and the chosen one stands white with dark words. What is here reads at the bright ink, what is not at the tertiary one; the crown stands on the file the studio would pick
 * for this PC whatever is stored. The fit bar, the variant's word, the crown, the file's name
 * (its path on hover; after it the hand of a file he placed and the link with the count of the other models that need it), the size or the state's word («у черзі», «42%», «не вдалося», «пошкоджено») and the trailing slot: the folder-eye «Показати в теці» (the PC) and the trash «Видалити» of a file that is here
 * in a root the studio writes (disabled with «Іде генерація» while a job needs the model or with «Завантажується» while that file downloads; one of his own has it too: it goes to the Recycle Bin; a shared one asks once, naming the models),
 * the download of one that is not here (a retry after a failure), the × that
 * stops that file alone, the `copy` icon for a damaged copy's path. A file a card cannot run is marked and never picked. On a device that is not this PC the rows lose the folder-eye and
 * «Видалити» follows the door of «Моделі». A refused pick and an accepted one («Діє з наступної задачі») are toasts. Test ids: `diffusion-files` (the block), `diffusion-card-files` and its rows' own
 * (`c-hub-files`), `diffusion-files-role-<role>` (a group), `diffusion-files-refusal`. A file's «Видалити» is disabled only by a job that uses the model or by that file's own download.
 */
const t = () => w().web.widgets.cSettingsModels;
const props = defineProps<{ id: string }>();

const files = useModelFilesOf(() => [props.id]);
const { view, readOnly, door, pc, actions, variants } = useModelsView(() => files.data.value);
const group = computed(() => view.value?.groups.find((one) => one.id === props.id));
const deletion = useModelDelete();

const failed = computed(() => files.isError.value && files.data.value === undefined);

/** The word of a file with no variants: what it is. */
const kindWord = (row: FileRow): string => (row.name.split('.').pop() ?? '').toUpperCase();

/** The trailing slot of a row, by the state the file is in (one case per state). */
function trailing(
  row: FileRow,
): Pick<
  HubFileRow,
  'action' | 'label' | 'placed' | 'usedBy' | 'reveal' | 'remove' | 'copy' | 'refused'
> {
  if (row.kind === 'present') {
    // a file that is here shows in its folder (the PC) and goes through «Видалити» whoever placed it (his own to the Recycle Bin); a
    // shared one names the models that need it; a file in a read-only root has neither
    return {
      action: 'installed',
      label: '',
      ...(row.local ? { placed: true } : {}),
      ...(row.usedBy === undefined ? {} : { usedBy: row.usedBy }),
      ...(row.place !== null && pc ? { reveal: true } : {}),
      ...(row.place === null
        ? {}
        : {
            remove: {
              blocked:
                door.value.reason ??
                deletion.block.file(props.id, row.key, row.variant?.chosen ?? true),
            },
          }),
    };
  }
  const refused = door.value.reason;
  switch (row.kind) {
    case 'queued':
    case 'downloading':
      return { action: 'cancel', label: w().common.stopDownload, refused };
    case 'damaged':
      return { action: null, label: '', copy: pc && row.copyPath !== null };
    default:
      return row.downloadable && row.variant?.unsupported !== true
        ? {
            action: 'download',
            label: w().common.withSize(
              row.kind === 'failed' ? w().common.retry : w().common.download,
              row.size,
            ),
            refused,
          }
        : { action: null, label: '' };
  }
}

/** One row of the kit's list from a file of a role. */
function hubRowOf(row: FileRow, role: RoleGroup): HubFileRow {
  const { variant } = row;
  return {
    path: row.key,
    name: row.name,
    title: row.title,
    variant: variant?.label ?? kindWord(row),
    chosen: variant?.chosen ?? true,
    pickable: !readOnly.value && role.choosable && variant?.unsupported !== true,
    dim: !row.present,
    recommended: variant?.recommended ?? false,
    ...(variant?.unsupported === true ? { flag: t().cardTooOld } : {}),
    fit: variant?.fit ?? 'unknown',
    word: row.word,
    hint: row.word === null ? undefined : row.title,
    // the size gives its place to a state word
    size: row.word === null ? row.size : '',
    ...trailing(row),
  };
}

const roles = computed(() =>
  (group.value?.roles ?? []).map((role) => ({
    role,
    rows: role.rows.map((row) => hubRowOf(row, role)),
  })),
);

const rowFor = (key: string): FileRow | undefined =>
  group.value?.roles.flatMap((role) => role.rows).find((row) => row.key === key);

/** A press on a row picks its variant. */
function pick(role: RoleGroup, key: string): void {
  const row = rowFor(key);
  if (row?.ref.variant !== undefined) {
    void variants.setVariant(props.id, role.role, row.ref.variant, row.present);
  }
}

const download = (key: string): void => {
  const row = rowFor(key);
  if (row !== undefined) {
    void actions.download([row.ref]);
  }
};
const stop = (key: string): void => {
  const row = rowFor(key);
  if (row !== undefined) {
    void actions.stopFile(row.ref);
  }
};
const copy = (key: string): void => {
  const path = rowFor(key)?.copyPath ?? null;
  if (path !== null) {
    void actions.copyPath(path);
  }
};
/** «Видалити» in a row: that one file goes to the holding folder, or the Recycle Bin when he placed it; a shared file asks first. */
const remove = (key: string): void => {
  const row = rowFor(key);
  const place = row?.place ?? null;
  if (row !== undefined && place !== null) {
    void deletion.removeFile(props.id, place.root, place.path, row.usedBy);
  }
};
/** «Показати в теці» in a row: Explorer opens with that file selected. */
const reveal = (key: string): void => {
  const place = rowFor(key)?.place ?? null;
  if (place !== null) {
    void deletion.reveal({ kind: 'diffusion', model: props.id, ...place });
  }
};
</script>

<template>
  <c-settings-gate
    :pending="files.isPending.value"
    :failed="failed"
    :pending-text="t().filesChecking"
  >
    <div v-if="group !== undefined" class="c-diffusion-files" data-testid="diffusion-files">
      <p
        v-if="actions.refusal.value !== null"
        class="c-diffusion-files__refusal"
        role="alert"
        data-testid="diffusion-files-refusal"
      >
        {{ actions.refusal.value.join(', ') }}
      </p>
      <c-hub-section :title="t().files" :divider="false">
        <div class="c-diffusion-files__roles">
          <div
            v-for="{ role, rows } in roles"
            :key="role.role"
            class="c-diffusion-files__role"
            :data-testid="`diffusion-files-role-${role.role}`"
          >
            <div class="c-diffusion-files__head">
              <h5 class="c-diffusion-files__name">{{ role.name }}</h5>
            </div>
            <c-hub-files
              class="c-diffusion-files__list"
              test-prefix="diffusion-card"
              :files="rows"
              @pick="(key) => pick(role, key)"
              @download="download"
              @cancel="stop"
              @copy="copy"
              @remove="remove"
              @reveal="reveal"
            />
          </div>
        </div>
      </c-hub-section>
      <c-delete-asks :asks="deletion" />
    </div>
  </c-settings-gate>
</template>

<style lang="sass" scoped>
.c-diffusion-files__refusal
  margin: 0
  +page-padding
  padding-bottom: 0
  +text(hint)
  +tone(2)

// one grid for the block, the groups and their lists subgrids of it: the variant words, the names and the sizes line up across the roles
.c-diffusion-files__roles
  display: grid
  grid-template-columns: auto auto minmax(0, 1fr) auto auto

.c-diffusion-files__role
  display: grid
  grid-column: 1 / -1
  grid-template-columns: subgrid

.c-diffusion-files__role .c-diffusion-files__list
  grid-column: 1 / -1
  grid-template-columns: subgrid

// a role's head: its name at the left, on the row grid's inset
.c-diffusion-files__head
  grid-column: 1 / -1
  display: flex
  align-items: center
  padding: space(2) 0 0
  +page-padding-start
  +text(label, 3)

.c-diffusion-files__name
  margin: 0
  +text(label, 3)
</style>
