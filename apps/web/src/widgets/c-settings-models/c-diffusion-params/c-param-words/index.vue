<script setup lang="ts">
import { paramWord } from '../../../../entities/diffusion/index.ts';

import type { ParamRows } from '../../../../entities/diffusion/index.ts';

/**
 * `<c-param-words :rows="rows" />` — the «Параметри» tab on a device that is not this PC: the values as words, term and definition, no control. «CFG», the
 * sampler and the scheduler, then per profile «Ескіз — Кроки», «Ескіз — Розмір»… Test ids: `diffusion-param-<key>`. `c-diffusion-params` places it.
 */
defineProps<{ rows: ParamRows }>();
</script>

<template>
  <dl class="c-param-words">
    <div class="c-param-words__word">
      <dt class="c-param-words__term">{{ rows.cfg.label }}</dt>
      <dd data-testid="diffusion-param-cfg">
        {{ paramWord(rows.cfg.value) }}
      </dd>
    </div>
    <div v-for="one in rows.choices" :key="one.key" class="c-param-words__word">
      <dt class="c-param-words__term">{{ one.label }}</dt>
      <dd :data-testid="`diffusion-param-${one.key}`">
        {{ one.value }}
      </dd>
    </div>
    <template v-for="profile in rows.profiles" :key="profile.name">
      <div
        v-for="one in profile.longSide === null
          ? [profile.steps]
          : [profile.steps, profile.longSide]"
        :key="one.key"
        class="c-param-words__word"
      >
        <dt class="c-param-words__term">{{ profile.label }} — {{ one.label }}</dt>
        <dd :data-testid="`diffusion-param-${one.key}`">
          {{ paramWord(one.value) }}
        </dd>
      </div>
    </template>
  </dl>
</template>

<style lang="sass" scoped>
.c-param-words
  display: flex
  flex-direction: column

.c-param-words__word
  display: flex
  justify-content: space-between
  min-height: size(control-sm)
  align-items: center
  +text(value)

.c-param-words__term
  +tone(2)
</style>
