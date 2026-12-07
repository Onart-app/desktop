<script setup lang="ts">
import { computed, ref } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { CColorTile, CDivider, CIconButton } from '../../../shared/ui/index.ts';
import { workspaceMark } from '../look.ts';
import { useWorkspaces } from '../queries.ts';
import CWorkspaceMenu from '../c-workspace-menu/index.vue';
import CWorkspaceTrigger from '../c-workspace-trigger/index.vue';
import { useAnonymousSession } from '../use-anonymous.ts';
import { normalWorkspaces, workspaceEnd } from '../workspaces.ts';

import type { WorkspaceId } from '@onart/contracts';

/**
 * `<c-session-head @select />` — the anonymous session's head, the start of the gallery's second line while the session is on screen
 * (the session draws no projects panel): in a workspace head's shape, the grey tile with the hat
 * (`workspaceMark`), «Анонімно» and the chevron — one button (`c-workspace-trigger`, the panel head's own, so the two heads keep one shape) that opens the menu (`c-workspace-menu`: «Новий простір» and the user's workspaces in his order; `select`
 * carries the one picked or just made) — then the end button (an icon with the tooltip «Завершити сеанс»: through the page's one question, which asks only when frames
 * would be lost, `endDecision`; an empty session ends at once) and a vertical separator of the line's full height. The session's look is fixed, so its tile is no
 * control of its own. The owner places it.
 */
const emit = defineEmits<{
  /** A workspace was picked (or just made) in the menu: the page shows it. */
  select: [id: WorkspaceId];
}>();

const t = () => w().web.entities.workspace.anonymous;
const workspaces = useWorkspaces();
const lead = computed(() => normalWorkspaces(workspaces.data.value));
const session = useAnonymousSession();
const mark = workspaceMark({ kind: 'anonymous', icon: null, color: null });
const open = ref(false);
const trigger = ref<InstanceType<typeof CWorkspaceTrigger> | null>(null);
</script>

<template>
  <div class="c-session-head" data-testid="session-head">
    <c-workspace-trigger
      ref="trigger"
      :open="open"
      data-testid="session-head-menu"
      @click="open = !open"
    >
      <template #lead>
        <c-color-tile :color="mark.hue" :icon="mark.icon" />
      </template>
      {{ t().head }}
    </c-workspace-trigger>
    <!-- the session's own menu has no row that enters it (the session is on screen already) and no settings buttons -->
    <c-workspace-menu
      v-model:open="open"
      :anchor="trigger?.el ?? null"
      :workspaces="lead"
      :current-id="null"
      in-session
      @select="(id) => emit('select', id)"
    />
    <c-icon-button
      class="c-session-head__end"
      :icon="workspaceEnd().icon"
      :label="workspaceEnd().label"
      data-testid="session-end"
      @click="() => void session.requestEnd()"
    />
    <c-divider variant="vertical" class="c-session-head__rule" />
  </div>
</template>

<style lang="sass" scoped>
.c-session-head
  display: flex
  align-items: center
  gap: space(1)
  min-width: 0

// the separator runs the line's full height: the owner stretches the head over the line. The phone's session line holds nothing
// after the head but the right-hand icons, so the rule would stand alone over a gap: it is not drawn there
.c-session-head__rule
  align-self: stretch
  height: auto
  // with the head's own gap, the line's gap (`space(3)`) between its items before the separator
  margin-left: space(2)
  +phone(display, none)
</style>
