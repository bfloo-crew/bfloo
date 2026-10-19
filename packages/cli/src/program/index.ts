// program: the shell every command runs in. Its files: types.ts (what a command is), options.ts
// (the options `bfloo` itself takes, and the ones commands share), run.ts (a call parsed and
// answered, through help.ts and version.ts), without-config.ts (what any command says without a
// sound config), crash.ts (what a run that throws ends with). It imports project, output and
// lib/utils, and `node:util` and `node:path`; never the commands, which main.ts hands in

export { crashed } from './crash.ts';
export { formatOf, JSON_OPTION } from './options.ts';
export { run } from './run.ts';
export type { Command, Context, Format, OptionValues } from './types.ts';
export { withoutConfig } from './without-config.ts';
