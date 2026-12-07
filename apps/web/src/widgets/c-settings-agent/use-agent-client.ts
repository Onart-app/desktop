import { ref } from 'vue';

import { DEFAULT_AGENT_ID } from './agent-clients.ts';

/** The agent in view: one for the window's life (the section and the first-run screen share it), never stored. */
const picked = ref<string>(DEFAULT_AGENT_ID);

/** The picked agent's id; assigning it changes what every way shows. */
export const useAgentClient = (): typeof picked => picked;
