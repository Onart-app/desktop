import { tmpdir } from 'node:os';
import { parse } from 'node:path';

/**
 * The root of the drive the test folders lie on (`E:\`): a drive the PC that runs the test has, whichever letters it holds,
 * for a test that names a whole drive or a folder on one and expects the folder rules to judge it, not to find it missing.
 */
export const testDriveRoot = (): string => parse(tmpdir()).root;
