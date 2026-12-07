import {
  AGENT_COMMAND,
  AGENT_HEADER,
  AGENT_OUTCOME_OK,
  DEFAULT_MCP_PORT,
  McpPortSchema,
} from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import {
  PORT_WORDS as SHARED_PORT_WORDS,
  errorReason,
  judgePort,
  portText,
} from '../../shared/lib/index.ts';

import { DEFAULT_AGENT_ID, agentClientOf } from './agent-clients.ts';

import type { ClientFacts, Snippet } from './agent-clients.ts';
import type {
  AgentCall,
  AgentChannel,
  AgentMcpFailure,
  AgentOutcome,
  AgentPaths,
  AgentStatus,
  MaintenanceSettings,
} from '@onart/contracts';
import type { PortCheck } from '../../shared/lib/index.ts';

/** What the switch's label line shows, one state at a time: short facts (tertiary) or a failure (a tone up). */
export interface AgentNote {
  kind: 'facts' | 'failure';
  parts: string[];
  /** The queue pill's small status dot is drawn before the words: the server is working. */
  dot?: boolean;
}

const t = () => w().web.widgets.cSettingsAgent;

/** Why the MCP server is `failed`, in words (the studio's English never shows). */
const failureWord = (reason: AgentMcpFailure): string => t().failure[reason];

/**
 * The note on the switch's label line: «Запускається», «Працює» (with the status dot) or «Не запустився | порт зайнятий»; nothing while the switch is
 * off (the switch already says it). A `failed` state without a reason still says «Не запустився».
 */
export function stateNote(status: Pick<AgentStatus, 'state' | 'reason'>): AgentNote {
  switch (status.state) {
    case 'starting':
      return { kind: 'facts', parts: [t().state.starting] };
    case 'listening':
      return { kind: 'facts', parts: [t().state.listening], dot: true };
    case 'failed':
      return {
        kind: 'failure',
        parts: [
          t().state.failed,
          ...(status.reason === undefined ? [] : [failureWord(status.reason)]),
        ],
      };
    default:
      return { kind: 'facts', parts: [] };
  }
}

/** The words of the refusals the section makes before sending, and of the studio's two typed ones (never its English): the shared port words and the agent's own. */
const portWords = () => ({
  ...SHARED_PORT_WORDS,
  reserved: t().portRefusal.reserved,
  'studio-port': t().portRefusal.studioPort,
  'engine-port': t().portRefusal.enginePort,
});

/**
 * Judges the typed port by the contracts' rule (`McpPortSchema`: a whole number 1–65535 outside 9223–9232, the dev server's
 * 9242 and the agents' instances' 9260–9289). Empty is the default, 9243. Nothing is sent for a refusal; the studio's own
 * (its ports) come back from `settings.set` and are worded by {@link refusalWords}.
 */
export const checkPort = (typed: string): PortCheck =>
  judgePort(typed, {
    fallback: DEFAULT_MCP_PORT,
    number: portWords().number,
    figma: portWords().figma,
    more: (port) => (McpPortSchema.safeParse(port).success ? null : portWords().reserved),
  });

/** The refusal words for a failed `settings.set` of the port: the typed `studio-port` / `engine-port`, else «Порт не прийнято». */
export function refusalWords(error: unknown): string {
  const reason = errorReason(error);
  return reason === 'studio-port' || reason === 'engine-port'
    ? portWords()[reason]
    : portWords().studio;
}

/** The text of the port field for a configured port: the default is left empty, so its placeholder draws it in the tertiary tone. */
export const portDraft = (port: number): string => portText(port, DEFAULT_MCP_PORT);

/** The default port as the field's placeholder. */
export const PORT_PLACEHOLDER = String(DEFAULT_MCP_PORT);

/** The skill's file in this build (the «Скіл onart» row's value); none for a build that carries no skill file. */
export const skillPath = (paths: AgentPaths | undefined): string | undefined => paths?.skill;

/**
 * The command that runs `onart <args>`: `onart` once the program has put it on the PATH, else the absolute command line of this
 * build's CLI (a registration that failed or has not run). `args` are appended after a space, or nothing for the command alone.
 */
const onartCommand = (paths: AgentPaths | undefined, args = ''): string => {
  const command = paths === undefined || paths.command === 'registered' ? AGENT_COMMAND : paths.cli;
  return args === '' ? command : `${command} ${args}`;
};

/** The front matter (`---` … `---`) of a skill text, or an empty string. */
const frontMatterOf = (text: string): string =>
  /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(text)?.[0] ?? '';

/**
 * The skill an agent installs from the «Агент» section: the studio's own front matter (name and description, so the
 * agent knows when to use it) and a body that only says to run `onart skill`, which prints the guide of the running studio with a
 * reference built from the CLI — so the installed file never falls behind the studio. The commands are the real ones of this
 * build (`paths` from `agent.status`).
 */
