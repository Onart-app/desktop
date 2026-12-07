/**
 * The names of the models by id, as the downloads' rows read them: from the list `models.list` gives (none while it loads).
 */
export function modelNames(
  models: readonly { id: string; name: string }[] | undefined,
): Record<string, string> {
  return Object.fromEntries((models ?? []).map((model) => [model.id, model.name]));
}
