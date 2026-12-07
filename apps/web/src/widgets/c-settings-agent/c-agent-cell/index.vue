<script setup lang="ts">
/**
 * `<c-agent-cell caption="Порт" :value="9243" />` — a static cell of the «Агент» section on another device: a small label over a value
 * that can be selected (the port as a fact, where there are no controls). The parent places it.
 */
defineProps<{
  caption: string;
  value: string | number;
}>();
</script>

<template>
  <div class="c-agent-cell">
    <span class="c-agent-cell__caption">{{ caption }}</span>
    <span class="c-agent-cell__value" data-testid="agent-cell-value">{{ value }}</span>
  </div>
</template>

<style lang="sass" scoped>
.c-agent-cell
  +cell
  user-select: text
  +still

.c-agent-cell__caption
  +cell(label)

.c-agent-cell__value
  +cell(value)
</style>
