// The window-door feature: an agent acts in the open window. The gate every `ui.command` event passes (the PC's
// window only, nothing old, `busy` for the anonymous session), the actions it runs through the SPA's own doors, the page's scene,
// the front's log, and the store where the event stream, the app root and the parameters panel meet.

export { createWindowActions } from './actions.ts';
export { createDoor } from './door.ts';
export { startFrontLog } from './front-log.ts';
export { sceneOf } from './scene.ts';
export type { SceneLists } from './scene.ts';
export { useWindowDoor } from './window-door-store.ts';
