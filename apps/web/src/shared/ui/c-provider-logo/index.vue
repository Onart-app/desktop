<script setup lang="ts">
import { computed, ref } from 'vue';

import { w } from '../../i18n/index.ts';
import { PROVIDER_WORDS } from '../../lib/index.ts';
import CTooltip from '../c-tooltip/index.vue';
import CIcon from '../icons/c-icon/index.vue';
import { isAgentMark, isRemoteMark } from './brand-mark.ts';
import civitai from './logos/civitai.png';
import bfl from './logos/bfl.svg';
import github from './logos/github.svg';
import higgsfield from './logos/higgsfield.png';
import huggingface from './logos/huggingface.svg';
import ideogram from './logos/ideogram.svg';
import openmodeldb from './logos/openmodeldb.ico';
import openrouter from './logos/openrouter.svg';
import recraft from './logos/recraft.svg';
import replicate from './logos/replicate.svg';
import runware from './logos/runware.svg';
import together from './logos/together.svg';
import amp from './logos/tools/amp.svg';
import antigravity from './logos/tools/antigravity.svg';
import claude from './logos/tools/claude.svg';
import claudecode from './logos/tools/claudecode.svg';
import cline from './logos/tools/cline.svg';
import copilot from './logos/tools/githubcopilot.svg';
import fal from './logos/fal.svg';
import cursor from './logos/tools/cursor.svg';
import goose from './logos/tools/goose.svg';
import gemini from './logos/tools/googlegemini.svg';
import jetbrains from './logos/tools/jetbrains.svg';
import kiro from './logos/tools/kiro.svg';
import opencode from './logos/tools/opencode.svg';
import openai from './logos/tools/openai.svg';
import qwen from './logos/tools/qwen.svg';
import roocode from './logos/tools/roocode.svg';
import warp from './logos/tools/warp.svg';
import windsurf from './logos/tools/windsurf.svg';
import zed from './logos/tools/zedindustries.svg';

import type { AgentMark, BrandMark } from './brand-mark.ts';
import type { Provider, RemoteProviderId } from '@onart/contracts';

/**
 * `<c-provider-logo provider="huggingface" />` — the mark of where a catalog row's list comes from: the provider's own
 * file as the provider gives it (a file set in white turns dark on the light look), on a square of the icon's size; a file of the user's own has the `hand` icon, since no
 * provider's list names it. Decorative beside the name the card says (`aria-hidden`), with the provider's name as its tooltip (`tip`, on
 * by default; off where the control around it carries the name). It also draws the agent tools of «Агент» (`BrandMark`): a tool's logo file, else its initial, `other` the terminal icon; and the servers that run a model (fal, `RemoteProviderId`): their logo file (Lobe Icons' mark, white on the dark surface), else
 * their initial on a tile (a menu row's check slot, a settings row's title). `data-drawn` says what stands there: `file`, `initial` or `icon`. The parent places it.
 */
const props = withDefaults(defineProps<{ provider: BrandMark; tip?: boolean }>(), { tip: true });

/** The files of the providers that have one (`local` has none: its icon is the studio's). */
const LOGOS: Readonly<Record<Exclude<Provider, 'local'>, string>> = {
  huggingface,
  openmodeldb,
  github,
  civitai,
};

/**
 * The files of the agent tools, set in white on the dark surface: Simple Icons' (CC0) and, for the tools it lacks, Lobe Icons' (MIT; the brands' marks stay their owners'); Codex wears OpenAI's
 * knot. A tool with no file shows its initial on a filled tile, `other` the terminal's icon.
 */
const TOOL_LOGOS: Readonly<Partial<Record<AgentMark, string>>> = {
  'claude-code': claudecode,
  codex: openai,
  antigravity,
  roo: roocode,
  kiro,
  amp,
  goose,
  'claude-desktop': claude,
  'copilot-vscode': copilot,
  'copilot-cli': copilot,
  cursor,
  gemini,
  windsurf,
  cline,
  zed,
  opencode,
  qwen,
  junie: jetbrains,
  warp,
};

