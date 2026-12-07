/**
 * The agents a person may connect to Onart: per agent its name, for each MCP way a pure builder from the studio's facts
 * to the blocks to paste (or to the way that fits it), and the facts of the CLI way. Every line follows
 * the agent's own documentation (the source URL is over each row). No agent's lines live anywhere else.
 */

import { w } from '../../shared/i18n/index.ts';

const t = () => w().web.widgets.cSettingsAgent;

/** One block to copy: a short label over a mono text. */
export interface Snippet {
  id: string;
  label: string;
  text: string;
}

/** What a builder needs: the studio's address, the header's name and a project to put in it, and the command that runs Onart's MCP. */
export interface ClientFacts {
  /** The MCP address. */
  url: string;
  /** The header that names the project for the stateless HTTP server. */
  header: string;
  /** The project's name for the header (the person replaces it). */
  hint: string;
  /** The command line that starts Onart's MCP over stdio: `onart mcp`, or the build's absolute command line. */
  command: string;
  /** The words of `command`, quotes off: the program, then its arguments (a JSON config splits them). */
  words: readonly string[];
}

/** A way that does not fit the agent: the way that does. */
export interface ElsewhereWay {
  elsewhere: 'url' | 'command';
}

/** The blocks of a way for an agent, or the way that fits it instead. */
export type WayBlocks = readonly Snippet[] | ElsewhereWay;

/** The facts of «CLI Onart» for one agent: where it takes a skill, which files it reads as instructions, and where its shell is out of reach. */
export interface AgentCli {
  /** The agent's project folder for Onart's skill, as the agent's documentation names it. */
  skillProject: string;
  /** The agent's user folder for the skill, in the Windows form. */
  skillUser: string;
  /** The instruction file(s) the agent reads, one line; the order or the precedence in brackets only where the agent's page states it. */
  instructions: string;
  /** One short line when the agent runs local commands in only a part of the app. */
  only?: string;
}

/** One agent of the picker. */
export interface AgentClient {
  id: string;
  name: string;
  /** «MCP за адресою»: the blocks after the address, or the way that fits. */
  url: (facts: ClientFacts) => WayBlocks;
  /** «MCP-командою». */
  command: (facts: ClientFacts) => WayBlocks;
  /** «CLI Onart». */
  cli: AgentCli;
}

type Way = 'url' | 'command';
type Entry = Record<string, unknown>;

const json = (value: unknown): string => JSON.stringify(value, null, 2);
const headerFlag = (f: ClientFacts): string => `"${f.header}: ${f.hint}"`;
const headers = (f: ClientFacts): Record<string, string> => ({ [f.header]: f.hint });
/** A command-line argument in double quotes, its own quotes escaped. */
const quoted = (text: string): string => `"${text.replaceAll('"', '\\"')}"`;
/** The stdio entry `{ command, args }`: the program and the rest of the words. */
const stdio = (f: ClientFacts): { command: string; args: string[] } => {
  const [command = '', ...args] = f.words;
  return { command, args };
};
/** The stdio entry with an empty environment, as some agents' files write it. */
const stdioWithEnv = (f: ClientFacts): Entry => ({ ...stdio(f), env: {} });
/** The agent's own command line, labelled with its name. */
const cli = (way: Way, name: string, text: string): Snippet => ({
  id: `${way}-command`,
  label: name,
  text,
});
/** A config block: the file it goes in is its label. */
const config = (way: Way, label: string, text: string): Snippet => ({
  id: `${way}-config`,
  label,
  text,
});

/**
 * The skill folders of an agent that keeps them in a dot-folder: `project` in the project (`.claude` → `.claude/skills/onart/`),
 * `user` in the user's home (`%USERPROFILE%\.claude\skills\onart\`; the same folder when `user` is left out, a path with `/` as
 * subfolders). The user's folder is the page's `~/…` with `~` as the Windows home folder.
 */
