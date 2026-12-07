<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { useAgentStrip } from '../../lib/index.ts';

/**
 * `<c-agent-strip />` — mounted once in the app shell: while an agent works on this window a
 * 2 px line lies along the bottom edge. Three looks were weighed: this line, a small badge with the terminal icon and
 * «агент працює» in a corner, and a tint over the whole window. The badge covers a panel's foot or the floating bars, and
 * words nobody needs to read while the agent is working add a sentence to the UI; the tint costs a surface. The line
 * is the quietest that is still seen: the tertiary tone at full strength, no hue, no motion but the fade. It takes
 * no room and no clicks (`pointer-events: none`) and is `aria-hidden`; the words «агент працює» and the caller's
 * name are in the DOM (`data-agent`) for whoever reads the page with a tool. It shows only where the shell
 * says its agent API runs (`useAgentStrip`), so a browser and a release app never draw it.
 */
const { phase, name, fadeMs } = useAgentStrip();
</script>

<template>
  <div
    v-if="phase !== 'off'"
    class="c-agent-strip"
    :class="`c-agent-strip_${phase}`"
    :style="{ '--agent-fade': `${fadeMs}ms` }"
    :data-agent="name"
    data-testid="agent-strip"
    aria-hidden="true"
  >
    <span class="c-agent-strip__label">{{ w().web.shared.ui.agentStrip }}</span>
  </div>
</template>

<style lang="sass" scoped>
.c-agent-strip
  position: fixed
  right: 0
  bottom: 0
  left: 0
  z-index: z(agent)
  height: size(agent-line)
  background: icon-ink(3)
  pointer-events: none

// the second half of the lease: dims to nothing over `--agent-fade`; a new request takes the class away and the line is whole again
.c-agent-strip_fade
  opacity: 0
  transition: opacity var(--agent-fade) linear
  +reduced-motion
    transition-duration: dur(none)

.c-agent-strip__label
  +sr-only
</style>
