import { createWebHashHistory } from 'vue-router';

import { studioDraftSeam } from '../features/compose/index.ts';
import { createStudioClient } from '../shared/api/index.ts';
import { startLook } from '../shared/lib/index.ts';
import { createStudioApp } from './create-studio-app.ts';
import { agentBuild } from './agent-handle.ts';
import { startSplashWanted } from './start-splash.ts';
import './styles/fonts.sass';
import './styles/animations.sass';
import './styles/general.sass';

// the device's look first: the page speaks its language and wears its theme before the app mounts, so no frame shows the other one
await startLook({ agentBuild: agentBuild() });

const client = createStudioClient(location.origin);
const { app, start } = createStudioApp({
  client,
  history: createWebHashHistory(import.meta.env.BASE_URL),
  // the Onart intro plays on the first load in a window, never on a reload, and in an agent instance's build only with ?splash=1;
  // after the shell's start page (`?intro=played`) the splash is the still wordmark
  splash: startSplashWanted(agentBuild()),
  // the prompt, «Задум», references and numbers outlive a reload, one draft per workspace in the studio; the write made as the page
  // goes away travels on a client whose requests outlive it
  draft: studioDraftSeam(client, createStudioClient(location.origin, { keepalive: true })),
});
app.mount('#app');
start();
