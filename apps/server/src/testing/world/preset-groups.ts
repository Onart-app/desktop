import { DOOR_PRESETS } from './door-presets.ts';
import { ENVIRONMENT_PRESETS } from './environment-presets.ts';
import { HARDWARE_PRESETS } from './hardware-presets.ts';
import { HELPER_PRESETS } from './helper-web.ts';
import { INPAINT_PRESETS } from './inpaint-presets.ts';
import { JOB_PRESETS } from './job-presets.ts';
import { LLAMA_PRESETS } from './llama-presets.ts';
import { LOOKS_PRESETS } from './looks-presets.ts';
import { MEMORY_PRESETS } from './memory-scene.ts';
import { NETWORK_PRESETS } from './network-presets.ts';
import { STORY_PRESETS } from './story-presets.ts';
import { UPDATE_PRESETS } from './update-presets.ts';

/** The presets each scene keeps in a file of its own, gathered in the order the world's preset list shows them. */
export const PRESET_GROUPS = {
  ...DOOR_PRESETS,
  ...ENVIRONMENT_PRESETS,
  ...HARDWARE_PRESETS,
  ...HELPER_PRESETS,
  ...INPAINT_PRESETS,
  ...JOB_PRESETS,
  ...LLAMA_PRESETS,
  ...LOOKS_PRESETS,
  ...UPDATE_PRESETS,
  ...MEMORY_PRESETS,
  ...NETWORK_PRESETS,
  ...STORY_PRESETS,
};