const skills = (
  project: string,
  user: string = project,
): Pick<AgentCli, 'skillProject' | 'skillUser'> => ({
  skillProject: `${project}/skills/onart/`,
  skillUser: `%USERPROFILE%\\${user.replaceAll('/', '\\')}\\skills\\onart\\`,
});
/** The folders of the open Agent Skills standard, which most agents also read. */
const OPEN_SKILLS = skills('.agents');
/** An agent's CLI facts whose instruction line is the translation's: it is read where it is drawn, in the language of the moment. */
const cliOf = (
  folders: Pick<AgentCli, 'skillProject' | 'skillUser'>,
  instructions: () => string,
): AgentCli => ({
  ...folders,
  get instructions(): string {
    return instructions();
  },
});
const claudeInstructions = (): string => t().instructions.onlyWhenMissing('CLAUDE.md', 'AGENTS.md');
const COPILOT_USER_FILE = '%USERPROFILE%\\.copilot\\mcp-config.json';

/** What `fileClient` takes: an agent whose way is a file of this shape, with a command line for either way when it has one. */
interface FileSpec {
  id: string;
  name: string | (() => string);
  /** The file the config goes in: the block's label (a function where its words are the translation's). */
  file: string | (() => string);
  /** The entry over the address. */
  remote: (f: ClientFacts) => Entry;
  /** The entry over stdio; `stdio` (`command` + `args`) when absent, none when `false` (the page shows no stdio file). */
  local?: ((f: ClientFacts) => Entry) | false;
  /** What the entry sits in; `{ mcpServers: { onart } }` when absent. */
  wrap?: (entry: Entry) => Entry;
  /** The agent's command over the address, and over stdio. */
  urlCommand?: (f: ClientFacts) => string;
  stdioCommand?: (f: ClientFacts) => string;
  cli: AgentCli;
}

/** A text that is the translation's is a function of it: read it where it is drawn. */
const spellOut = (text: string | (() => string)): string =>
  typeof text === 'function' ? text() : text;

/** An agent that connects by a JSON file (and by a command, where it has one). */
function fileClient(spec: FileSpec): AgentClient {
  const wrap = spec.wrap ?? ((entry: Entry): Entry => ({ mcpServers: { onart: entry } }));
  const local = spec.local ?? stdio;
  const commandLine = (way: Way, text: string | undefined): Snippet[] =>
    text === undefined ? [] : [cli(way, spellOut(spec.name), text)];
  return {
    id: spec.id,
    get name(): string {
      return spellOut(spec.name);
    },
    url: (f) => [
      ...commandLine('url', spec.urlCommand?.(f)),
      config('url', spellOut(spec.file), json(wrap(spec.remote(f)))),
    ],
    command: (f) => [
      ...commandLine('command', spec.stdioCommand?.(f)),
      ...(local === false ? [] : [config('command', spellOut(spec.file), json(wrap(local(f))))]),
    ],
    cli: spec.cli,
  };
}

/** `{ url, headers }`: the entry most agents take over the address. */
const urlEntry = (f: ClientFacts): Entry => ({ url: f.url, headers: headers(f) });
/** `{ <key>: url, headers }`: an agent that names the address's key otherwise. */
const keyed =
  (key: string) =>
  (f: ClientFacts): Entry => ({ [key]: f.url, headers: headers(f) });
/** The two agents of one CLI family (Gemini CLI and its fork Qwen Code): `httpUrl` over the address and `<program> mcp add` for both ways. */
const httpUrlClient = (
  program: string,
  spec: Pick<FileSpec, 'id' | 'name' | 'file' | 'cli'>,
): AgentClient =>
  fileClient({
    ...spec,
    remote: keyed('httpUrl'),
    urlCommand: (f) =>
      `${program} mcp add --transport http --header ${headerFlag(f)} onart ${f.url}`,
    stdioCommand: (f) => `${program} mcp add onart ${f.command}`,
  });
/** A TOML basic string (JSON's escapes are TOML's). */
const toml = JSON.stringify;
const codexFile = (): string =>
  t().file.projectOrUser('.codex/config.toml', '%USERPROFILE%\\.codex\\config.toml');
const GOOSE_FILE = '%APPDATA%\\Block\\goose\\config\\config.yaml';