export const skillStub = (text: string, paths: AgentPaths | undefined): string => {
  return `${frontMatterOf(text)}
# Onart

Onart is the user's local image studio. Its guide changes with the studio, so this file only points to it. Before you
use Onart, run this and read what it prints (the \`text\` field):

\`\`\`
${onartCommand(paths, 'skill')}
\`\`\`

If it exits 4, Onart is closed: ask the user to open it.
`;
};

/** The three ways to connect an agent, in the order the section draws them: MCP by address, MCP by command, the `onart` commands. */
export const CONNECT_WAYS = [
  {
    value: 'url',
    get label(): string {
      return t().ways.url;
    },
  },
  {
    value: 'command',
    get label(): string {
      return t().ways.command;
    },
  },
  {
    value: 'cli',
    get label(): string {
      return t().ways.cli;
    },
  },
] as const;
/** One of the ways to connect. */
export type ConnectWay = (typeof CONNECT_WAYS)[number]['value'];

/** The «Підключити агента» head's title and its one-line description. */
export const CONNECT_HEAD = {
  get title(): string {
    return t().connectHead.title;
  },
  get description(): string {
    return t().connectHead.description;
  },
};

/** The «Журнал» head's title and its one-line description. */
export const LOG_HEAD = {
  get title(): string {
    return t().logHead.title;
  },
  get description(): string {
    return t().logHead.description;
  },
};

/** The fact line of the two ways that run the command, when the program could not put `onart` on the PATH: the lines below then hold the full path. */
export const commandFailedFact = (): string => t().commandFailed(AGENT_COMMAND);

/** Whether the section should say the command was not registered. */
export const commandFailed = (paths: AgentPaths | undefined): boolean =>
  paths?.command === 'failed';

export type { Snippet } from './agent-clients.ts';

/**
 * The agent's name in an HTTP config, to be replaced by the project it works for: the stateless HTTP server forgets a
 * client's own name after `initialize`, so the log names the agent by this header.
 */
const AGENT_NAME_HINT = 'my-project';

/** The words of a command line, quotes taken off (`"C:\Program Files\node.exe" cli.ts` is two words): the JSON config splits `command` from `args`. */
export const commandWords = (command: string): string[] =>
  Array.from(command.matchAll(/"([^"]*)"|(\S+)/g), (match) => match[1] ?? match[2] ?? '');

/** What a way shows for the agent picked: the blocks to paste and, when the way does not fit the agent, the line that says so. */
export interface WayView {
  /** Why the way does not fit the agent, and the way that does (or, for «CLI Onart», where it runs commands); absent when it fits whole. */
  note?: string;
  blocks: readonly Snippet[];
  /** «CLI Onart» only: the blocks drawn under the skill row, which follows `blocks`. */
  tail?: readonly Snippet[];
}

/** The facts the table's builders fill their lines with: the address, the header, the project's hint and the command that starts `onart mcp`. */
const factsOf = (url: string, paths: AgentPaths | undefined): ClientFacts => {
  const command = onartCommand(paths, 'mcp');
  return {
    url,
    header: AGENT_HEADER,
    hint: AGENT_NAME_HINT,
    command,
    words: commandWords(command),
  };
};

/**
 * What «CLI Onart» shows for an agent: the `onart status` block (a build with no CLI: none) before the skill row; under it the
 * folders where this agent takes the skill (project, user) and the file(s) it reads as instructions; and, when the agent runs local
 * commands in only a part of the app, the one line that says so.
 */
export const cliView = (
  paths: AgentPaths | undefined,
  agentId: string = DEFAULT_AGENT_ID,
): WayView => {
  const { cli } = agentClientOf(agentId);
  return {
    ...(cli.only === undefined ? {} : { note: cli.only }),
    blocks:
      paths === undefined
        ? []
        : [{ id: 'cli', label: t().blocks.command, text: onartCommand(paths, 'status') }],
    tail: [
      { id: 'cli-skill-project', label: t().blocks.skillProject, text: cli.skillProject },
      { id: 'cli-skill-user', label: t().blocks.skillUser, text: cli.skillUser },
      { id: 'cli-instructions', label: t().blocks.instructions, text: cli.instructions },
    ],
  };
};

/**
 * What a way shows for `agentId`: «MCP за адресою» the address and the agent's own command and config; «MCP-командою» the same for
 * `onart mcp` (the absolute command line while `onart` is not on the PATH; none for a build with no CLI); «CLI Onart» is {@link cliView}: the status
 * command, the skill folders and the instruction files. A way that does not fit the agent says so and names the one that does.
 * `url` is the MCP address (`AgentStatus.url`), `paths` where this studio's CLI is.
 */
