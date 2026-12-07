// The Material icons module: the list of Material Symbols and the drawings the workspace look's picker offers beyond the project's own
// icons, fetched from Google when needed and kept. `apps/server` wires it over infra's source and files.
export { makeMaterialIcons, MATERIAL_LIST_DAYS } from './application/material-icons.ts';
export type { MaterialIcons, MaterialIconsDeps } from './application/material-icons.ts';
export type { KeptMaterialList, MaterialSource, MaterialStore } from './application/ports.ts';
