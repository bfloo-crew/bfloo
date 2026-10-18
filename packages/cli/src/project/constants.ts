// The settings of a project on disk: where its config sits

import { join } from 'node:path';

/** Where a project's config sits, from the folder that holds it: `bfloo/config.yaml`. */
export const CONFIG_FILE = join('bfloo', 'config.yaml');
