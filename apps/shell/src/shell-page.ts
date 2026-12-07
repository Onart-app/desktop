/**
 * The one look of every page the shell itself puts in the window (a failed start, a backend that stopped or hangs, a failed
 * stop, a data folder that cannot be used, a question): frameless, the whole page a drag region, a heading, plain paragraphs,
 * optionally a few lines of a log, and one footer of buttons. It draws in the studio's own look (`shell-look.ts`): the ground,
 * the ink steps, weights 400 and 600, the first button filled and the rest plain, none with a border. A page has no script (its CSP forbids any): a button is a link
 * `onart-action:<name>`, which the window's owner (`window-owner.ts`) hears as a navigation, cancels and runs. Pure strings; every
 * value that comes from outside goes through {@link escapeHtml}.
 */
import { copyName } from './app-identity.ts';
import {
  FONT_SANS,
  HEADING_LINE,
  TRACKING,
  interFontFaces,
  shellColours,
  shellScheme,
} from './shell-look.ts';

import { shellLanguage, words } from './speech.ts';

import type { ShellPage } from './ports.ts';

/** The scheme of a button's link. */
const ACTION_SCHEME = 'onart-action:';

/** What a button can ask for; the window's owner runs the handler the door gave for it. */
export type PageAction =
  | 'retry'
  | 'log'
  | 'quit'
  | 'restart-backend'
  | 'default-folder'
  | 'previous-version'
  | 'close-other'
  | 'yes'
  | 'no';

/** One button of the footer. */
export interface PageButton {
  readonly action: PageAction;
  /** What the button says. */
  readonly label: string;
}

/** The buttons whose words are fixed, in the language the shell speaks now. */
export const buttons = () => {
  const label = words().shellPage.buttons;
  return {
    retry: { action: 'retry', label: label.retry },
    log: { action: 'log', label: label.log },
    quit: { action: 'quit', label: label.quit },
    restartBackend: { action: 'restart-backend', label: label.restartBackend },
    retryStop: { action: 'retry', label: label.retryStop },
    quitAnyway: { action: 'quit', label: label.quitAnyway },
    defaultFolder: { action: 'default-folder', label: label.defaultFolder },
    previousVersion: { action: 'previous-version', label: label.previousVersion },
    closeOther: { action: 'close-other', label: label.closeOther },
  } as const satisfies Record<string, PageButton>;
};

/** The address a button links to. */
export const actionUrl = (action: PageAction): string => `${ACTION_SCHEME}${action}`;

const ACTIONS: readonly PageAction[] = [
  'retry',
  'log',
  'quit',
  'restart-backend',
  'default-folder',
  'previous-version',
  'close-other',
  'yes',
  'no',
];

/** The action a navigation to `url` asks for; undefined for any other address. */
export const actionOf = (url: string): PageAction | undefined =>
  url.startsWith(ACTION_SCHEME)
    ? ACTIONS.find((action) => action === url.slice(ACTION_SCHEME.length))
    : undefined;

/** The last lines of the backend's log as a page shows them, with the line that introduces them. */
export const serverLogTail = (text: string): { readonly intro: string; readonly text: string } => ({
  intro: words().shellPage.logTail,
  text,
});

/** What a page says. */
export interface PageBody {
  readonly heading: string;
  /** Paragraphs as HTML: the caller escapes what comes from outside. */
  readonly paragraphs: readonly string[];
  /** A few lines of a log, shown as they are (escaped here), with the line that introduces them. */
  readonly log?: { readonly intro: string; readonly text: string } | undefined;
  /** The footer, the first button the main one. */
  readonly buttons: readonly PageButton[];
}

/** A page as a `data:` URL, which a window can load without a file or a server. */
export const pageDataUrl = (page: ShellPage): string =>
  `data:text/html;charset=utf-8,${encodeURIComponent(page.html)}`;

/** `text` safe to put inside HTML text or a double-quoted attribute. */
export const escapeHtml = (text: string): string =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const style = (): string => {
  const colours = shellColours();
  return `
${interFontFaces()}
:root{color-scheme:${shellScheme()}}
html,body{margin:0;height:100%;overflow:hidden;background:${colours.level1};-webkit-app-region:drag;user-select:none;cursor:default;
  color:${colours.ink1};font:400 14px/20px ${FONT_SANS};letter-spacing:${TRACKING};-webkit-font-smoothing:antialiased}
main{position:fixed;inset:0;box-sizing:border-box;display:flex;flex-direction:column;justify-content:center;margin:0 auto;width:min(640px,100vw);padding:24px}
h1{margin:0 0 12px;font-size:16px;line-height:${HEADING_LINE};font-weight:600}
p{margin:0 0 12px}
p.label{margin-bottom:8px;font-size:12px;line-height:16px;color:${colours.ink2}}
b{font-weight:600}
pre{margin:0 0 16px;padding:12px 0;max-height:200px;overflow:auto;white-space:pre-wrap;word-break:break-all;
  box-shadow:inset 0 1px 0 ${colours.line1},inset 0 -1px 0 ${colours.line1};color:${colours.ink2};
  font:400 12px/16px ui-monospace,'Cascadia Mono',Consolas,monospace;user-select:text;-webkit-app-region:no-drag}
footer{display:flex;flex-wrap:wrap;gap:8px}
a{-webkit-app-region:no-drag;box-sizing:border-box;display:inline-flex;align-items:center;height:32px;padding:0 12px;border-radius:8px;
  corner-shape:squircle;text-decoration:none;cursor:pointer;font-weight:600;color:${colours.ink2}}
a:hover{background:${colours.hover}}
a.main{background:${colours.accent};color:${colours.onAccent}}
a.main:hover{background:${colours.accent};background-image:linear-gradient(${colours.hoverOnAccent},${colours.hoverOnAccent})}
a:focus-visible{outline:2px solid ${colours.accent};outline-offset:1px}
`;
};

const button = ({ action, label }: PageButton, index: number): string =>
  `<a${index === 0 ? ' class="main"' : ''} href="${actionUrl(action)}">${escapeHtml(label)}</a>`;

/** A page of the shell's look. */
export const shellPage = (body: PageBody): ShellPage => {
  const log =
    body.log === undefined || body.log.text.trim() === ''
      ? ''
      : `<p class="label">${escapeHtml(body.log.intro)}</p>\n<pre>${escapeHtml(body.log.text)}</pre>\n`;
  return {
    title: copyName(),
    html: `<!doctype html>
<html lang="${shellLanguage()}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:">
<title>${copyName()}</title>
<style>${style()}</style>
</head>
<body>
<main>
<h1>${escapeHtml(body.heading)}</h1>
${body.paragraphs.map((text) => `<p>${text}</p>`).join('\n')}
${log}<footer>${body.buttons.map(button).join('')}</footer>
</main>
</body>
</html>
`,
  };
};
