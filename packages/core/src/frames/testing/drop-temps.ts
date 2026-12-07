/** A half-written file of the real port: `<name>.<8 hex digits>.part`, directly in its folder. */
const TEMP_NAME = /^[^\\]*\.[0-9a-f]{8}\.part$/;

/** Deletes the half-written files lying directly in `folder` of an in-memory `disk`, as the real `removeTemps` does; how many went. */
export const dropTemps = (disk: Map<string, unknown>, folder: string): number => {
  const prefix = `${folder.replace(/\\+$/, '')}\\`;
  const temps = [...disk.keys()].filter(
    (key) => key.startsWith(prefix) && TEMP_NAME.test(key.slice(prefix.length)),
  );
  for (const key of temps) {
    disk.delete(key);
  }
  return temps.length;
};
