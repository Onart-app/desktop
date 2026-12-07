/** How far a starter model's download is, for the line under its row. */
export interface StarterProgress {
  /** The part being fetched now («Кодувальник тексту»); null while none is told. */
  part: string | null;
  /** «6,1 з 16,6GB». */
  amount: string;
  /** «37 %». */
  percent: string;
  /** 0..1, for the bar. */
  fraction: number;
}