/** Source: https://code.claude.com/docs/en/mcp (`--scope project` writes the project's `.mcp.json`). */
const claudeCode = fileClient({
  id: 'claude-code',
  name: 'Claude Code',
  file: () => t().file.projectOrUser('.mcp.json', '%USERPROFILE%\\.claude.json'),
  remote: (f) => ({ type: 'http', ...urlEntry(f) }),
  local: (f) => ({ type: 'stdio', ...stdio(f) }),
  urlCommand: (f) =>
    `claude mcp add --scope project --transport http onart ${f.url} --header ${headerFlag(f)}`,
  stdioCommand: (f) => `claude mcp add --scope project onart -- ${f.command}`,
  cli: cliOf(skills('.claude'), claudeInstructions),
});

/**
 * Source: https://learn.chatgpt.com/docs/extend/mcp?surface=cli (redirected from https://developers.openai.com/codex/mcp);
 * instructions https://learn.chatgpt.com/docs/agent-configuration/agents-md, skills https://learn.chatgpt.com/docs/build-skills.
 * The CLI has no header flag: the file carries it.
 */
const codex: AgentClient = {
  id: 'codex',
  name: 'OpenAI Codex',
  url: (f) => [
    config(
      'url',
      codexFile(),
      `[mcp_servers.onart]\nurl = ${toml(f.url)}\nhttp_headers = { ${toml(f.header)} = ${toml(f.hint)} }`,
    ),
  ],
  command: (f) => [
    cli('command', 'OpenAI Codex', `codex mcp add onart -- ${f.command}`),
    config(
      'command',
      codexFile(),
      `[mcp_servers.onart]\ncommand = ${toml(stdio(f).command)}\nargs = ${JSON.stringify(stdio(f).args)}`,
    ),
  ],
  cli: cliOf(OPEN_SKILLS, () =>
    t().instructions.takesPrecedence('AGENTS.md', 'AGENTS.override.md'),
  ),
};

/**
 * Source: https://code.visualstudio.com/docs/agents/reference/mcp-configuration (page of 11.11.2026): new configuration goes to the
 * portable files. `code --add-mcp` writes the editor's own file, so the file only. Instructions
 * https://code.visualstudio.com/docs/copilot/customization/custom-instructions, skills
 * https://code.visualstudio.com/docs/copilot/customization/agent-skills.
 */
const copilotVsCode = fileClient({
  id: 'copilot-vscode',
  name: 'GitHub Copilot (VS Code)',
  file: () => t().file.projectOrUser('.mcp.json', COPILOT_USER_FILE),
  remote: (f) => ({ type: 'http', ...urlEntry(f), tools: ['*'] }),
  local: (f) => ({ type: 'stdio', ...stdio(f), tools: ['*'] }),
  cli: {
    ...skills('.github', '.copilot'),
    instructions: 'AGENTS.md, CLAUDE.md, .github/copilot-instructions.md',
  },
});

/**
 * Source: https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers; instructions
 * https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-custom-instructions, skills
 * https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills.
 */
const copilotCli = fileClient({
  id: 'copilot-cli',
  name: 'GitHub Copilot CLI',
  file: () => t().file.userOrProject(COPILOT_USER_FILE, '.mcp.json'),
  remote: (f) => ({ type: 'http', ...urlEntry(f), tools: ['*'] }),
  local: (f) => ({ type: 'local', ...stdio(f), env: {}, tools: ['*'] }),
  urlCommand: (f) => `copilot mcp add --transport http --header ${headerFlag(f)} onart ${f.url}`,
  stdioCommand: (f) => `copilot mcp add onart -- ${f.command}`,
  cli: {
    ...skills('.github', '.copilot'),
    instructions: 'AGENTS.md, CLAUDE.md, GEMINI.md, .github/copilot-instructions.md',
  },
});

/** Source: https://cursor.com/docs/context/mcp (no CLI add documented); instructions https://cursor.com/docs/context/rules, skills https://cursor.com/docs/skills. */
const cursor = fileClient({
  id: 'cursor',
  name: 'Cursor',
  file: () => t().file.projectOrUser('.cursor/mcp.json', '%USERPROFILE%\\.cursor\\mcp.json'),
  remote: urlEntry,
  cli: { ...skills('.cursor'), instructions: 'AGENTS.md, .cursor/rules/*.mdc' },
});

