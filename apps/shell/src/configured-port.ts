/**
 * The studio's port when the shell is not told one with `--port`: the
 * `ports.server` of `<data-dir>/config.json`, which the studio and its launcher read the same way,
 * else the default. The settings page writes that key (`network.port`), so the user's choice reaches
 * the shell without any command line.
 */
import { DEFAULT_SERVER_PORT, NetworkPortSchema } from '@onart/contracts/light';

/** `ports.server` as the file has it (any type), or undefined when the text is not JSON or has none. */
const serverPortIn = (configText: string): unknown => {
  try {
    // Notepad saves UTF-8 with a BOM, which JSON.parse refuses (the server skips it too).
    const config = JSON.parse(configText.replace(/^\uFEFF/, '')) as {
      ports?: { server?: unknown };
    };
    return config.ports?.server;
  } catch {
    return undefined;
  }
};

/**
 * The port in the text of `config.json` (`undefined` when there is no file). A file that is not
 * JSON or names an unusable port (a whole number 1–65535 outside the Figma plugin range) gives the
 * default: the studio itself refuses such a file with a line in its console log, which the shell
 * shows when the start fails.
 */
export const configuredPort = (configText: string | undefined): number => {
  const port = NetworkPortSchema.safeParse(
    configText === undefined ? undefined : serverPortIn(configText),
  );
  return port.success ? port.data : DEFAULT_SERVER_PORT;
};
