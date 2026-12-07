<script setup lang="ts">
import { f, w } from '../../../shared/i18n/index.ts';
import { ref } from 'vue';

import { KIND_ICONS, kindName } from '../../../entities/storage/index.ts';
import { CIcon } from '../../../shared/ui/index.ts';

import type { ReadOnlyGroup } from '../../../entities/storage/index.ts';

/**
 * `<c-disk-readonly :group />` — the folded group at the end of the list: the folders the studio only reads (Comfy Desktop's, a root marked read-only), with their count and total on the head, which
 * is one full-width button with a chevron. Open, each folder is a line with its kind's icon, where it lies, its size and a lock; nothing here has a tick and nothing is ever deleted. Not drawn when
 * the studio reads no such folder. The page places it.
 */
const props = defineProps<{ group: ReadOnlyGroup }>();
const open = ref(false);

const words = () => w().web.widgets.cSettingsDisk;

/** A place's name: the root it lies under, then its own folder. */
const nameOf = (place: ReadOnlyGroup['places'][number]): string =>
  place.group === undefined ? place.label : `${place.group} · ${place.label}`;
/** A place's second line: «kind · drive · files». */
const lineOf = (place: ReadOnlyGroup['places'][number]): string =>
  [
    kindName(place.kind),
    place.drive === '' ? undefined : place.drive,
    place.files === null ? undefined : words().files(place.files),
  ]
    .filter((part) => part !== undefined)
    .join(' · ');
</script>

<template>
  <div v-if="props.group.places.length > 0" class="c-disk-readonly" data-testid="disk-readonly">
    <button class="c-disk-readonly__head" type="button" :aria-expanded="open" @click="open = !open">
      <c-icon class="c-disk-readonly__lock" name="lock" />
      <span class="c-disk-readonly__title">{{ words().readOnly }}</span>
      <span class="c-disk-readonly__count">{{ props.group.places.length }}</span>
      <span class="c-disk-readonly__sum">{{ f().gb(props.group.bytes) }}</span>
      <c-icon class="c-disk-readonly__chevron" name="chevron-down" />
    </button>
    <template v-if="open">
      <div v-for="place in props.group.places" :key="place.key" class="c-disk-readonly__row">
        <c-icon class="c-disk-readonly__kind" :name="KIND_ICONS[place.kind]" />
        <span class="c-disk-readonly__main">
          <span class="c-disk-readonly__name">{{ nameOf(place) }}</span>
          <span class="c-disk-readonly__line">{{ lineOf(place) }}</span>
        </span>
        <span class="c-disk-readonly__size">{{
          place.bytes === null ? '' : f().gb(place.bytes)
        }}</span>
        <span class="c-disk-readonly__mark" :title="words().readOnlyHint"
          ><c-icon class="c-disk-readonly__lock" name="lock"
        /></span>
      </div>
    </template>
  </div>
</template>

<style lang="sass" scoped>
.c-disk-readonly__head
  display: flex
  align-items: center
  gap: space(3)
  width: 100%
  text-align: left
  +page-padding
  +hover-layer
  +text(value)

.c-disk-readonly__title
  flex: 1
  min-width: 0

.c-disk-readonly__count,
.c-disk-readonly__sum
  flex: none
  +text(hint)

.c-disk-readonly__mark
  display: inline-flex
  flex: none

.c-disk-readonly__lock,
.c-disk-readonly__kind,
.c-disk-readonly__chevron
  flex: none
  +tone(3, icon)

.c-disk-readonly__chevron
  +transition(transform)

.c-disk-readonly__head[aria-expanded='false'] .c-disk-readonly__chevron
  transform: rotate(-90deg)

.c-disk-readonly__row
  display: flex
  align-items: center
  gap: space(3)
  +page-padding

.c-disk-readonly__main
  display: flex
  flex: 1
  flex-direction: column
  min-width: 0

.c-disk-readonly__name
  +text(value, 3)
  +truncate

.c-disk-readonly__line
  +text(hint)
  +truncate

.c-disk-readonly__size
  flex: none
  +text(value, 3)
  font-variant-numeric: tabular-nums
</style>
