import type { cSettingsAgent as ukSibling } from '../../../uk/web/widgets/c-settings-agent.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/widgets/c-settings-agent`. */
export const cSettingsAgent = {
  mcp: {
    title: 'MCP server',
    description: 'For agents in other apps',
    on: 'MCP server on',
    off: 'MCP server off',
    startFailed: 'Could not start',
  },
  failure: {
    'port-busy': 'port in use',
    'no-cli': 'no CLI',
    'not-ready': 'not responding',
    crashed: 'crashed',
    other: 'reason unknown',
  },
  state: {
    starting: 'Starting',
    listening: 'Running',
    failed: 'Did not start',
  },
  port: 'Port',
  portRefusal: {
    reserved: 'Port is reserved',
    studioPort: "This is the studio's port",
    enginePort: "This is the engine's port",
  },
  ways: {
    url: 'MCP URL',
    command: 'MCP command',
    cli: 'Onart CLI',
  },
  waysLabel: 'Connection method',
  connectHead: {
    title: 'Connect an agent',
    description: "Connect your agent to Onart's generation tools",
  },
  logHead: {
    title: 'Log',
    description: 'What the agents called and how it ended',
  },
  commandFailed: (command: string): string =>
    `Could not add the ${command} command to PATH, so the full path is shown here`,
  blocks: {
    command: 'Command',
    address: 'Address',
    skillProject: 'Skill in the project',
    skillUser: 'Skill for the user',
    instructions: 'Instructions',
  },
  wayNotFit: (agent: string, way: string): string =>
    `This method does not work with ${agent}: use "${way}"`,
  log: {
    all: 'All',
    errors: 'Errors',
    filterLabel: 'Which calls to show',
    noCalls: 'No calls yet',
    noErrors: 'No errors',
    ok: 'ok',
  },
  outcome: {
    NOT_FOUND: 'Not found',
    INVALID_INPUT: 'The data was not valid: check the request',
    FORBIDDEN: 'Forbidden',
    UNAUTHORIZED: 'Password needed',
    CONFLICT: 'Conflict',
    UNSUPPORTED_BY_MODEL: 'Not supported by the model',
    GPU_BUSY: 'GPU busy',
    ENGINE_UNAVAILABLE: 'Engine unavailable',
    ENGINE_FAILED: 'Engine failed',
    PROVIDER_FAILED: 'Model server failed',
    ENGINE_SUPPLY: 'Engine files not downloaded',
    LLM_UNAVAILABLE: 'Assistant unavailable',
    LLM_BAD_OUTPUT: 'Assistant gave a bad answer',
    LLM_NO_VISION: 'Assistant has no vision',
    CANCELLED: 'Cancelled',
    MODEL_NOT_LOADED: 'Model not loaded',
    MAINTENANCE: 'Maintenance',
    CONFIRM_NEEDED: 'Confirmation needed',
    INTERNAL: 'The studio failed: try again',
    WAIT_TIMED_OUT: 'Wait timed out',
  },
  maintenance: {
    title: 'Maintenance',
    description: 'Agents do not start generations',
    message: 'Message to agents',
    none: 'None',
    clearMessage: 'Clear message',
    on: 'Maintenance on',
    off: 'Maintenance off',
    messageChanged: 'Message to agents changed',
  },
  notSaved: 'Not saved: try again',
  agentOf: (name: string): string => `Agent: ${name}`,
  skill: {
    caption: 'Onart skill',
    saved: 'Saved',
    missing: 'Not in this build',
    save: 'Save',
  },
  other: {
    name: 'Other agent',
    file: 'mcpServers config',
  },
  file: {
    inProject: (file: string): string => `${file} in the project`,
    projectOrUser: (project: string, user: string): string =>
      `${project} in the project (or ${user})`,
    userOrProject: (user: string, project: string): string =>
      `${user} (or ${project} in the project)`,
  },
  instructions: {
    onlyWhenMissing: (main: string, other: string): string =>
      `${main} (${other} only when there is no ${main})`,
    takesPrecedence: (main: string, winner: string): string =>
      `${main} (${winner} takes precedence)`,
    zed: 'AGENTS.md (Zed takes the first match; .rules takes precedence)',
    desktopOnly: 'Only the Code tab runs commands',
  },
} satisfies Words<typeof ukSibling>;
