<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import CFacts from '../c-facts/index.vue';
import CHubWord from '../c-hub-word/index.vue';
import CIcon from '../icons/c-icon/index.vue';

import type { LicenseFact, ReleaseFact } from '../../lib/index.ts';

/**
 * `<c-hub-facts test-prefix="lora" :parts="…" :marks="1" :release="{ text: '3 жовт. 2026', hint: '…' }" :license="{ word: 'Комерційна', hint: '…', href: '…' }" />` — a hub card's facts line:
 * the release date first, with its own icon and the full date on hover (when the card has one), then the facts (the first `marks` in the secondary tone: «Правка», «18+», «рекомендована») and the licence —
 * after a thin hairline, its icon and what it allows in one word (the tooltip says what that means and the licence's own code), and, when the repo gives the licence's page, «Читати» opening it. The facts wrap to the next line instead of running out of the section; in a narrow section (`panel-narrow`) the licence
 * goes under them, with no hairline to hang at the line's end. The card places it. Test ids: `<test-prefix>-detail-facts`, `-license` (the word) and `-license-read`.
 */
withDefaults(
  defineProps<{
    testPrefix: string;
    parts: readonly string[];
    marks?: number;
    /** When the model came out; left out, the line starts with the facts. */
    release?: ReleaseFact | undefined;
    /** The licence; null when the repo names none. */
    license: LicenseFact | null;
  }>(),
  { marks: 0, release: undefined },
);
</script>

<template>
  <div class="c-hub-facts">
    <span
      v-if="release !== undefined"
      class="c-hub-facts__release"
      :data-testid="`${testPrefix}-release`"
    >
      <c-icon class="c-hub-facts__icon" name="released" />
      <c-hub-word :word="release.text" :hint="release.hint" />
    </span>
    <span
      v-if="release !== undefined && parts.length > 0"
      class="c-hub-facts__rule"
      aria-hidden="true"
    />
    <c-facts
      wrap
      :parts="parts"
      :marks="marks"
      :keep="2"
      :data-testid="`${testPrefix}-detail-facts`"
    />
    <template v-if="license !== null">
      <span class="c-hub-facts__rule" aria-hidden="true" />
      <span class="c-hub-facts__license" :data-testid="`${testPrefix}-license`">
        <c-icon class="c-hub-facts__icon" name="license" />
        <c-hub-word :word="license.word" :hint="license.hint" />
      </span>
      <a
        v-if="license.href !== null"
        class="c-hub-facts__read"
        :href="license.href"
        target="_blank"
        rel="noopener noreferrer"
        :data-testid="`${testPrefix}-license-read`"
        >{{ w().web.shared.lib.hubWords.readLicense }}</a
      >
    </template>
  </div>
</template>

<style lang="sass" scoped>
.c-hub-facts
  display: flex
  align-items: center
  gap: space(2)
  min-width: 0
  padding: space(3) space(4)
  +text(label, 3)

.c-hub-facts__rule
  +divider-vertical

// the date leads the line: its icon, then the words, never cut or wrapped
.c-hub-facts__release
  display: inline-flex
  flex: none
  align-items: center
  align-self: flex-start
  gap: space(1)
  white-space: nowrap

.c-hub-facts__icon
  flex: none
  width: size(icon-sm)
  height: size(icon-sm)

.c-hub-facts__license
  display: inline-flex
  flex: none
  align-items: center
  gap: space(1)
  white-space: nowrap

// «Читати»: a plain link in the secondary tone, the primary one under the pointer
.c-hub-facts__read
  flex: none
  white-space: nowrap
  +tone(2)
  +can-hover
    &:hover
      +tone(1)

// a narrow section (a phone): the licence under the facts, the hairline between them has nothing to divide
+container-below(panel, panel-narrow)
  .c-hub-facts
    flex-direction: column
    align-items: flex-start
    gap: space(0.5)
  .c-hub-facts__rule
    display: none
</style>
