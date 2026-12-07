/**
 * The product's display name: what the user sees in the UI, the browser tab, the PWA, the window,
 * the tray, the installer and the desktop shortcuts (it replaced the old working name).
 * One constant for every runtime; code identifiers stay `onart` and the agents' `onart`.
 * The name is not declined in Ukrainian texts («запустіть Onart знову»).
 */
export const PRODUCT_NAME = 'Onart';

/**
 * The Windows application id of the product (the AppUserModelID): the installer's `appId`, the id its Start-menu link carries and the
 * one the shell sets on its process, so a pinned link and the window are one taskbar button. It is frozen: the uninstall entry and every
 * shortcut of every install hang on it. A code identifier, so `onart` in lower case, not the display name, which may change.
 */
export const PRODUCT_APP_ID = 'app.onart.studio';

/**
 * The application id of the dev copy (the studio run from the repository's main tree): its own taskbar button beside the installed
 * app's, which {@link PRODUCT_APP_ID} keeps.
 */
export const DEV_APP_ID = `${PRODUCT_APP_ID}.dev`;

/** The dev copy's display name: its window title, tray tooltip and shortcut. */
export const DEV_PRODUCT_NAME = `${PRODUCT_NAME} Dev`;

/**
 * The project's home on GitHub: the public repository whose releases the studio reads its updates from and the link the
 * settings' «Подяки» block opens; the only place the address is written.
 */
export const PRODUCT_REPO_URL = 'https://github.com/Onart-app/desktop';

/**
 * Where a supporter sends money: the donation service's page, opened by «Підтримати проєкт». Empty until the user picks the
 * service; the button stands disabled with its reason while it is. Typed `string` so a reader checks it, not the literal.
 */
export const PRODUCT_DONATE_URL = '' as string;
