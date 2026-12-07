<script setup lang="ts">
import { CHardwareBanner, hardwareActSection } from '../../../entities/environment/index.ts';
import { useSettingsNav } from '../../../features/settings-nav/index.ts';

import type { EnvironmentView } from '../../../entities/environment/index.ts';
import type { EngineAct } from '../../../shared/lib/index.ts';

/**
 * `<c-environment-banner :view="view" />` — the hardware block (`c-hardware-banner`) of the engine's own view: what this PC is and can do (the card
 * and its memory), the warnings, and «Підключити сервер» for a PC with no card, which opens the servers' section («Хмарні моделі»; only this PC does that).
 * It holds no download: each engine's own row does. The section's top block and the first run's engine screen place it.
 */
const props = defineProps<{ view: EnvironmentView }>();
const nav = useSettingsNav();

/** The banner's act: the section that holds it (`hardwareActSection`). */
function act(kind: EngineAct): void {
  nav.open('other', hardwareActSection(kind));
}
</script>

<template>
  <c-hardware-banner
    :banner="props.view.hardware"
    :refused="props.view.refused"
    :connectable="props.view.pc"
    @act="act"
  />
</template>
