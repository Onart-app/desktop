/** The installed files' origins a hub cache must keep its records for: where each came from and its sha256. */
interface KeptOrigins {
  all(): readonly { readonly repo: string; readonly sha256: string }[];
}

/**
 * What a hub cache's trim keeps whatever its size (`installed` of its options): the repos and the header hashes of the
 * files that are installed, read from `origins` at each trim.
 */
export const installedKeeps = (origins: KeptOrigins) => () => ({
  repos: origins.all().map((origin) => origin.repo),
  headers: origins.all().map((origin) => origin.sha256),
});
