/**
 * The layers of the backend and the SPA for eslint-plugin-boundaries, imported by `eslint.config.ts`: the elements (where a
 * file belongs) and the policies (which element may import which). Anything a policy does not allow is an error.
 */
/** Elements for eslint-plugin-boundaries: most specific first, anchored at the repo root. */
export const ELEMENTS = [
  {
    type: 'core-domain',
    pattern: 'packages/core/src/*/domain',
    partialMatch: false,
    capture: ['module'],
  },
  {
    type: 'core-application',
    pattern: 'packages/core/src/*/application',
    partialMatch: false,
    capture: ['module'],
  },
  // The package's ./testing sub-entry (src/testing/index.ts): it gathers every module's fakes.
  { type: 'core-testing', pattern: 'packages/core/src/testing', partialMatch: false },
  { type: 'core-module', pattern: 'packages/core/src/*', partialMatch: false, capture: ['module'] },
  { type: 'core', pattern: 'packages/core', partialMatch: false },
  { type: 'contracts', pattern: 'packages/contracts', partialMatch: false },
  { type: 'i18n', pattern: 'packages/i18n', partialMatch: false },
  { type: 'test-kit', pattern: 'packages/test-kit', partialMatch: false },
  { type: 'infra', pattern: 'packages/infra', partialMatch: false },
  { type: 'server', pattern: 'apps/server', partialMatch: false },
  { type: 'cli', pattern: 'apps/cli', partialMatch: false },
  { type: 'agent-cli', pattern: 'apps/agent-cli', partialMatch: false },
  { type: 'shell', pattern: 'apps/shell', partialMatch: false },
  { type: 'adapter', pattern: 'adapters/*', partialMatch: false, capture: ['adapter'] },
  // apps/web layers: app, pages, widgets, features, entities, shared.
  { type: 'web-app', pattern: 'apps/web/src/app', partialMatch: false },
  { type: 'web-pages', pattern: 'apps/web/src/pages/*', partialMatch: false, capture: ['slice'] },
  {
    type: 'web-widgets',
    pattern: 'apps/web/src/widgets/*',
    partialMatch: false,
    capture: ['slice'],
  },
  {
    type: 'web-features',
    pattern: 'apps/web/src/features/*',
    partialMatch: false,
    capture: ['slice'],
  },
  {
    type: 'web-entities',
    pattern: 'apps/web/src/entities/*',
    partialMatch: false,
    capture: ['slice'],
  },
  {
    type: 'web-shared',
    pattern: 'apps/web/src/shared/*',
    partialMatch: false,
    capture: ['segment'],
  },
  // Fakes for the SPA's tests: only test files import them.
  { type: 'web-testing', pattern: 'apps/web/src/testing', partialMatch: false },
];

const SAME_MODULE = { module: '{{ from.element.captured.module }}' };
/** Another core module, entered only through its index.ts. */
const MODULE_ENTRY = { element: { type: 'core-module', fileInternalPath: 'index.ts' } };
const CONTRACTS = { element: { type: 'contracts' } };
/** The translation trees: read by the SPA's shared layer, the shell and the server's served pages (`apps/server/src/http/*-page.ts`), never by core or infra (they send codes). */
const I18N = { element: { type: 'i18n' } };
/** Node-only helpers that the tests of several apps share (`packages/test-kit`). */
const TEST_KIT = { element: { type: 'test-kit' } };
/** Another core module's in-memory fakes, entered only through its testing/index.ts. */
const MODULE_TESTING = { element: { type: 'core-module', fileInternalPath: 'testing/index.ts' } };
/** A module's own fakes, the files under its testing/. */
const MODULE_FAKES = { element: { type: 'core-module', fileInternalPath: 'testing/**' } };
/** The importing module's own domain. */
const DOMAIN = { element: { type: 'core-domain', captured: SAME_MODULE } };
const CORE_TESTING = { element: { type: 'core-testing' } };
/** Every element a core module's files fall in: its domain, its application and the rest (its index, its fakes). */
const CORE_MODULE_PARTS = ['core-domain', 'core-application', 'core-module'];
/** The server's fakes and test files: never its production code. */
const SERVER_FAKES = {
  element: { type: 'server', fileInternalPath: '{src/testing/**,**/*.test.ts}' },
};
/** A test file anywhere in core. */
const CORE_TEST_FILE = {
  element: {
    type: ['core-domain', 'core-application', 'core-module', 'core-testing'],
    fileInternalPath: '**/*.test.ts',
  },
};

/** A web slice (or shared segment) entered only through its `index.ts`. */
const webEntry = (...types: string[]) => ({
  element: { type: types, fileInternalPath: 'index.ts' },
});
/** Every SPA layer, the test files and harnesses included. */
const WEB_LAYERS = [
  'web-app',
  'web-pages',
  'web-widgets',
  'web-features',
  'web-entities',
  'web-shared',
  'web-testing',
];
const WEB_TEST_FILE = {
  element: {
    type: WEB_LAYERS,
    fileInternalPath: '**/*.test.ts',
  },
};
/** The two helpers of a test that hold no fakes — its wait (testing/until.ts) and the host it pretends to run on (testing/host.ts): every layer's harnesses may import them. */
const UNTIL = { element: { type: 'web-testing', fileInternalPath: '{until,host}.ts' } };

