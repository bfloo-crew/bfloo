// The settings of a project on disk: the folder it keeps its files in, and where its config sits

import { join } from 'node:path';

/**
 * The folder a project keeps bfloo's files in, from the folder that holds it: `bfloo`. The config
 * is in it, and so (as of 2026-11-23) is the file of accepted dangers.
 */
export const BFLOO_FOLDER = 'bfloo';

/** Where a project's config sits, from the folder that holds it: `bfloo/config.yaml`. */
export const CONFIG_FILE = join(BFLOO_FOLDER, 'config.yaml');