/**
 * Source: https://geminicli.com/docs/tools/mcp-server/ (page of 6.10.2026; its banner says Antigravity CLI replaces Gemini CLI for
 * some plans); instructions https://geminicli.com/docs/cli/gemini-md/, skills https://geminicli.com/docs/cli/skills/.
 */
const gemini = httpUrlClient('gemini', {
  id: 'gemini',
  name: 'Gemini CLI',
  file: () =>
    t().file.projectOrUser('.gemini/settings.json', '%USERPROFILE%\\.gemini\\settings.json'),
  cli: { ...skills('.gemini'), instructions: 'GEMINI.md' },
});

/**
 * Source: https://antigravity.google/docs/mcp (no official CLI add: only the file); instructions
 * https://antigravity.google/docs/rules.md, skills https://antigravity.google/docs/skills.md.
 */
const antigravity = fileClient({
  id: 'antigravity',
  name: 'Antigravity',
  file: () =>
    t().file.userOrProject(
      '%USERPROFILE%\\.gemini\\config\\mcp_config.json',
      '.agents/mcp_config.json',
    ),
  remote: keyed('serverUrl'),
  cli: { ...skills('.agents', '.gemini/config'), instructions: 'AGENTS.md, GEMINI.md' },
});

/**
 * Source: https://docs.devin.ai/windsurf/plugins/cascade/mcp (redirected from https://docs.windsurf.com/plugins/cascade/mcp): the
 * file Cascade's «Open MCP config file» opens; instructions https://docs.devin.ai/desktop/cascade/agents-md, skills
 * https://docs.devin.ai/desktop/cascade/skills. Windsurf is Devin Desktop since 2.6.2026 (https://docs.devin.ai/desktop/devin-desktop-faq).
 */
const windsurf = fileClient({
  id: 'windsurf',
  name: 'Devin Desktop (Windsurf)',
  file: '%APPDATA%\\devin\\mcp_config.json (Cascade: Open MCP config file)',
  remote: keyed('serverUrl'),
  cli: { ...skills('.devin', '.agents'), instructions: 'AGENTS.md, .devin/rules/*.md' },
});

/**
 * Sources: https://docs.cline.bot/mcp/configuring-mcp-servers; instructions https://docs.cline.bot/features/cline-rules, skills
 * https://docs.cline.bot/customization/skills. `type` stays: without it Cline falls back to the legacy SSE.
 */
const cline = fileClient({
  id: 'cline',
  name: 'Cline',
  file: '%USERPROFILE%\\.cline\\data\\settings\\cline_mcp_settings.json',
  remote: (f) => ({ type: 'streamableHttp', ...urlEntry(f) }),
  urlCommand: (f) =>
    `cline mcp add onart ${f.url} --transport http --header ${headerFlag(f)} --yes`,
  stdioCommand: (f) => `cline mcp add onart --yes -- ${f.command}`,
  cli: { ...skills('.cline'), instructions: 'AGENTS.md, .clinerules/' },
});

/**
 * Source: https://roocodeinc.github.io/Roo-Code/features/mcp/using-mcp-in-roo (page of 15.5.2026; the extension was shut down that
 * day); no CLI. Instructions https://roocodeinc.github.io/Roo-Code/features/custom-instructions, skills
 * https://roocodeinc.github.io/Roo-Code/features/skills.
 */
const roo = fileClient({
  id: 'roo',
  name: 'Roo Code',
  file: () => t().file.inProject('.roo/mcp.json'),
  remote: (f) => ({ type: 'streamable-http', ...urlEntry(f) }),
  cli: { ...skills('.roo'), instructions: 'AGENTS.md, .roo/rules/' },
});

/**
 * Source: https://zed.dev/docs/ai/mcp (the file's Windows path: https://github.com/zed-industries/zed/blob/main/docs/src/configuring-zed.md);
 * instructions https://zed.dev/docs/ai/instructions, skills https://zed.dev/docs/ai/skills.
 */
const zed = fileClient({
  id: 'zed',
  name: 'Zed',
  file: '%APPDATA%\\Zed\\settings.json (zed: open settings file)',
  remote: urlEntry,
  local: stdioWithEnv,
  wrap: (entry) => ({ context_servers: { onart: entry } }),
  cli: cliOf(OPEN_SKILLS, () => t().instructions.zed),
});