/** The SPA's layers: a layer imports only downward, through `index.ts`. */
const WEB_POLICIES = [
  {
    from: { element: { type: 'web-app' } },
    allow: {
      to: [
        webEntry('web-pages', 'web-widgets', 'web-features', 'web-entities', 'web-shared'),
        CONTRACTS,
      ],
    },
  },
  {
    from: { element: { type: 'web-pages' } },
    allow: {
      to: [webEntry('web-widgets', 'web-features', 'web-entities', 'web-shared'), CONTRACTS],
    },
  },
  {
    from: { element: { type: 'web-widgets' } },
    allow: { to: [webEntry('web-features', 'web-entities', 'web-shared'), CONTRACTS] },
  },
  {
    from: { element: { type: 'web-features' } },
    allow: { to: [webEntry('web-entities', 'web-shared'), CONTRACTS] },
  },
  {
    from: { element: { type: 'web-entities' } },
    allow: { to: [webEntry('web-shared'), CONTRACTS] },
  },
  // shared segments (ui, api, lib) may use each other, again only through `index.ts`.
  {
    from: { element: { type: 'web-shared' } },
    allow: { to: [webEntry('web-shared'), CONTRACTS, I18N] },
  },
  {
    from: { element: { type: 'web-testing' } },
    allow: { to: [webEntry('web-shared'), CONTRACTS] },
  },
  { from: { element: { type: WEB_LAYERS } }, allow: { to: [UNTIL] } },
  // Test files reach the SPA's fakes.
  { from: WEB_TEST_FILE, allow: { to: { element: { type: 'web-testing' } } } },
];

/** The layers as policies; anything not allowed here is an error. */
export const POLICIES = [
  // A domain reads another module's pure rules through its index: forbidding it made modules copy them.
  { from: { element: { type: 'core-domain' } }, allow: { to: [DOMAIN, MODULE_ENTRY, CONTRACTS] } },
  {
    from: { element: { type: ['core-application', 'core-module'] } },
    allow: {
      to: [
        { element: { type: ['core-domain', 'core-application'], captured: SAME_MODULE } },
        { element: { type: 'core-module', captured: SAME_MODULE } },
        MODULE_ENTRY,
        CONTRACTS,
      ],
    },
  },
  { from: { element: { type: 'core' } }, allow: { to: [MODULE_ENTRY, CONTRACTS] } },
  // Fakes reach other modules only from the core-level testing entry and from test files.
  {
    from: CORE_TESTING,
    allow: { to: [MODULE_TESTING, MODULE_ENTRY, CONTRACTS] },
  },
  { from: CORE_TEST_FILE, allow: { to: [MODULE_TESTING, CORE_TESTING] } },
  // A module's fakes build on another module's fakes instead of copying them.
  { from: MODULE_FAKES, allow: { to: [MODULE_TESTING] } },
  // The queue drives memory's acts; memory never reaches back into the queue, its fakes included.
  {
    from: { element: { type: CORE_MODULE_PARTS, captured: { module: 'memory' } } },
    disallow: { to: { element: { type: CORE_MODULE_PARTS, captured: { module: 'queue' } } } },
  },
  {
    from: { element: { type: 'infra' } },
    allow: { to: { element: { type: ['core', 'contracts'] } } },
  },
  {
    from: { element: { type: 'server' } },
    allow: { to: { element: { type: ['infra', 'core', 'contracts', 'adapter'] } } },
  },
  // The pages the server serves (and their tests) read the translation trees: a person reads them before any password.
  {
    from: { element: { type: 'server', fileInternalPath: 'src/http/*-page.{ts,test.ts}' } },
    allow: { to: I18N },
  },
  // The server's fakes and tests build on core's fakes instead of copying them, and a test that starts the server as a process
  // claims its port from test-kit, as the shell's and the agents' CLI's do.
  { from: SERVER_FAKES, allow: { to: [CORE_TESTING, TEST_KIT] } },
  {
    from: { element: { type: ['cli', 'agent-cli', 'shell', 'adapter'] } },
    allow: { to: CONTRACTS },
  },
  // The translation trees are a leaf over the contracts' types.
  { from: { element: { type: 'i18n' } }, allow: { to: CONTRACTS } },
  { from: { element: { type: 'shell' } }, allow: { to: I18N } },
  // Its claim helper is used by the tests of these apps, of the server's above and of infra's real-process engine tests, only.
  { from: { element: { type: ['agent-cli', 'shell'] } }, allow: { to: TEST_KIT } },
  {
    from: { element: { type: 'infra', fileInternalPath: 'src/**/*.test.ts' } },
    allow: { to: TEST_KIT },
  },
  ...WEB_POLICIES,
];
