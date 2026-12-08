// The transfer of a studio to another PC: the table of what the settings and gallery files carry, the settings an import leaves,
// and how a gallery file's rows enter a studio that already holds his own (it only adds).

export {
  carriedSections,
  exportSections,
  importSections,
  SECRET_MIN_CHARS,
  secretValuesOf,
  transferTableGaps,
} from './domain/carry.ts';
export type {
  ImportedSections,
  SectionCarry,
  TableCarry,
  TransferFacts,
  TransferTable,
} from './domain/carry.ts';
export {
  freeName,
  GALLERY_TABLES,
  narrowGallery,
  planGalleryImport,
} from './domain/gallery-plan.ts';
export type {
  Cell,
  GalleryImportHere,
  GalleryImportPlan,
  GalleryRows,
  GalleryTable,
  Row,
} from './domain/gallery-plan.ts';
