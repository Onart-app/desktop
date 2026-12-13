<script setup lang="ts">
import { ref } from 'vue';

import { PHONE_QUERY, useMediaQuery } from '../../lib/index.ts';
import CBookCover from '../c-book-cover/index.vue';

/**
 * `<c-book><template #cover>…</template> … </c-book>` — the open book of a window, the inside of a `c-modal-box size="book"`: the left page is the cover (the `cover` slot; by default
 * `c-book-cover`, the studio's wallpapers turning behind the white Onart O); the right page is a column that fills the window's height. The phone folds the book to the right page
 * alone: the cover is not drawn there, so its wallpapers are not loaded. A window lays the right page in one of two ways: its own children in the default slot (the first-run window
 * brings its scroll and foot), or the page's parts in the slots `head` (the title, fixed), `body` (what scrolls between head and foot, never growing the window) and `foot` (the buttons,
 * a row that wraps on the phone); the book gives them the window's one left line, 32 (16 on the phone). The right page's element is exposed as `page` (the toasts of the first-run
 * window stand on it).
 */
const page = ref<HTMLElement | null>(null);
const phone = useMediaQuery(PHONE_QUERY);

defineExpose({ page });
</script>

<template>
  <div class="c-book">
    <div v-if="!phone" class="c-book__cover" aria-hidden="true">
      <slot name="cover"><c-book-cover /></slot>
    </div>
    <div ref="page" class="c-book__page">
      <header v-if="$slots.head" class="c-book__head"><slot name="head" /></header>
      <div v-if="$slots.body" class="c-book__body"><slot name="body" /></div>
      <footer v-if="$slots.foot" class="c-book__foot"><slot name="foot" /></footer>
      <slot />
    </div>
  </div>
</template>

<style lang="sass" scoped>
// the book: the left page the cover's, the right page the window's content
.c-book
  display: flex
  flex: 1
  min-height: 0

// the left page: the cover fills it (it keeps the dark look in either theme)
.c-book__cover
  display: flex
  flex: none
  width: size(about-w)

// the right page: what the window holds scrolls under a still foot, so the way on never leaves the window
.c-book__page
  display: flex
  flex: 1
  flex-direction: column
  min-width: 0
  min-height: 0

// the head: 24 under it; the window's one left line is 32 (16 on a phone)
.c-book__head
  flex: none
  padding: space(8) space(8) 0
  margin-bottom: space(6)
  +phone
    padding: space(4) space(4) 0

// the body: a basis of nothing, so it never grows the window; it fills the page between head and foot and scrolls past it; the right edge is the foot's, whether or not it scrolls
.c-book__body
  flex: 1 1 0
  min-height: 0
  overflow-y: auto
  padding-left: space(8)
  +scroll-gutter(space(8))
  +phone
    padding-left: space(4)
    +scroll-gutter(space(4))

.c-book__foot
  +book-foot
</style>
