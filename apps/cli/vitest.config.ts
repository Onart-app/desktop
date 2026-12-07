import { splitByWorker } from '../../vitest.config.ts';

/** The CLI's tests in two projects: the files that touch the process in workers of their own, the rest in a shared one. */
export default splitByWorker(import.meta.dirname);
