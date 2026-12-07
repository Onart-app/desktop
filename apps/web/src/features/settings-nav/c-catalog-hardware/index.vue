<script setup lang="ts">
import {
  CHardwareBanner,
  hardwareActSection,
  useCatalogBanner,
} from '../../../entities/environment/index.ts';
import { useSettingsNav } from '../settings-nav.ts';

import type { EngineAct } from '../../../shared/lib/index.ts';

/**
 * `<c-catalog-hardware />` — the hardware banner of a model catalog's list (the note under the head): the catalogs' banner (`useCatalogBanner`) whose act opens the engine's
 * section, which holds its download, or the servers' section, the way out of a PC that cannot draw.
 */
const banner = useCatalogBanner();
const nav = useSettingsNav();
const act = (kind: EngineAct): void => nav.open('other', hardwareActSection(kind));
</script>

<template>
  <c-hardware-banner :banner="banner" connectable @act="act" />
</template>
