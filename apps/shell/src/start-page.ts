/**
 * The studio window's start page: the Onart intro, played in the window the user waits in while the
 * backend comes up. A `data:` page with no script (its CSP forbids any): the animation is the generated
 * `start-intro.generated.ts` (CSS keyframes drawn from the studio's own `render(t)` by `scripts/draw-start-intro.ts`).
 * The last frame is the master wordmark at the size, centre and background of the SPA's start splash
 * (`c-onart-mark size="splash"` on `surface(app)`), so the SPA's still splash takes over in the same place. The whole page is a
 * drag region (the window is frameless). While the intro plays there are no words; if the backend is still not up
 * when it ends, one quiet line fades in under the wordmark. The page is never reloaded for a status change (that would
 * restart the intro): the window navigates to the studio once the intro has ended and the backend answers.
 */
import { copyName } from './app-identity.ts';
import { FONT_SANS, TRACKING, interFontFaces, shellColours, shellScheme } from './shell-look.ts';
import { shellLanguage, words } from './speech.ts';
import { START_INTRO_CSS, START_INTRO_MS, START_INTRO_SVG } from './start-intro.generated.ts';

import type { ShellPage } from './ports.ts';

/** How long the intro plays, ms: the shell holds the window on this page that long (less when the backend is slower). */
export const START_INTRO_HOLD_MS: number = START_INTRO_MS;

/** The wordmark's width in the window, CSS px: `size(onart-splash)` of the SPA (a test reads `variables.sass`). */
export const START_WORDMARK_WIDTH = 216;

/** The wordmark's height at that width (the master's `viewBox` is 112 x 36). */
const WORDMARK_HEIGHT = (START_WORDMARK_WIDTH * 36) / 112;

/** When the line starts to fade in, ms: well after the intro, so a backend that answers a moment later never flashes it. */
const LINE_DELAY_MS = START_INTRO_MS + 600;

/** Once in, the line breathes as a busy icon does (`c-icon-pulse`, `dur(pulse)`, `ease(out)`), so a long wait never looks hung. */
const LINE_PULSE = 'line-pulse 700ms cubic-bezier(.2,0,0,1)';

/** Under reduced motion there is no intro: the line appears at once after this wait, with no fade and no breathing. */
const REDUCED_LINE_DELAY_MS = 1000;

const style = (): string => {
  const colours = shellColours();
  return `
${interFontFaces()}
:root{color-scheme:${shellScheme()}}
html,body{margin:0;height:100%;overflow:hidden;background:${colours.level1};-webkit-app-region:drag;user-select:none;cursor:default}
.stage{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;color:${colours.ink1}}
.intro{display:block;width:${String(START_WORDMARK_WIDTH)}px;fill:currentColor}
.line{position:absolute;left:0;right:0;top:calc(50% + ${String(WORDMARK_HEIGHT / 2)}px + 28px);margin:0;text-align:center;font:400 12px/16px ${FONT_SANS};letter-spacing:${TRACKING};color:${colours.ink3};opacity:0;animation:line-in 400ms cubic-bezier(.33,0,.15,1) ${String(LINE_DELAY_MS)}ms both,${LINE_PULSE} ${String(LINE_DELAY_MS + 400)}ms infinite}
@keyframes line-in{from{opacity:0}to{opacity:1}}
@keyframes line-pulse{0%,100%{opacity:1}50%{opacity:.35}}
@media (prefers-reduced-motion:reduce){.line{animation:line-in 1ms step-end ${String(REDUCED_LINE_DELAY_MS)}ms both}}
`;
};

/** The start page: the intro, then the still wordmark, and after a while the quiet line. */
export const startPage = (): ShellPage => ({
  title: copyName(),
  html: `<!doctype html>
<html lang="${shellLanguage()}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:">
<title>${copyName()}</title>
<style>${style()}${START_INTRO_CSS}</style>
</head>
<body>
<main class="stage">${START_INTRO_SVG}<p class="line">${words().startPage.waitLine}</p></main>
</body>
</html>
`,
});