/**
 * Source: https://opencode.ai/docs/mcp-servers/ (V2: server names sit under `mcp.servers`; its `--header` is `NAME=VALUE`);
 * instructions https://opencode.ai/docs/rules/, skills https://opencode.ai/docs/skills/.
 */
const opencode = fileClient({
  id: 'opencode',
  name: 'opencode',
  file: () => t().file.inProject('opencode.jsonc'),
  remote: (f) => ({ type: 'remote', ...urlEntry(f) }),
  local: (f) => ({ type: 'local', command: [...f.words] }),
  wrap: (entry) => ({ mcp: { servers: { onart: entry } } }),
  urlCommand: (f) => `opencode mcp add onart --url ${f.url} --header ${f.header}=${f.hint}`,
  stdioCommand: (f) => `opencode mcp add onart -- ${f.command}`,
  cli: cliOf(skills('.opencode', '.agents'), () =>
    t().instructions.onlyWhenMissing('AGENTS.md', 'CLAUDE.md'),
  ),
});

/**
 * Source: https://qwenlm.github.io/qwen-code-docs/en/users/features/mcp/ (page of 19.10.2026); instructions
 * https://qwenlm.github.io/qwen-code-docs/en/users/features/memory/, skills https://qwenlm.github.io/qwen-code-docs/en/users/features/skills/.
 */
const qwen = httpUrlClient('qwen', {
  id: 'qwen',
  name: 'Qwen Code',
  file: () => t().file.projectOrUser('.qwen/settings.json', '%USERPROFILE%\\.qwen\\settings.json'),
  cli: { ...skills('.qwen'), instructions: 'QWEN.md, AGENTS.md' },
});

/**
 * Sources: https://kiro.dev/docs/mcp/configuration/ (page of 13.11.2026) and https://kiro.dev/docs/reference/cli-commands/:
 * `kiro-cli mcp add` has no address or header flag, so the address way is the file only. Instructions https://kiro.dev/docs/steering/,
 * skills https://kiro.dev/docs/skills/.
 */
const kiro = fileClient({
  id: 'kiro',
  name: 'Kiro',
  file: () =>
    t().file.projectOrUser('.kiro/settings/mcp.json', '%USERPROFILE%\\.kiro\\settings\\mcp.json'),
  remote: urlEntry,
  stdioCommand: (f) =>
    `kiro-cli mcp add --name onart --command ${quoted(f.command)} --scope workspace`,
  cli: { ...skills('.kiro'), instructions: 'AGENTS.md, .kiro/steering/*.md' },
});

/**
 * Source: https://junie.jetbrains.com/docs/junie-cli-mcp-configuration.html (page of 16.11.2026); no CLI add. Instructions
 * https://junie.jetbrains.com/docs/guidelines-and-memory.html, skills https://junie.jetbrains.com/docs/agent-skills.html.
 */
const junie = fileClient({
  id: 'junie',
  name: 'Junie',
  file: () => t().file.projectOrUser('.junie/mcp/mcp.json', '%USERPROFILE%\\.junie\\mcp\\mcp.json'),
  remote: urlEntry,
  local: stdioWithEnv,
  cli: cliOf(skills('.junie'), () =>
    t().instructions.takesPrecedence('AGENTS.md', '.junie/AGENTS.md'),
  ),
});

/**
 * Source: https://ampcode.com/docs/customize/mcp. `amp mcp add` has no header flag for the address, so that way is the file; the stdio
 * way is the command alone (the page shows no stdio file). Instructions https://ampcode.com/docs/customize/agents-md, skills
 * https://ampcode.com/docs/customize/skills.
 */
const amp = fileClient({
  id: 'amp',
  name: 'Amp',
  file: () =>
    t().file.userOrProject('%USERPROFILE%\\.config\\amp\\settings.json', '.amp/settings.json'),
  remote: urlEntry,
  local: false,
  wrap: (entry) => ({ 'amp.mcpServers': { onart: entry } }),
  stdioCommand: (f) => `amp mcp add onart -- ${f.command}`,
  cli: { ...OPEN_SKILLS, instructions: 'AGENTS.md' },
});

