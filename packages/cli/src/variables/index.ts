// variables: where each `{ env: NAME }` of the config comes from. Its files: env-files.ts (the
// `.env` files a config lists, read with the line of each value), resolve.ts (where each
// variable's value comes from, the shell first). It imports config, project and lib/utils, and
// `node:fs` and `node:util`

export { type EnvFile, readEnvFiles } from './env-files.ts';
export {
  envFilesOf,
  type FileLine,
  type Place,
  type Resolution,
  resolveEnvironment,
  type Variable
} from './resolve.ts';
