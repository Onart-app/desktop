/** Where each workspace's project list was scrolled to, for this page's life (one number per workspace, so it stays as small as the workspaces are few). */
const tops = new Map<string, number>();

/** The key a workspace's memory lives under: its id, or one shared key while it is not known. */
const keyOf = (workspaceId: string | null): string => workspaceId ?? '';

/** Notes that the list of `workspaceId` is scrolled to `top` px. */
export function rememberListScroll(workspaceId: string | null, top: number): void {
  tops.set(keyOf(workspaceId), top);
}

/** Where the list of `workspaceId` was left, or undefined when it was not scrolled yet. */
export function recalledListScroll(workspaceId: string | null): number | undefined {
  return tops.get(keyOf(workspaceId));
}
