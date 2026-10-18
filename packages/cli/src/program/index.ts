// program: the shell every command runs in. Its files: types.ts (what a command is), options.ts
// (the options `bfloo` itself takes), run.ts (a call parsed and answered, through help.ts and
// version.ts), without-config.ts (what any command says without a sound config). It imports
// project, output and lib/utils, and `node:util` and `node:path`; never the commands, which
// main.ts hands in

export { run } from './run.ts';
export type { Command, Context, OptionValues } from './types.ts';
export { withoutConfig } from './without-config.ts';
