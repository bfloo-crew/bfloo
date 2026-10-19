// The registry of every command, in the order `bfloo --help` lists them. Each command is a
// folder of its own beside this file, and none imports another

import type { Command } from '../program/types.ts';
import { CHECK } from './check/command.ts';
import { ENV } from './env/command.ts';

/** Every command, by the name typed after `bfloo`, in the order `bfloo --help` lists them. */
export const COMMANDS: ReadonlyMap<string, Command> = new Map<string, Command>([
  ['env', ENV],
  ['check', CHECK]
]);
