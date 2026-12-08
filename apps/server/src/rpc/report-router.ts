import type { ReportRoutes } from '../report.ts';
import type { ApiContract } from '@onart/contracts';
import type { implement } from '@orpc/server';

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/** The handlers of the `report` group; `createRouter` spreads them into the router. */
export const reportRouter = (os: Implementer, deps: ReportRoutes) => ({
  report: {
    preview: os.report.preview.handler(() => deps.reportPreview()),
    export: os.report.export.handler(({ input, context }) => deps.reportExport(input, context)),
    status: os.report.status.handler(() => deps.reportStatus()),
  },
});