export function connectOf(
  way: ConnectWay,
  url: string,
  paths: AgentPaths | undefined,
  agentId: string = DEFAULT_AGENT_ID,
): WayView {
  const client = agentClientOf(agentId);
  if (way === 'cli') {
    return cliView(paths, agentId);
  }
  if (way === 'command' && paths === undefined) {
    return { blocks: [] };
  }
  const built = client[way](factsOf(url, paths));
  if ('elsewhere' in built) {
    const fits = CONNECT_WAYS.find((one) => one.value === built.elsewhere)?.label ?? '';
    return {
      note: t().wayNotFit(client.name, fits),
      blocks: [],
    };
  }
  return {
    blocks: way === 'url' ? [{ id: 'url', label: t().blocks.address, text: url }, ...built] : built,
  };
}

/** A mono text cut into the pieces a line may break between: runs of spaces and the words (a word is never broken). */
export interface CodePiece {
  text: string;
  /** A run of white space, where a line may break. */
  space: boolean;
}

/** Cuts `text` into words and the spaces between them, so a block wraps only at spaces (never inside `x-onart-agent` or an address). */
export const codePieces = (text: string): CodePiece[] =>
  text
    .split(/(\s+)/)
    .filter((piece) => piece !== '')
    .map((piece) => ({ text: piece, space: /^\s/.test(piece) }));

/** The authors a call carries when no name was given: the door's own (`cli`, `agent:mcp`, …); the log shows nothing for them. */
const DEFAULT_AGENTS: ReadonlySet<string> = new Set([
  'cli',
  'mcp',
  'agent',
  'agent:cli',
  'agent:mcp',
  'unknown',
  'agent:unknown',
]);

/** The agent's name in the log: the author without its `agent:` prefix; empty for the default authors (the door column says MCP | CLI). */
export function agentName(agent: string): string {
  return DEFAULT_AGENTS.has(agent) ? '' : agent.replace(/^agent:/, '');
}

/** The log's two views: every call, or only the ones that ended in an error. */
export type LogFilter = 'all' | 'errors';

/** The log's filter choices, in the order the segmented control draws them. */
export const LOG_FILTERS: readonly { value: LogFilter; label: string }[] = [
  {
    value: 'all',
    get label(): string {
      return t().log.all;
    },
  },
  {
    value: 'errors',
    get label(): string {
      return t().log.errors;
    },
  },
];

/** The calls the log shows under `filter`; the same array when nothing is left out. */
export function visibleCalls(calls: readonly AgentCall[], filter: LogFilter): readonly AgentCall[] {
  return filter === 'all' ? calls : calls.filter((call) => call.outcome !== AGENT_OUTCOME_OK);
}

/** The door's name in the log. */
export const channelWord = (channel: AgentChannel): string => (channel === 'mcp' ? 'MCP' : 'CLI');

/** The outcome of a call in words: «ок» or the error's. */
export const outcomeWord = (outcome: AgentOutcome): string =>
  outcome === AGENT_OUTCOME_OK ? t().log.ok : t().outcome[outcome];

const two = (n: number): string => String(n).padStart(2, '0');

/**
 * When a call began, in the PC's time: «14:03:07» for today, «19.10 14:03» for another day (`now` is the reader's clock).
 */
export function callTime(startedAt: AgentCall['startedAt'], now: Date = new Date()): string {
  const at = new Date(startedAt);
  const clock = `${two(at.getHours())}:${two(at.getMinutes())}`;
  return at.toDateString() === now.toDateString()
    ? `${clock}:${two(at.getSeconds())}`
    : `${two(at.getDate())}.${two(at.getMonth() + 1)} ${clock}`;
}

/** What the «Обслуговування» row draws: the switch, and while it is on the user's message in the field under it. */
export interface MaintenanceView {
  on: boolean;
  /** The message in force: the field's text after a save or a change made elsewhere. */
  message: string;
}

/** The row's view of the stored «Обслуговування» (`settings.get`); a studio that does not send it reads as off with no message. */
export const maintenanceView = (stored: MaintenanceSettings | undefined): MaintenanceView => ({
  on: stored?.enabled ?? false,
  message: stored?.message ?? '',
});

/**
 * The `settings.set` input that commits the typed message, ONE key, or `null` when nothing changed (the field was left as it was).
 * The text is trimmed; the contracts' cap (`MAINTENANCE_MESSAGE_MAX`) is the field's `maxlength`, so a longer text never gets here.
 */
export const messagePatch = (
  typed: string,
  stored: Pick<MaintenanceSettings, 'message'> | undefined,
): { agent: { maintenance: { message: string } } } | null => {
  const message = typed.trim();
  return message === (stored?.message ?? '') ? null : { agent: { maintenance: { message } } };
};
