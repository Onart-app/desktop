import { common } from '../../common.ts';
import { frame } from '../entities/frame.ts';
import { frameActions } from '../features/frame-actions.ts';
import { memory } from '../entities/memory.ts';
import { workspace } from '../entities/workspace.ts';
import { cSettingsNetwork } from './c-settings-network.ts';

/** «Обслуговування»: an error code of a call and the title of the maintenance row. */
const outcomeMaintenance = 'Обслуговування';

/** The Ukrainian words of `web/widgets/c-settings-agent`. */
export const cSettingsAgent = {
  /** The «MCP-сервер» switch and its toasts. */
  mcp: {
    title: 'MCP-сервер',
    description: 'Для агентів інших проєктів',
    on: 'MCP-сервер увімкнено',
    off: 'MCP-сервер вимкнено',
    startFailed: memory.engine.failedStart,
  },
  /** Why the MCP server failed to start, by reason. */
  failure: {
    'port-busy': 'порт зайнятий',
    'no-cli': 'немає CLI',
    'not-ready': 'не відповідає',
    crashed: 'зупиняється з помилкою',
    other: 'причина невідома',
  },
  /** The note on the switch's label line. */
  state: {
    starting: 'Запускається',
    listening: 'Працює',
    failed: 'Не запустився',
  },
  /** The port field and its refusals. */
  port: cSettingsNetwork.port,
  portRefusal: {
    reserved: 'Порт зарезервовано',
    studioPort: 'Це порт студії',
    enginePort: 'Це порт рушія',
  },
  /** The three ways to connect an agent. */
  ways: {
    url: 'MCP за адресою',
    command: 'MCP-командою',
    cli: 'CLI Onart',
  },
  waysLabel: 'Спосіб підключення',
  connectHead: {
    title: 'Підключити агента',
    description: 'Підключи свого агента до інструментів генерації Onart',
  },
  logHead: {
    title: 'Журнал',
    description: 'Що агенти викликали і чим це скінчилося',
  },
  /** The fact when the program could not put the command on the PATH (`command` as `onart`). */
  commandFailed: (command: string): string =>
    `Не вдалося додати команду ${command} у PATH, тому тут повний шлях`,
  /** The blocks' labels under a way. */
  blocks: {
    command: 'Команда',
    address: common.address,
    skillProject: 'Скіл у проєкті',
    skillUser: 'Скіл для користувача',
    instructions: 'Інструкції',
  },
  /** A way that does not fit the agent (`way` as the word of the way that does). */
  wayNotFit: (agent: string, way: string): string =>
    `Цей спосіб не підходить для ${agent}: скористайтеся «${way}»`,
  /** The log. */
  log: {
    all: common.all,
    errors: 'Помилки',
    filterLabel: 'Які виклики показувати',
    noCalls: 'Ще немає викликів',
    noErrors: 'Помилок немає',
    ok: 'ок',
  },
  /** An error code of a call in words. */
  outcome: {
    NOT_FOUND: 'Не знайдено',
    INVALID_INPUT: 'Хибні дані: перевір запит',
    FORBIDDEN: 'Заборонено',
    UNAUTHORIZED: 'Потрібен пароль',
    CONFLICT: 'Конфлікт',
    UNSUPPORTED_BY_MODEL: 'Модель не вміє',
    GPU_BUSY: frame.job.failure.gpuBusy,
    ENGINE_UNAVAILABLE: 'Рушій недоступний',
    ENGINE_FAILED: 'Збій рушія',
    PROVIDER_FAILED: 'Збій сервера моделі',
    ENGINE_SUPPLY: 'Рушій не отримано',
    LLM_UNAVAILABLE: 'Асистент недоступний',
    LLM_BAD_OUTPUT: 'Асистент відповів не те',
    LLM_NO_VISION: 'Асистент без зору',
    CANCELLED: 'Скасовано',
    MODEL_NOT_LOADED: 'Модель не завантажена',
    MAINTENANCE: outcomeMaintenance,
    CONFIRM_NEEDED: 'Потрібне підтвердження',
    INTERNAL: 'Збій у студії: спробуй ще раз',
    WAIT_TIMED_OUT: 'Не дочекався',
  },
  /** The «Обслуговування» row. */
  maintenance: {
    title: outcomeMaintenance,
    description: 'Агенти не запускають генерацій',
    // Field: the text agents receive while maintenance is on.
    message: 'Повідомлення агентам',
    none: workspace.look.noIcons,
    clearMessage: 'Очистити повідомлення',
    on: 'Обслуговування увімкнено',
    off: 'Обслуговування вимкнено',
    messageChanged: 'Повідомлення агентам змінено',
  },
  notSaved: workspace.look.notSaved,
  /** The agent picker's label. */
  agentOf: (name: string): string => `Агент: ${name}`,
  /** The skill row. */
  skill: {
    // Caption of the skill file the studio can save for an agent.
    caption: 'Скіл onart',
    saved: common.saved,
    missing: 'Немає в цій збірці',
    save: frameActions.verbKeep,
  },
  /** The generic agent of the picker. */
  other: {
    name: 'Інший агент',
    file: 'Конфіг mcpServers',
  },
  /** How a config file is named: where the project's own goes and where the user's. */
  file: {
    inProject: (file: string): string => `${file} у проєкті`,
    projectOrUser: (project: string, user: string): string => `${project} у проєкті (або ${user})`,
    userOrProject: (user: string, project: string): string => `${user} (або ${project} у проєкті)`,
  },
  /** The instruction files an agent reads. */
  instructions: {
    onlyWhenMissing: (main: string, other: string): string =>
      `${main} (${other} — лише коли ${main} немає)`,
    takesPrecedence: (main: string, winner: string): string => `${main} (${winner} має перевагу)`,
    zed: 'AGENTS.md (Zed бере перший збіг; .rules має перевагу)',
    desktopOnly: 'Команди запускає лише вкладка Code',
  },
};
