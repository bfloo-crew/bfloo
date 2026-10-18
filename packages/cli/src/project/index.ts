// project: the project on disk. Its files: constants.ts (where the config sits), find.ts (the
// config found upward from the folder bfloo runs in, and what a path in it means), load.ts (the
// config read through config/). It imports config, lib/problems.ts and lib/utils, and `node:fs`
// and `node:path`

export { CONFIG_FILE } from './constants.ts';
export { projectPath } from './find.ts';
export { type LoadedConfig, loadConfig } from './load.ts';