/**
 * The files of the servers that run a model: Lobe Icons' marks (MIT; the brand's mark stays its owner's) for fal, OpenAI, OpenRouter, Together, Recraft, Black Forest Labs, Ideogram and Replicate,
 * and the marks the sites of Runware and Higgsfield publish themselves; a server with none shows its initial (Gemini wears its tool mark, the protocol's connection its initial).
 */
const REMOTE_LOGOS: Readonly<Partial<Record<RemoteProviderId, string>>> = {
  fal,
  openai,
  openrouter,
  together,
  recraft,
  bfl,
  ideogram,
  runware,
  replicate,
  higgsfield,
};

/** The files set in plain white: on a light surface they turn dark (`--logo-white-filter`), the rest keep their own colours. */
const WHITE_LOGOS: ReadonlySet<string> = new Set([
  fal,
  github,
  openai,
  openrouter,
  recraft,
  bfl,
  ideogram,
  replicate,
  amp,
  antigravity,
  cline,
  copilot,
  cursor,
  goose,
  jetbrains,
  kiro,
  opencode,
  roocode,
  windsurf,
  zed,
]);

const host = ref<HTMLElement | null>(null);
const agent = computed(() => (isAgentMark(props.provider) ? props.provider : undefined));
const remote = computed(() => (isRemoteMark(props.provider) ? props.provider : undefined));
const file = computed(() => {
  if (agent.value !== undefined) {
    return TOOL_LOGOS[agent.value];
  }
  if (remote.value !== undefined) {
    return REMOTE_LOGOS[remote.value];
  }
  return props.provider === 'local'
    ? undefined
    : LOGOS[props.provider as Exclude<Provider, 'local'>];
});
/** The first letter of a server or of a tool with no logo, on a tile in the frame a logo would fill. */
const initial = computed(() => {
  if (remote.value !== undefined) {
    return w().common.remoteProviders[remote.value].charAt(0).toUpperCase();
  }
  return agent.value === undefined || agent.value === 'other'
    ? undefined
    : agent.value.charAt(0).toUpperCase();
});
/** What stands on the square: the provider's file, an initial, or an icon of the studio's. */
const drawn = computed(() => {
  if (file.value !== undefined) {
    return 'file';
  }
  return initial.value === undefined ? 'icon' : 'initial';
});
/** The provider's name for the tooltip; an agent's name is said by the control around it. */
const word = computed(() => {
  if (remote.value !== undefined) {
    return w().common.remoteProviders[remote.value];
  }
  return agent.value === undefined ? PROVIDER_WORDS[props.provider as Provider] : '';
});
</script>

<template>
  <span ref="host" class="c-provider-logo" :data-provider="provider" :data-drawn="drawn">
    <img
      v-if="file !== undefined"
      class="c-provider-logo__image"
      :class="{ 'c-provider-logo__image_white': WHITE_LOGOS.has(file) }"
      :src="file"
      alt=""
      data-icon-free="a provider's own logo"
    />
    <span v-else-if="initial !== undefined" class="c-provider-logo__initial">{{ initial }}</span>
    <c-icon v-else-if="agent !== undefined" class="c-provider-logo__hand" name="terminal" />
    <c-icon v-else class="c-provider-logo__hand" name="hand" />
    <c-tooltip v-if="tip && word !== ''" :target="host" :text="word" />
  </span>
</template>

<style lang="sass" scoped>
// a square of the icon's size: the logo fills it, a file of the user's own shows the hand in the quiet tone
.c-provider-logo
  display: inline-flex
  flex: none
  align-items: center
  justify-content: center
  width: size(icon)
  height: size(icon)

.c-provider-logo__image
  display: block
  width: 100%
  height: 100%
  object-fit: contain

// a logo set in white keeps its shape and takes the theme's filter: none on the dark look, dark on the light
.c-provider-logo__image_white
  filter: var(--logo-white-filter)

.c-provider-logo__hand
  +tone(2, icon)

// a tool with no logo found: its initial on a filled tile in the logo's square
.c-provider-logo__initial
  display: inline-flex
  align-items: center
  justify-content: center
  width: 100%
  height: 100%
  +squircle(sm)
  background: var(--control)
  +text(small-value, 1)
</style>