/**
 * Sources: https://goose-docs.ai/docs/guides/config-files/; instructions
 * https://goose-docs.ai/docs/guides/context-engineering/using-goosehints/, skills
 * https://goose-docs.ai/docs/guides/context-engineering/using-skills/. The file is YAML; JSON's quoted strings and flow lists are
 * valid YAML. No command adds an extension for good.
 */
const goose: AgentClient = {
  id: 'goose',
  name: 'Goose',
  url: (f) => [
    config(
      'url',
      GOOSE_FILE,
      [
        'extensions:',
        '  onart:',
        '    type: streamable_http',
        '    name: onart',
        '    enabled: true',
        `    uri: ${JSON.stringify(f.url)}`,
        '    headers:',
        `      ${f.header}: ${f.hint}`,
        '    env_keys: []',
        '    envs: {}',
        '    timeout: 300',
      ].join('\n'),
    ),
  ],
  command: (f) => [
    config(
      'command',
      GOOSE_FILE,
      [
        'extensions:',
        '  onart:',
        '    type: stdio',
        '    name: onart',
        '    enabled: true',
        `    cmd: ${JSON.stringify(stdio(f).command)}`,
        `    args: ${JSON.stringify(stdio(f).args)}`,
        '    env_keys: []',
        '    envs: {}',
        '    timeout: 300',
      ].join('\n'),
    ),
  ],
  cli: { ...OPEN_SKILLS, instructions: 'AGENTS.md, .goosehints' },
};

/** Source: https://docs.warp.dev/agents/capabilities/mcp.md; instructions https://docs.warp.dev/agents/capabilities/rules.md, skills https://docs.warp.dev/agents/capabilities/skills.md. */
const warp = fileClient({
  id: 'warp',
  name: 'Warp',
  file: () => t().file.projectOrUser('.warp/.mcp.json', 'Warp: Settings → Agents → MCP servers'),
  remote: urlEntry,
  local: stdioWithEnv,
  cli: cliOf(OPEN_SKILLS, () => t().instructions.takesPrecedence('AGENTS.md', 'WARP.md')),
});

/**
 * Sources: https://modelcontextprotocol.io/docs/develop/connect-local-servers and https://claude.com/docs/connectors/custom. The file
 * takes stdio only; a remote connector needs an approved header name and a public HTTPS address: the address way does not fit. Its
 * CLI way is its Code tab's (https://code.claude.com/docs/en/desktop): Claude Code's folders and CLAUDE.md.
 */
const claudeDesktop: AgentClient = {
  ...fileClient({
    id: 'claude-desktop',
    name: 'Claude Desktop',
    file: '%APPDATA%\\Claude\\claude_desktop_config.json (Settings → Developer → Edit Config)',
    remote: urlEntry,
    cli: {
      ...skills('.claude'),
      instructions: 'CLAUDE.md',
      get only(): string {
        return t().instructions.desktopOnly;
      },
    },
  }),
  url: () => ({ elsewhere: 'command' }),
};

/** The generic `mcpServers` JSON, for an agent the table does not list; its CLI way is the open standard's folders and AGENTS.md. */
const other = fileClient({
  id: 'other',
  name: () => t().other.name,
  file: () => t().other.file,
  remote: (f) => ({ type: 'http', ...urlEntry(f) }),
  cli: { ...OPEN_SKILLS, instructions: 'AGENTS.md' },
});

/** The named agents, by name (locale compare, case folded). */
const NAMED_AGENTS: readonly AgentClient[] = [
  claudeCode,
  codex,
  copilotVsCode,
  copilotCli,
  cursor,
  gemini,
  antigravity,
  windsurf,
  cline,
  roo,
  zed,
  opencode,
  qwen,
  kiro,
  junie,
  amp,
  goose,
  warp,
  claudeDesktop,
].toSorted((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));

/** The picker's agents in its order: the generic JSON first (the default), then every named agent A to Z. */
export const AGENT_CLIENTS: readonly AgentClient[] = [other, ...NAMED_AGENTS];

/** The agent the picker starts on. */
export const DEFAULT_AGENT_ID = other.id;

/** The agent of an id; the generic JSON for an id the table does not know. */
export const agentClientOf = (id: string): AgentClient =>
  AGENT_CLIENTS.find((client) => client.id === id) ?? other;
